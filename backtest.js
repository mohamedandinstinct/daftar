/* IA — محرك المحاكاة: قاعدة الـ3 خطوط (SMA 50/100/200)، محفظة بتتنفّذ على افتتاح اليوم اللي بعده،
   ومحفظة شراء واحتفاظ. كله دوال صافية على شموع [{t,o,c}] عشان تتجرّب في node.
   المواصفات دي مطابقة للي اتفق عليه مع مهمة البحث: تعرّض 0 / ⅓ / ⅔ / 1، عمولة 0.15% لكل جهة،
   أقل أمر $5، وخطوة 0.00001 BTC. مفيش فلوس حقيقية ومفيش مفاتيح. */
(function(root){
  if (root.iaBacktest) return;

  var FEE = 0.0015;        // 0.10% عمولة + 0.05% انزلاق، لكل جهة
  var START = 1000;        // رأس المال الافتراضي
  var MIN_ORDER = 5;       // أقل أمر بالدولار
  var LOT = 0.00001;       // خطوة كمية البيتكوين
  var WARMUP = 200;        // شمعات لازم قبل أول قرار (عشان SMA200)

  function sma(vals, n){
    var out = new Array(vals.length), sum = 0;
    for (var i = 0; i < vals.length; i++){
      sum += vals[i];
      if (i >= n) sum -= vals[i - n];
      out[i] = i >= n - 1 ? sum / n : null;
    }
    return out;
  }

  // تعرّض الهدف لكل يوم من إغلاق نفس اليوم (بيتنفّذ على افتتاح اليوم اللي بعده)
  function ruleTargets(bars){
    var closes = bars.map(function(b){ return b.c; });
    var s50 = sma(closes, 50), s100 = sma(closes, 100), s200 = sma(closes, 200);
    var out = new Array(bars.length);
    for (var i = 0; i < bars.length; i++){
      if (s200[i] == null) { out[i] = 0; continue; }
      var v = (closes[i] > s50[i] ? 1 : 0) + (closes[i] > s100[i] ? 1 : 0) + (closes[i] > s200[i] ? 1 : 0);
      // المواصفة بتقول 0.3333 و 0.6667 (مش 1/3 بالظبط) — والفرق ده بيظهر في القرش
      out[i] = v === 3 ? 1 : v === 2 ? 0.6667 : v === 1 ? 0.3333 : 0;
    }
    return out;
  }

  function holdTargets(bars){
    var out = new Array(bars.length);
    for (var i = 0; i < bars.length; i++) out[i] = 1;
    return out;
  }

  /* المحاكاة: الوحدات بتتخزن كعدد صحيح من قطع 0.00001 BTC — مش كسر عشري.
     target[i] هو التعرّض المطلوب اللي بيتنفّذ على افتتاح i+1. */
  function simulate(bars, target, opts){
    var o = opts || {};
    var fee = o.fee == null ? FEE : o.fee;
    var start = o.start || START;
    var minOrder = o.minOrder == null ? MIN_ORDER : o.minOrder;
    var cash = start, units = 0, fees = 0, lastWant = null;
    var values = [], trades = [], peak = start, maxDD = 0;

    for (var i = 0; i < bars.length; i++){
      var px = bars[i].o;
      var up = px * LOT;                       // قيمة القطعة الواحدة بالدولار

      if (i > 0 && px > 0 && up > 0){
        var want = target[i - 1];
        // بنتداول بس لما التعرّض المطلوب يتغيّر — مش بنعيد الموازنة كل يوم
        if (want !== lastWant) {
          lastWant = want;
          var wantUnits = Math.floor((cash + units * up) * want / up);
          var delta = wantUnits - units;
          var q = 0, notional = 0, f = 0;
          if (delta > 0) {
            q = Math.min(delta, Math.floor(cash / (up * (1 + fee))));
            notional = q * up;
            if (q > 0 && notional >= minOrder) {
              f = notional * fee;
              cash -= notional + f;
              units += q;
            } else { q = 0; }
          } else if (delta < 0) {
            q = Math.min(-delta, units);
            notional = q * up;
            if (q > 0 && notional >= minOrder) {
              f = notional * fee;
              cash += notional - f;
              units -= q;
            } else { q = 0; }
          }
          if (q > 0) {
            fees += f;
            trades.push({
              t: bars[i].t, side: delta > 0 ? 'buy' : 'sell', price: px,
              btc: q * LOT, usd: notional, fee: f, lots: q,
              v: cash + units * up
            });
          }
        }
      }

      var v = cash + units * up;               // القيمة عند افتتاح اليوم (بعد التنفيذ)
      values.push({ t: bars[i].t, v: v });
      if (v > peak) peak = v;
      var dd = peak > 0 ? (v - peak) / peak : 0;
      if (dd < maxDD) maxDD = dd;
    }

    var last = values.length ? values[values.length - 1].v : start;
    return {
      curve: values, trades: trades, start: start, final: last,
      pct: (last / start - 1) * 100, maxDD: maxDD * 100, fees: fees,
      units: units
    };
  }

  function runRule(allBars, fromT, toT, opts){
    return sliceRun(allBars, windowIdx(allBars, fromT, toT), ruleTargets(allBars), opts);
  }
  function runHold(allBars, fromT, toT, opts){
    return sliceRun(allBars, windowIdx(allBars, fromT, toT), holdTargets(allBars), opts);
  }
  function runModel(allBars, positions, fromT, toT, opts){
    return sliceRun(allBars, windowIdx(allBars, fromT, toT), positions, opts);
  }

  // نافذة المحاكاة: المؤشرات بتتحسب على كل الشموع (عشان الـwarm-up)، والتنفيذ على شموع النافذة بس
  function windowIdx(allBars, fromT, toT){
    var idx = [];
    for (var i = 0; i < allBars.length; i++) if (allBars[i].t >= fromT && allBars[i].t <= toT) idx.push(i);
    return idx;
  }
  function sliceRun(allBars, idx, targets, opts){
    var bars = idx.map(function(i){ return allBars[i]; });
    var tgt = idx.map(function(i){ return targets[i]; });
    return simulate(bars, tgt, opts);
  }
  function runRule(allBars, fromT, toT, opts){
    return sliceRun(allBars, windowIdx(allBars, fromT, toT), ruleTargets(allBars), opts);
  }
  function runHold(allBars, fromT, toT, opts){
    return sliceRun(allBars, windowIdx(allBars, fromT, toT), holdTargets(allBars), opts);
  }
  function runModel(allBars, positions, fromT, toT, opts){
    return sliceRun(allBars, windowIdx(allBars, fromT, toT), positions, opts);
  }

  // شرط إن القاعدة قادرة تحكم: لازم 200 شمعة قبل أول يوم في النافذة
  function warmedUp(allBars, fromT){ return allBars.filter(function(b){ return b.t < fromT; }).length >= WARMUP; }

  function windowBars(allBars, fromT, toT){
    return allBars.filter(function(b){ return b.t >= fromT && b.t <= toT; });
  }

  root.iaBacktest = {
    FEE: FEE, START: START, MIN_ORDER: MIN_ORDER, LOT: LOT, WARMUP: WARMUP,
    sma: sma, ruleTargets: ruleTargets, holdTargets: holdTargets,
    simulate: simulate, runRule: runRule, runHold: runHold, runModel: runModel,
    warmedUp: warmedUp, windowBars: windowBars
  };
})(typeof window !== 'undefined' ? window : globalThis);
