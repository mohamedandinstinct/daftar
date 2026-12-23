/* Crypto test-period engine.
 *
 * A faithful port of the Python backtest the overlay charts came from
 * (backtest.py, "deadband fix" variant), so the app draws the same lines
 * the charts drew:
 *
 *  - daily Binance USDT bars, decisions on bar t-1's close, executed at bar t's open
 *  - 0.15% fee per side
 *  - up to 4 coins held, ranked by 20-day return over 20-day volatility,
 *    incumbents get a 0.25 bonus so a held coin is not churned out on noise
 *  - entry: close > EMA20, EMA10 > EMA30, 20-day return > 0
 *    hold: not (close < 0.98 * EMA20 or EMA10 < EMA30 or 20-day return < -2%)
 *  - inverse-vol weights, then scaled to a 4.5% portfolio vol target and to
 *    the CPPI budget 3 x (equity - floor), max 50% per coin
 *  - 5% deadband: a position is only traded when its target moves more than
 *    that, except that a coin entering from zero always buys (the fix)
 *  - stepped base ladder: base starts at the deposit, every time equity
 *    reaches 2x base the base goes up 1.5x and the floor becomes 0.8x base
 *  - intraday stop on the day's low, sized off the floor
 *
 * No DOM, no network: this file is the numbers, the page draws them.
 */
(function (root) {
  'use strict';

  var SYMS = ['BNB', 'BTC', 'ETH', 'LINK', 'SOL', 'XRP']; // alphabetical, the spec's order
  var MAX_POS = 4;
  var FEE = 0.0015;
  var LADDER_TARGET = 2.0;
  var LADDER_MULT = 1.5;
  var FLOOR_MULT = 0.80;
  var GUARD_PCT = 0.01;
  var WARMUP = 30;
  var EMA_F = 10, EMA_M = 20, EMA_S = 30;
  var ROC_W = 20;
  var VOL_W = 20;
  var VOL_FLOOR = 0.005;
  var EXIT_EMA = 0.98;
  var EXIT_ROC = -0.02;
  var INCUMBENT = 0.25;
  var CPPI = 3.0;
  var VOL_TARGET = 0.045;
  var MAX_W = 0.50;
  var DEADBAND = 0.05;
  var STOP_CAP = 0.20;
  var STOP_MIN = 0.005;
  var MIN_NOTIONAL = 0.01; // trades below a cent are float dust, not trades
  var DAY = 86400000;

  function isoToDay(s) {
    var p = String(s).split('-');
    return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / DAY);
  }
  function dayToIso(d) {
    return new Date(d * DAY).toISOString().slice(0, 10);
  }

  // EMA seeded with the mean of the first n closes, then recursive
  function seededEma(v, n) {
    var out = new Float64Array(v.length);
    out.fill(NaN);
    if (v.length < n) return out;
    var e = 0, i;
    for (i = 0; i < n; i++) e += v[i];
    e /= n;
    out[n - 1] = e;
    var a = 2 / (n + 1);
    for (i = n; i < v.length; i++) { e = a * v[i] + (1 - a) * e; out[i] = e; }
    return out;
  }

  /* raw = {symbols:[{s:'BTC', start:'2017-08-17', d:[[o,h,l,c],...]}]}
     -> per-symbol arrays plus the indicators over that symbol's whole history */
  function prepare(raw) {
    var by = {};
    raw.symbols.forEach(function (o) { by[o.s] = o; });
    var first = Infinity, last = -Infinity;
    var symbols = [];
    SYMS.forEach(function (name) {
      var o = by[name];
      if (!o) return;
      var n = o.d.length;
      var startDay = isoToDay(o.start);
      var open = new Float64Array(n), high = new Float64Array(n),
          low = new Float64Array(n), close = new Float64Array(n);
      for (var i = 0; i < n; i++) {
        var r = o.d[i];
        open[i] = r[0]; high[i] = r[1]; low[i] = r[2]; close[i] = r[3];
      }
      var e10 = seededEma(close, EMA_F);
      var e20 = seededEma(close, EMA_M);
      var e30 = seededEma(close, EMA_S);
      var roc = new Float64Array(n); roc.fill(NaN);
      for (var k = ROC_W; k < n; k++) roc[k] = close[k] / close[k - ROC_W] - 1;
      var rets = new Float64Array(n); rets.fill(NaN);
      for (var j = 1; j < n; j++) rets[j] = close[j] / close[j - 1] - 1;
      var sigma = new Float64Array(n); sigma.fill(NaN);
      for (var w = VOL_W; w < n; w++) {
        var m = 0, q;
        for (q = w - VOL_W + 1; q <= w; q++) m += rets[q];
        m /= VOL_W;
        var ss = 0;
        for (q = w - VOL_W + 1; q <= w; q++) { var dd = rets[q] - m; ss += dd * dd; }
        var sd = Math.sqrt(ss / (VOL_W - 1));
        sigma[w] = sd < VOL_FLOOR ? VOL_FLOOR : sd;
      }
      symbols.push({
        s: name, startDay: startDay, n: n,
        open: open, high: high, low: low, close: close,
        e10: e10, e20: e20, e30: e30, roc: roc, sigma: sigma, rets: rets
      });
      if (startDay < first) first = startDay;
      if (startDay + n - 1 > last) last = startDay + n - 1;
    });
    return { symbols: symbols, firstDay: first, lastDay: last, first: dayToIso(first), last: dayToIso(last) };
  }

  /* run one test period. Returns the daily equity curve plus what the
     period did: buys, sells, final value, ladder steps, first breach. */
  function run(prep, startDay, endDay, opts) {
    opts = opts || {};
    var deposit = opts.deposit || 1000;
    var ladder = opts.ladder !== false;
    var entryBypass = opts.entryBypass !== false; // true = the fix, as charted
    var sy = prep.symbols, nsy = sy.length, i, k;

    if (startDay < prep.firstDay) startDay = prep.firstDay;
    if (endDay > prep.lastDay) endDay = prep.lastDay;
    if (endDay < startDay) return null;

    var cash = deposit;
    var qty = new Float64Array(nsy);
    var B = deposit, F = FLOOR_MULT * B, Fg = (FLOOR_MULT + GUARD_PCT) * B;
    var steps = 0, breach = null, buys = 0, sells = 0;
    var days = [], eq = [], lows = [];
    var prevClose = new Float64Array(nsy); prevClose.fill(NaN);
    var O = new Float64Array(nsy), L = new Float64Array(nsy), C = new Float64Array(nsy);
    var markOpen = new Float64Array(nsy);
    var active = new Array(nsy), entryOk = new Array(nsy), holdOk = new Array(nsy);
    var rocS = new Float64Array(nsy), sigS = new Float64Array(nsy);
    var retsWin = new Array(nsy);
    var wTarget = new Float64Array(nsy), wCurr = new Float64Array(nsy), wExec = new Float64Array(nsy);
    var need = new Float64Array(nsy);

    for (var t = startDay; t <= endDay; t++) {
      // ---- today's bars
      for (i = 0; i < nsy; i++) {
        var p = t - sy[i].startDay;
        if (p >= 0 && p < sy[i].n) {
          O[i] = sy[i].open[p]; L[i] = sy[i].low[p]; C[i] = sy[i].close[p];
        } else {
          O[i] = NaN; L[i] = NaN; C[i] = NaN;
        }
        if (isFinite(C[i])) prevClose[i] = C[i];
        markOpen[i] = isFinite(O[i]) ? O[i] : prevClose[i];
      }
      var E_open = cash;
      for (i = 0; i < nsy; i++) if (isFinite(markOpen[i])) E_open += qty[i] * markOpen[i];

      // ---- ladder
      if (ladder) {
        while (E_open >= LADDER_TARGET * B) {
          B = LADDER_MULT * B; F = FLOOR_MULT * B; Fg = (FLOOR_MULT + GUARD_PCT) * B;
          steps++;
        }
      }

      // ---- signals off the previous bar
      for (i = 0; i < nsy; i++) {
        active[i] = false; entryOk[i] = false; holdOk[i] = false; retsWin[i] = null;
        var pi = t - sy[i].startDay;
        if (pi < 0 || pi === 0) continue;
        var prev = pi - 1;
        var e10 = sy[i].e10[prev], e20 = sy[i].e20[prev], e30 = sy[i].e30[prev];
        var roc = sy[i].roc[prev], sig = sy[i].sigma[prev];
        var pc = sy[i].close[prev];
        var hasHist = (pi >= WARMUP) && isFinite(e30) && isFinite(roc) && isFinite(sig);
        if (!(isFinite(O[i]) && O[i] > 0 && hasHist)) continue;
        active[i] = true;
        rocS[i] = roc; sigS[i] = sig;
        entryOk[i] = (pc > e20) && (e10 > e30) && (roc > 0);
        holdOk[i] = !((pc < EXIT_EMA * e20) || (e10 < e30) || (roc < EXIT_ROC));
        retsWin[i] = sy[i].rets.subarray(prev - VOL_W + 1, prev + 1);
      }

      // ---- which coins to hold
      var Q = [];
      for (i = 0; i < nsy; i++) {
        if (!active[i]) continue;
        if (qty[i] > 0 && holdOk[i]) Q.push(i);
        else if (!(qty[i] > 0) && entryOk[i]) Q.push(i);
      }
      Q.sort(function (a, b) {
        var sa = rocS[a] / sigS[a], sb = rocS[b] / sigS[b];
        var ka = sa + (qty[a] > 0 ? INCUMBENT : 0), kb = sb + (qty[b] > 0 ? INCUMBENT : 0);
        if (ka !== kb) return kb - ka;
        if (sa !== sb) return sb - sa;
        if (rocS[a] !== rocS[b]) return rocS[b] - rocS[a];
        return SYMS[a] < SYMS[b] ? -1 : (SYMS[a] > SYMS[b] ? 1 : 0);
      });
      var S = Q.slice(0, MAX_POS);

      // ---- target weights
      wTarget.fill(0);
      var K_guard = Math.max(0, E_open - Fg);
      var w_cppi = E_open > 0 ? Math.min(1, CPPI * K_guard / E_open) : 0;
      if (S.length && w_cppi > 0) {
        var u = [], tot = 0;
        for (k = 0; k < S.length; k++) { var uu = 1 / sigS[S[k]]; u.push(uu); tot += uu; }
        var tw = u.map(function (x) { return x / tot; });
        var sb;
        if (S.length === 1) {
          sb = sigS[S[0]];
        } else {
          var rows = [], r, a, b;
          for (r = 0; r < VOL_W; r++) {
            var okRow = true, vec = [];
            for (k = 0; k < S.length; k++) {
              var v = retsWin[S[k]][r];
              if (!isFinite(v)) { okRow = false; break; }
              vec.push(v);
            }
            if (okRow) rows.push(vec);
          }
          var mN = S.length, nR = rows.length;
          var means = new Array(mN).fill(0);
          for (r = 0; r < nR; r++) for (k = 0; k < mN; k++) means[k] += rows[r][k];
          for (k = 0; k < mN; k++) means[k] /= nR;
          var cov = [];
          for (a = 0; a < mN; a++) {
            cov.push(new Array(mN));
            for (b = 0; b < mN; b++) {
              var s2 = 0;
              for (r = 0; r < nR; r++) s2 += (rows[r][a] - means[a]) * (rows[r][b] - means[b]);
              cov[a][b] = s2 / (nR - 1);
            }
          }
          var qv = 0;
          for (a = 0; a < mN; a++) for (b = 0; b < mN; b++) qv += tw[a] * tw[b] * cov[a][b];
          sb = Math.max(VOL_FLOOR, Math.sqrt(qv));
        }
        var volScale = Math.min(1, VOL_TARGET / sb);
        var Wtot = Math.min(w_cppi, volScale);
        var rem = S.slice(), budget = Wtot;
        while (rem.length) {
          var denom = 0;
          for (k = 0; k < rem.length; k++) denom += tw[S.indexOf(rem[k])];
          if (denom <= 0) break;
          var capped = false, nxt = [];
          for (k = 0; k < rem.length; k++) {
            var si = S.indexOf(rem[k]);
            var prop = budget * (tw[si] / denom);
            if (prop > MAX_W) { wTarget[rem[k]] = MAX_W; budget -= MAX_W; capped = true; }
            else { wTarget[rem[k]] = prop; nxt.push(rem[k]); }
          }
          if (!capped) break;
          rem = nxt;
        }
      }

      // ---- deadband, then trade at the open
      for (i = 0; i < nsy; i++) {
        wCurr[i] = (isFinite(O[i]) && E_open > 0) ? qty[i] * O[i] / E_open : 0;
      }
      for (i = 0; i < nsy; i++) {
        if (wTarget[i] === 0) wExec[i] = 0;
        else if (entryBypass && wCurr[i] === 0 && wTarget[i] > 0) wExec[i] = wTarget[i];
        else if (Math.abs(wTarget[i] - wCurr[i]) > DEADBAND) wExec[i] = wTarget[i];
        else wExec[i] = wCurr[i];
      }
      var sumExec = 0;
      for (i = 0; i < nsy; i++) sumExec += wExec[i];
      if (sumExec > w_cppi + 1e-9) { for (i = 0; i < nsy; i++) wExec[i] = wTarget[i]; }

      for (i = 0; i < nsy; i++) {
        if (!isFinite(O[i]) || O[i] <= 0) continue;
        var Vc = qty[i] * O[i], Ve = wExec[i] * E_open;
        if (Ve < Vc - 1e-12) {
          var sn;
          if (wExec[i] === 0) { sn = qty[i] * O[i]; qty[i] = 0; }
          else { sn = Vc - Ve; qty[i] -= sn / O[i]; }
          cash += sn * (1 - FEE);
          if (sn >= MIN_NOTIONAL) sells++;
        }
      }
      var totNeed = 0;
      need.fill(0);
      for (i = 0; i < nsy; i++) {
        if (!isFinite(O[i]) || O[i] <= 0) continue;
        var Vc2 = qty[i] * O[i], Ve2 = wExec[i] * E_open;
        if (Ve2 > Vc2 + 1e-12) { need[i] = Ve2 - Vc2; totNeed += need[i]; }
      }
      totNeed *= (1 + FEE);
      var scale = 1;
      if (totNeed > cash && totNeed > 0) scale = cash / totNeed;
      for (i = 0; i < nsy; i++) {
        var bn = need[i] * scale;
        if (!(bn > 0)) continue;
        qty[i] += bn / O[i];
        cash -= bn * (1 + FEE);
        if (bn >= MIN_NOTIONAL) buys++;
      }
      if (Math.abs(cash) < 1e-10) cash = 0;

      // ---- intraday stops
      var Npost = 0;
      for (i = 0; i < nsy; i++) if (isFinite(O[i])) Npost += qty[i] * O[i];
      if (Npost > 0) {
        var Epost = cash + Npost;
        var Kpost = Math.max(0, Epost - Fg);
        var dFloor = Math.max(STOP_MIN, (Kpost / Npost - FEE) / (1 - FEE));
        var dStop = Math.min(STOP_CAP, dFloor);
        for (i = 0; i < nsy; i++) {
          if (qty[i] > 0 && isFinite(L[i]) && isFinite(O[i])) {
            var Sp = (1 - dStop) * O[i];
            if (L[i] <= Sp) {
              var fill = Math.min(O[i], Sp);
              var sv = qty[i] * fill;
              cash += sv * (1 - FEE);
              qty[i] = 0;
              if (sv >= MIN_NOTIONAL) sells++;
            }
          }
        }
      }

      // ---- mark to close
      var Eclose = cash, Elow = cash;
      for (i = 0; i < nsy; i++) {
        if (!isFinite(C[i])) continue;
        Eclose += qty[i] * C[i];
        Elow += qty[i] * (isFinite(L[i]) ? L[i] : C[i]);
      }
      var lo = Math.min(Eclose, Elow);
      if (ladder && breach === null && lo < F) breach = { day: t, low: lo, floor: F };
      days.push(t); eq.push(Eclose); lows.push(lo);
    }

    return {
      start: startDay, end: endDay, days: days, eq: eq, lows: lows,
      deposit: deposit, buys: buys, sells: sells,
      final: eq.length ? eq[eq.length - 1] : deposit,
      steps: steps, breach: breach
    };
  }

  var api = {
    SYMS: SYMS, prepare: prepare, run: run,
    isoToDay: isoToDay, dayToIso: dayToIso,
    constants: {
      MAX_POS: MAX_POS, FEE: FEE, LADDER_TARGET: LADDER_TARGET, DEADBAND: DEADBAND,
      WARMUP: WARMUP, MAX_W: MAX_W, VOL_TARGET: VOL_TARGET, CPPI: CPPI
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CryptoEngine = api;
})(typeof window !== 'undefined' ? window : this);
