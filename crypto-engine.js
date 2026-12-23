/* R7 dual-momentum engine.
 *
 * Exact port of the frozen research champion
 * `R7_DualMom_W7_28d_VP_tv40__cap100` (Dart, 961 lines, v1.3.0-demo), kept
 * parameter-for-parameter:
 *
 *  - b1  TSMOM: share of positive ROC over 30 / 90 / 365 days
 *  - z1  Zarattini: nine Donchian windows (5 10 20 30 60 90 150 250 360).
 *        Each window enters when the close breaks the prior window's high,
 *        trails at the midpoint of the current window's high/low and exits
 *        when the close falls below that trail. z1 = share of windows in.
 *  - b2  weekly ROC over 7 / 14 / 21 / 28 days, same share-of-positive idea
 *  - c1  1 while the close is above SMA200
 *  - e3  (b1 + z1 + b2 + c1) / 4
 *  - cmom ROC(28) — the ranking and momentum gate
 *  - volume profile: 90 days of closed hourly candles, 50 bins, 70% value
 *    area, at least 1,620 hourly bars, x1.00 above VAH, x0.50 inside the
 *    value area, x0.25 below VAL, x1.00 while warming up
 *  - Yang-Zhang annualised volatility over 90 daily bars, floored at 10%
 *  - final signal = top-2 AND e3 > 0 AND roc28 > 0, times the volume-profile
 *    multiplier
 *  - raw weight = signal x (40% / yzVol) / sqrt(2.0); all weights scaled down
 *    proportionally when the total passes 1.00; no per-coin cap, no forced
 *    cash reserve
 *  - ranking every Monday by ROC(28), top two kept, evaluated at the 00:00 UTC
 *    daily close
 *  - rebalance only when the relative drift of a weight passes 20%
 *  - cap 1.00, spot long only, no leverage, no stops at all
 *
 * Two things this page cannot carry, both labelled in the UI:
 *  1. The volume profile needs 90 days of hourly bars per coin. The page's
 *     dataset is daily only, so the profile runs at its warming-up x1.00 and
 *     never scales a position. computeVolumeProfile() is a full port, so the
 *     component switches on the day hourly bars are available.
 *  2. The engine has no stop, so no loss limit is enforced by its design.
 *
 * The three assets are R7's own shape: a three-asset engine that keeps the top
 * two. SYMS is the one line to change if a different trio is wanted.
 *
 * Decisions are taken on a day's close (the 00:00 UTC evaluation) and executed
 * at the next day's open, so nothing in the curve uses a price it could not
 * have traded. 0.15% fee per side, the page's existing assumption.
 *
 * No DOM, no network: this file is the numbers, the page draws them.
 */
(function (root) {
  'use strict';

  var SYMS = ['BTC', 'ETH', 'SOL'];

  var B1_WINDOWS = [30, 90, 365];
  var Z1_WINDOWS = [5, 10, 20, 30, 60, 90, 150, 250, 360];
  var B2_WINDOWS = [7, 14, 21, 28];
  var C1_SMA = 200;
  var CMOM_ROC = 28;
  var VP_WINDOW_DAYS = 90;
  var VP_BINS = 50;
  var VP_VALUE_AREA = 0.70;
  var VP_MIN_HOURLY = 1620;
  var VOL_LOOKBACK = 90;
  var TARGET_VOL = 0.40;
  var YZ_FLOOR = 0.10;
  var N_EFF = 2.0;
  var TOP_K = 2;
  var REBALANCE_DRIFT = 0.20;
  var CAP = 1.00;
  var FEE = 0.0015;
  var MIN_NOTIONAL = 0.01;
  var DAY = 86400000;

  function isoToDay(s) {
    var p = String(s).split('-');
    return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / DAY);
  }
  function dayToIso(d) {
    return new Date(d * DAY).toISOString().slice(0, 10);
  }
  function isMonday(day) {
    return new Date(day * DAY).getUTCDay() === 1;
  }

  function sma(v, period) {
    var p = period < 2 ? 2 : period, n = v.length;
    var out = new Float64Array(n); out.fill(NaN);
    if (n < p) return out;
    var sum = 0;
    for (var i = 0; i < n; i++) {
      sum += v[i];
      if (i >= p) sum -= v[i - p];
      if (i >= p - 1) out[i] = sum / p;
    }
    return out;
  }

  function roc(c, period) {
    var p = period < 2 ? 2 : period, n = c.length;
    var out = new Float64Array(n); out.fill(NaN);
    for (var i = p; i < n; i++) {
      var prev = c[i - p];
      if (prev > 0) out[i] = (c[i] - prev) / prev;
    }
    return out;
  }

  // share of the given lookbacks whose ROC is positive
  function sharePositive(c, windows) {
    var n = c.length, rs = windows.map(function (w) { return roc(c, w); });
    var out = new Float64Array(n);
    for (var i = 0; i < n; i++) {
      var valid = 0, pos = 0;
      for (var k = 0; k < rs.length; k++) {
        var v = rs[k][i];
        if (!isNaN(v)) { valid++; if (v > 0) pos++; }
      }
      out[i] = valid ? pos / valid : 0;
    }
    return out;
  }

  // Zarattini: Donchian entry on the prior window's high, trail at the
  // midpoint of the current window's high/low, exit below the trail.
  function z1Zarattini(c) {
    var n = c.length;
    var scores = new Float64Array(n), counts = new Int32Array(n);
    for (var wi = 0; wi < Z1_WINDOWS.length; wi++) {
      var lp = Z1_WINDOWS[wi] < 2 ? 2 : Z1_WINDOWS[wi];
      var inPos = false, trail = -1;
      for (var i = lp; i < n; i++) {
        counts[i]++;
        var priorMax = c[i - lp];
        for (var k = i - lp + 1; k < i; k++) if (c[k] > priorMax) priorMax = c[k];
        var winHi = c[i - lp + 1], winLo = c[i - lp + 1];
        for (var j = i - lp + 2; j <= i; j++) {
          var v = c[j];
          if (v > winHi) winHi = v;
          if (v < winLo) winLo = v;
        }
        var mid = 0.5 * (winHi + winLo), cl = c[i];
        if (!inPos) {
          if (cl > priorMax) { inPos = true; trail = mid; }
        } else {
          if (mid > trail) trail = mid;
          if (cl < trail) { inPos = false; trail = -1; }
        }
        if (inPos) scores[i] += 1;
      }
    }
    var out = new Float64Array(n);
    for (var q = 0; q < n; q++) out[q] = counts[q] > 0 ? scores[q] / counts[q] : 0;
    return out;
  }

  function c1Sma200(c) {
    var m = sma(c, C1_SMA), out = new Float64Array(c.length);
    for (var i = 0; i < c.length; i++) out[i] = (!isNaN(m[i]) && c[i] > m[i]) ? 1 : 0;
    return out;
  }

  // Yang-Zhang annualised volatility, 90-bar lookback, 10% floor.
  function yzVol(o, h, l, c, lookback) {
    var n = c.length, win = lookback < 10 ? 10 : lookback;
    var out = new Float64Array(n); out.fill(NaN);
    if (n <= win) return out;
    var oa = new Float64Array(n), ca = new Float64Array(n), rs = new Float64Array(n);
    for (var i = 1; i < n; i++) {
      var op = o[i], hi = h[i], lo = l[i], cl = c[i], pcl = c[i - 1];
      if (op > 0 && hi > 0 && lo > 0 && cl > 0 && pcl > 0) {
        var oi = Math.log(op / pcl), ci = Math.log(cl / op);
        var ui = Math.log(hi / op), di = Math.log(lo / op);
        oa[i] = oi; ca[i] = ci; rs[i] = ui * (ui - ci) + di * (di - ci);
      }
    }
    var kk = 0.34 / (1.34 + (win + 1) / (win - 1));
    var sqrt365 = Math.sqrt(365), denom = win - 1;
    for (i = win; i < n; i++) {
      var start = i - win + 1, sumO = 0, sumC = 0, sumRs = 0, j;
      for (j = start; j <= i; j++) { sumO += oa[j]; sumC += ca[j]; sumRs += rs[j]; }
      var mo = sumO / win, mc = sumC / win, vo = 0, vc = 0;
      for (j = start; j <= i; j++) {
        var dO = oa[j] - mo, dC = ca[j] - mc;
        vo += dO * dO; vc += dC * dC;
      }
      vo /= denom; vc /= denom;
      var varYz = vo + kk * vc + (1 - kk) * (sumRs / win);
      out[i] = Math.max(YZ_FLOOR, Math.sqrt(Math.max(varYz, 1e-12)) * sqrt365);
    }
    return out;
  }

  /* Volume profile at one day's close, strictly causal: only closed hourly
     bars whose close time is at or before that day's close are used.
     hourly = [{t, o, h, l, c, v}] with t = bar close time in ms. */
  function computeVolumeProfile(dayClosePrice, dayCloseTimeMs, hourly) {
    var winStart = dayCloseTimeMs - VP_WINDOW_DAYS * DAY + 1;
    var minCoverage = Math.max(24, VP_MIN_HOURLY);
    var inWin = [], maxH1 = null;
    (hourly || []).forEach(function (b) {
      if (b.closed === false) return;
      if (b.t > dayCloseTimeMs || b.t < winStart) return;
      inWin.push(b);
      if (maxH1 === null || b.t > maxH1) maxH1 = b.t;
    });
    function warm(bars) {
      return { poc: null, vah: null, val: null, multiplier: 1.0,
               zone: 'WARMING_UP', warmedUp: false, bars: bars };
    }
    if (inWin.length < minCoverage) return warm(inWin.length);

    var loW = inWin[0].l, hiW = inWin[0].h;
    for (var j = 1; j < inWin.length; j++) {
      if (inWin[j].l < loW) loW = inWin[j].l;
      if (inWin[j].h > hiW) hiW = inWin[j].h;
    }
    var span = hiW - loW;
    if (span <= 1e-12) {
      return { poc: dayClosePrice, vah: dayClosePrice, val: dayClosePrice,
               multiplier: 0.50, zone: 'INSIDE_VA', warmedUp: true, bars: inWin.length };
    }
    var bw = span / VP_BINS, invBw = VP_BINS / span;
    var bins = new Float64Array(VP_BINS), totV = 0;
    for (var q = 0; q < inWin.length; q++) {
      var b = inWin[q];
      var tp = (b.h + b.l + b.c) / 3;
      var qv = tp * b.v;
      var bi = Math.floor((tp - loW) * invBw);
      if (bi >= VP_BINS) bi = VP_BINS - 1; else if (bi < 0) bi = 0;
      bins[bi] += qv; totV += qv;
    }
    if (totV <= 0) return warm(inWin.length);

    var pocIdx = 0, pocV = bins[0];
    for (var z = 1; z < VP_BINS; z++) if (bins[z] > pocV) { pocV = bins[z]; pocIdx = z; }

    var targetV = VP_VALUE_AREA * totV, accV = bins[pocIdx], loIdx = pocIdx, hiIdx = pocIdx;
    while (accV < targetV && (loIdx > 0 || hiIdx < VP_BINS - 1)) {
      var upV = hiIdx + 1 < VP_BINS ? bins[hiIdx + 1] : -1;
      var dnV = loIdx - 1 >= 0 ? bins[loIdx - 1] : -1;
      if (upV >= dnV && hiIdx + 1 < VP_BINS) { hiIdx++; accV += bins[hiIdx]; }
      else if (loIdx - 1 >= 0) { loIdx--; accV += bins[loIdx]; }
      else break;
    }
    var poc = loW + (pocIdx + 0.5) * bw;
    var vah = loW + (hiIdx + 1) * bw;
    var val = loW + loIdx * bw;
    var mult, zone;
    if (dayClosePrice > vah) { mult = 1.00; zone = 'ABOVE_VAH'; }
    else if (dayClosePrice >= val) { mult = 0.50; zone = 'INSIDE_VA'; }
    else { mult = 0.25; zone = 'BELOW_VAL'; }
    return { poc: poc, vah: vah, val: val, multiplier: mult, zone: zone,
             warmedUp: true, bars: inWin.length };
  }

  /* raw = {symbols:[{s:'BTC', start:'2017-08-17', d:[[o,h,l,c],...]}]}
     vp  = assets/crypto-vp.json (optional): one multiplier code per day per
           coin, built from 90 days of real hourly bars by vp-build.mjs.
     -> the three R7 assets with every indicator over their whole history,
        plus the weekly top-2 ranking over the window where all three exist. */
  function prepare(raw, vp) {
    var by = {};
    ((raw && raw.symbols) || []).forEach(function (o) { by[o.s] = o; });
    var syms = [], first = Infinity, last = -Infinity;
    SYMS.forEach(function (name) {
      var o = by[name];
      if (!o) return;
      var n = o.d.length, startDay = isoToDay(o.start);
      var open = new Float64Array(n), high = new Float64Array(n),
          low = new Float64Array(n), close = new Float64Array(n);
      for (var i = 0; i < n; i++) {
        var r = o.d[i];
        open[i] = r[0]; high[i] = r[1]; low[i] = r[2]; close[i] = r[3];
      }
      var b1 = sharePositive(close, B1_WINDOWS);
      var b2 = sharePositive(close, B2_WINDOWS);
      var z1 = z1Zarattini(close);
      var c1 = c1Sma200(close);
      var e3 = new Float64Array(n);
      for (i = 0; i < n; i++) e3[i] = (b1[i] + z1[i] + b2[i] + c1[i]) / 4;
      syms.push({
        s: name, startDay: startDay, n: n,
        open: open, high: high, low: low, close: close,
        b1: b1, z1: z1, b2: b2, c1: c1, e3: e3,
        roc28: roc(close, CMOM_ROC), yz: yzVol(open, high, low, close, VOL_LOOKBACK)
      });
      if (startDay < first) first = startDay;
      if (startDay + n - 1 > last) last = startDay + n - 1;
    });

    var prep = { symbols: syms, complete: syms.length === SYMS.length,
                 firstDay: first, lastDay: last,
                 first: dayToIso(first), last: dayToIso(last),
                 n: 0, off: [], rankPos: [], rankMult: [], activeRankDay: null,
                 vp: null, vpMult: [], vpZone: [], vpActive: false, vpWarmDays: 0 };

    if (prep.complete) {
      // R7 ranks across its three assets, so only the days all three share count.
      first = -Infinity; last = Infinity;
      syms.forEach(function (s) {
        if (s.startDay > first) first = s.startDay;
        if (s.startDay + s.n - 1 < last) last = s.startDay + s.n - 1;
      });
      prep.firstDay = first; prep.lastDay = last;
      prep.first = dayToIso(first); prep.last = dayToIso(last);
      var nCommon = last - first + 1;
      prep.n = nCommon;

      syms.forEach(function (s) {
        prep.off.push(first - s.startDay);
        prep.rankPos.push(new Int8Array(nCommon));
        prep.rankMult.push(new Float64Array(nCommon));
        prep.vpMult.push(null);
        prep.vpZone.push(null);
      });

      // Volume profile: one multiplier per day, from the hourly-bar table.
      // Without it (or beyond its last day) the component sits at its
      // warming-up x1.00, which is what the engine does with too few bars.
      if (vp && vp.symbols && vp.first === prep.first) {
        var usable = true;
        syms.forEach(function (s, i) {
          var row = vp.symbols[s.s];
          if (!row || typeof row.codes !== 'string' || row.codes.length < Math.min(nCommon, 30)) { usable = false; return; }
          var mult = new Float64Array(nCommon); mult.fill(1.0);
          var zone = new Int8Array(nCommon);
          var upto = Math.min(nCommon, row.codes.length);
          for (var d2 = 0; d2 < upto; d2++) {
            var ch = row.codes.charAt(d2);
            zone[d2] = ch === '1' ? 1 : ch === '2' ? 2 : ch === '3' ? 3 : 0;
            mult[d2] = ch === '2' ? 0.50 : ch === '3' ? 0.25 : 1.00;
            if (ch === '0') prep.vpWarmDays++;
          }
          prep.vpMult[i] = mult;
          prep.vpZone[i] = zone;
        });
        if (usable) { prep.vp = vp; prep.vpActive = true; }
        else { prep.vpWarmDays = 0; }
      }

      // Monday ranking by ROC(28); the first ranking lands on the first day
      // where all three have 28 days of history.
      var pos = syms.map(function () { return 0; });
      var mult = syms.map(function () { return 0; });
      var initialized = false;
      for (var d = 0; d < nCommon; d++) {
        var day = first + d;
        if (!initialized || isMonday(day)) {
          var ranked = [];
          for (var s2 = 0; s2 < syms.length; s2++) {
            var idx = d + prep.off[s2];
            var rv = syms[s2].roc28[idx];
            if (!isNaN(rv)) ranked.push({ roc: rv, i: s2 });
          }
          if (ranked.length === syms.length) {
            ranked.sort(function (a, b) {
              if (Math.abs(b.roc - a.roc) > 1e-12) return b.roc - a.roc;
              return a.i - b.i;
            });
            for (var r2 = 0; r2 < ranked.length; r2++) {
              mult[ranked[r2].i] = r2 < TOP_K ? 1 : 0;
              pos[ranked[r2].i] = r2 + 1;
            }
            initialized = true;
            prep.activeRankDay = day;
          }
        }
        for (var s3 = 0; s3 < syms.length; s3++) {
          prep.rankPos[s3][d] = pos[s3];
          prep.rankMult[s3][d] = mult[s3];
        }
      }
    }
    return prep;
  }

  /* Target weights from the signals at common index d (that day's close). */
  function targetWeights(prep, d) {
    var sy = prep.symbols, nsy = sy.length;
    var raw = new Float64Array(nsy), out = new Float64Array(nsy);
    var total = 0, portFactor = 1 / Math.sqrt(N_EFF);
    for (var i = 0; i < nsy; i++) {
      var idx = d + prep.off[i];
      var e3 = sy[i].e3[idx], rc = sy[i].roc28[idx], yz = sy[i].yz[idx];
      var rm = prep.rankMult[i][d];
      // x1.00 above VAH, x0.50 inside the value area, x0.25 below VAL, and
      // x1.00 while warming up or past the end of the hourly table.
      var vpMult = prep.vpMult[i] ? prep.vpMult[i][d] : 1.0;
      var vpSig = e3 > 0 ? e3 * vpMult : 0;
      var finalSig = (rm > 0 && e3 > 0 && !isNaN(rc) && rc > 0) ? rm * vpSig : 0;
      raw[i] = (!isNaN(yz) && finalSig > 0) ? finalSig * (TARGET_VOL / yz) * portFactor : 0;
      total += raw[i];
    }
    var scale = total > CAP ? CAP / total : 1;
    for (i = 0; i < nsy; i++) out[i] = raw[i] * scale;
    return out;
  }

  /* Zarattini's 20% relative rebalance rule, exactly as classifyRebalanceAction
     in the Dart engine: an empty target exits, a zero holding enters, and an
     existing holding is only traded when |cur - target| / target passes 20%. */
  function weightToHold(cur, target) {
    if (target <= 1e-6) return cur > 1e-9 ? 0 : cur;
    if (cur <= 1e-9) return target;
    var drift = Math.abs(cur - target) / Math.max(target, 1e-9);
    return drift > REBALANCE_DRIFT ? target : cur;
  }

  /* Run one test period. Decisions on each day's close, trades at the next
     day's open, no stops, 100% cap. */
  function run(prep, startDay, endDay, opts) {
    opts = opts || {};
    if (!prep || !prep.complete || !prep.n) return null;
    var deposit = opts.deposit || 1000;
    var d0 = Math.max(startDay, prep.firstDay);
    var d1 = Math.min(endDay, prep.lastDay);
    if (d1 < d0) return null;

    var sy = prep.symbols, nsy = sy.length;
    var qty = new Float64Array(nsy), cash = deposit;
    var days = [], eq = [];
    var buys = 0, sells = 0, peak = deposit, maxDD = 0;
    var O = new Float64Array(nsy), C = new Float64Array(nsy), wCur = new Float64Array(nsy);
    var wExec = new Float64Array(nsy), need = new Float64Array(nsy);

    var startIdx = d0 - prep.firstDay, endIdx = d1 - prep.firstDay;
    for (var d = startIdx; d <= endIdx; d++) {
      var i, idx;
      for (i = 0; i < nsy; i++) {
        idx = d + prep.off[i];
        O[i] = sy[i].open[idx];
        C[i] = sy[i].close[idx];
      }
      var eOpen = cash;
      for (i = 0; i < nsy; i++) eOpen += qty[i] * O[i];

      if (d > 0 && eOpen > 0) {
        var tw = targetWeights(prep, d - 1);   // yesterday's close decided this
        for (i = 0; i < nsy; i++) {
          wCur[i] = qty[i] * O[i] / eOpen;
          wExec[i] = weightToHold(wCur[i], tw[i]);
        }
        // sells first, so their cash funds the buys
        for (i = 0; i < nsy; i++) {
          var Vc = qty[i] * O[i], Ve = wExec[i] * eOpen;
          if (Ve < Vc - 1e-12) {
            var sn = Vc - Ve;
            qty[i] -= sn / O[i];
            if (qty[i] < 1e-12) qty[i] = 0;
            cash += sn * (1 - FEE);
            if (sn >= MIN_NOTIONAL) sells++;
          }
        }
        var totNeed = 0;
        for (i = 0; i < nsy; i++) {
          var Vc2 = qty[i] * O[i], Ve2 = wExec[i] * eOpen;
          need[i] = Ve2 > Vc2 + 1e-12 ? Ve2 - Vc2 : 0;
          totNeed += need[i];
        }
        var scale = 1;
        if (totNeed * (1 + FEE) > cash && totNeed > 0) scale = cash / (totNeed * (1 + FEE));
        for (i = 0; i < nsy; i++) {
          var bn = need[i] * scale;
          if (!(bn > 0)) continue;
          qty[i] += bn / O[i];
          cash -= bn * (1 + FEE);
          if (bn >= MIN_NOTIONAL) buys++;
        }
        if (Math.abs(cash) < 1e-10) cash = 0;
      }

      var eClose = cash;
      for (i = 0; i < nsy; i++) eClose += qty[i] * C[i];
      days.push(d0 + (d - startIdx));
      eq.push(eClose);
      if (eClose > peak) peak = eClose;
      var dd = peak > 0 ? 1 - eClose / peak : 0;
      if (dd > maxDD) maxDD = dd;
    }

    return {
      start: d0, end: d1, days: days, eq: eq, deposit: deposit,
      buys: buys, sells: sells,
      final: eq.length ? eq[eq.length - 1] : deposit,
      maxDD: maxDD, steps: 0, breach: null
    };
  }

  /* Per-asset components at one day's close, for checking the engine against
     the Dart source and for showing why a weight is what it is. */
  function explain(prep, day) {
    if (!prep || !prep.complete) return null;
    var d = day - prep.firstDay;
    if (d < 0 || d >= prep.n) return null;
    var tw = targetWeights(prep, d), out = [];
    for (var i = 0; i < prep.symbols.length; i++) {
      var s = prep.symbols[i], idx = d + prep.off[i];
      out.push({
        s: s.s, b1: s.b1[idx], z1: s.z1[idx], b2: s.b2[idx], c1: s.c1[idx],
        e3: s.e3[idx], roc28: s.roc28[idx], yz: s.yz[idx],
        rankPos: prep.rankPos[i][d], rankMult: prep.rankMult[i][d],
        vpMult: prep.vpMult[i] ? prep.vpMult[i][d] : 1.0,
        vpZone: ['WARMING_UP', 'ABOVE_VAH', 'INSIDE_VA', 'BELOW_VAL'][prep.vpZone[i] ? prep.vpZone[i][d] : 0],
        target: tw[i]
      });
    }
    return out;
  }

  var api = {
    SYMS: SYMS, prepare: prepare, run: run, explain: explain,
    targetWeights: targetWeights, computeVolumeProfile: computeVolumeProfile,
    isoToDay: isoToDay, dayToIso: dayToIso,
    constants: {
      B1_WINDOWS: B1_WINDOWS, Z1_WINDOWS: Z1_WINDOWS, B2_WINDOWS: B2_WINDOWS,
      C1_SMA: C1_SMA, CMOM_ROC: CMOM_ROC, VP_WINDOW_DAYS: VP_WINDOW_DAYS,
      VP_BINS: VP_BINS, VP_VALUE_AREA: VP_VALUE_AREA, VP_MIN_HOURLY: VP_MIN_HOURLY,
      VOL_LOOKBACK: VOL_LOOKBACK, TARGET_VOL: TARGET_VOL, YZ_FLOOR: YZ_FLOOR,
      N_EFF: N_EFF, TOP_K: TOP_K, REBALANCE_DRIFT: REBALANCE_DRIFT,
      CAP: CAP, FEE: FEE
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CryptoEngine = api;
})(typeof window !== 'undefined' ? window : this);
