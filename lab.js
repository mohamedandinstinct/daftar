/* IA — مختبر الاستراتيجية في صفحة البيتكوين.
   مدى تدريب ومدى اختبار، شموع يومية من السوق (بتتخزن على الجهاز)، و3 خطوط من $1,000 على مدى الاختبار.
   مفيش فلوس حقيقية ومفيش مفاتيح: حساب على داتا تاريخية بس، كله على الجهاز. */
(function(root){
  if (root.iaLab) return;
  var host = document.getElementById('lab');
  if (!host || !root.iaBacktest) return;

  var DAY = 86400000;
  var DB = 'daftar-btc', STORE = 'klines', CKEY = 'BTCUSDT:1d';
  var FIRST_BAR = Date.UTC(2017, 7, 17);        // أول شمعة BTCUSDT على Binance
  var MIN_DAYS = 30;
  var BINANCE = 'https://data-api.binance.vision/api/v3/klines';
  var BITSTAMP = 'https://www.bitstamp.net/api/v2/ohlc/btcusdt/';

  var B = root.iaBacktest;

  /* ---------------- أدوات ---------------- */
  function dayStart(ms){ var d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); }
  function fmtDay(ms){
    var d = new Date(ms);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function fmtMoney(v){
    var n = Math.round(v);
    return '$' + n.toLocaleString('en-US');
  }
  function fmtPrice(v){ return '$' + Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 }); }
  function pct(v){ return (v >= 0 ? '+' : '') + v.toFixed(1) + '%'; }
  function days(a, b){ return Math.round((b - a) / DAY) + 1; }

  /* ---------------- تخزين الشموع ---------------- */
  var dbp = null;
  function openDB(){
    if (dbp) return dbp;
    dbp = new Promise(function(res){
      if (!root.indexedDB) { res(null); return; }
      var rq = root.indexedDB.open(DB, 1);
      rq.onupgradeneeded = function(){ var d = rq.result; if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE); };
      rq.onsuccess = function(){ res(rq.result); };
      rq.onerror = function(){ res(null); };
    });
    return dbp;
  }
  function cacheGet(){
    return openDB().then(function(db){
      if (!db) return null;
      return new Promise(function(res){
        try {
          var rq = db.transaction(STORE, 'readonly').objectStore(STORE).get(CKEY);
          rq.onsuccess = function(){ res(rq.result || null); };
          rq.onerror = function(){ res(null); };
        } catch(e){ res(null); }
      });
    });
  }
  function cachePut(candles, savedAt){
    return openDB().then(function(db){
      if (!db) return false;
      return new Promise(function(res){
        try {
          var tx = db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).put({ candles: candles, savedAt: savedAt || Date.now() }, CKEY);
          tx.oncomplete = function(){ res(true); };
          tx.onerror = function(){ res(false); };
        } catch(e){ res(false); }
      });
    });
  }

  /* ---------------- جلب الشموع ---------------- */
  function jget(url){
    return fetch(url, { cache: 'no-store' }).then(function(r){
      if (!r.ok) { var e = new Error('http ' + r.status); e.status = r.status; throw e; }
      return r.json();
    });
  }
  function binancePage(from, to){
    var q = BINANCE + '?symbol=BTCUSDT&interval=1d&startTime=' + from + '&endTime=' + to + '&limit=1000';
    return jget(q).then(function(rows){
      return (rows || []).map(function(k){ return { t: k[0], o: parseFloat(k[1]), c: parseFloat(k[4]) }; })
        .filter(function(k){ return isFinite(k.c) && k.c > 0 && isFinite(k.o) && k.t > 0; });
    });
  }
  function bitstampPage(from, to){
    var q = BITSTAMP + '?step=86400&limit=1000&start=' + Math.floor(from / 1000) + '&end=' + Math.floor(to / 1000);
    return jget(q).then(function(d){
      var rows = (d && d.data && d.data.ohlc) || [];
      return rows.map(function(o){ return { t: (+o.timestamp) * 1000, o: parseFloat(o.open), c: parseFloat(o.close) }; })
        .filter(function(k){ return isFinite(k.c) && k.c > 0 && isFinite(k.o); });
    });
  }
  // بيسحب المدى كله من مصدر واحد، صفحة ورا صفحة
  function fetchRange(pageFn, from, to){
    var out = [];
    function step(startAt){
      if (startAt > to || out.length > 6000) return Promise.resolve(out);
      return pageFn(startAt, to).then(function(rows){
        if (!rows.length) return out;
        var last = rows[rows.length - 1].t;
        out = out.concat(rows);
        if (last <= startAt) return out;
        return step(last + DAY);
      });
    }
    return step(from);
  }
  function mergeInto(cached, fresh){
    var map = {};
    (cached || []).forEach(function(k){ map[k.t] = k; });
    fresh.forEach(function(k){ map[k.t] = k; });
    return Object.keys(map).map(function(t){ return map[t]; })
      .sort(function(a, b){ return a.t - b.t; });
  }

  /* ---------------- بنك الموديل ---------------- */
  var bankPromise = null;
  function loadBank(){
    if (bankPromise) return bankPromise;
    bankPromise = fetch('model-bank.json', { cache: 'no-store' }).then(function(r){
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).catch(function(){ return null; });
    return bankPromise;
  }
  // بنختار أحدث موديل اتدرب قبل بداية الاختبار — اختيار، مش تدريب
  function pickModel(bank, testFrom){
    if (!bank || !bank.models) return null;
    var best = null;
    Object.keys(bank.models).forEach(function(k){
      var m = bank.models[k];
      var end = Date.parse(m.train_end + 'T00:00:00Z');
      if (!(end < testFrom)) return;
      if (!best || end > best.end) best = { key: k, end: end, model: m };
    });
    return best;
  }
  function modelPositions(bank, bars, pick){
    if (!pick) return null;
    var idx = {};
    bank.meta.dates.forEach(function(d, i){ idx[d] = i; });
    return bars.map(function(b){
      var key = new Date(b.t).toISOString().slice(0, 10);
      var i = idx[key];
      return i == null ? 0 : pick.model.positions[i];
    });
  }

  /* ---------------- الحالة ---------------- */
  var today = dayStart(Date.now());
  var thisYear = new Date(today).getUTCFullYear();
  var state = {
    train: { from: Date.UTC(thisYear - 3, 0, 1), to: Date.UTC(thisYear - 1, 11, 31) },
    test: { from: Date.UTC(thisYear, 0, 1), to: today - DAY },
    params: null,
    result: null,
    candles: null,
    savedAt: 0,
    offline: false,
    source: '',
    busy: false,
    logFor: 'rule'
  };
  if (state.test.to < state.test.from) { state.test.from = today - 365 * DAY; state.test.to = today - DAY; }

  /* ---------------- واجهة ---------------- */
  var CSS = ''
    + '#lab{margin-top:22px;padding:0 0 6px}'
    + '#lab h2{font-size:15px;margin:0 0 4px;color:#efe8d8}'
    + '#lab .lab-sub{margin:0 0 12px;font-size:11.5px;line-height:1.6;color:#a89c86}'
    + '#lab .lab-sub b{color:#e2be60}'
    + '#lab .ranges{display:flex;flex-direction:column;gap:8px}'
    + '#lab .range{display:flex;align-items:center;gap:10px;width:100%;min-height:48px;padding:10px 13px;'
    + 'background:#141210;border:1px solid rgba(226,190,96,.16);border-radius:13px;color:#efe8d8;font:inherit;font-size:13px;text-align:start}'
    + '#lab .range i{font-style:normal;font-size:11px;color:#a89c86;display:block;margin-top:2px}'
    + '#lab .range b{color:#e2be60;font-size:11.5px;letter-spacing:.04em;text-transform:uppercase}'
    + '#lab .range .r-ic{margin-inline-start:auto;color:#a89c86;font-size:15px}'
    + '#lab .lab-actions{display:flex;gap:8px;margin-top:10px}'
    + '#lab .lab-btn{flex:1;min-height:46px;border-radius:12px;border:1px solid rgba(226,190,96,.3);'
    + 'background:rgba(226,190,96,.1);color:#f0dfae;font:inherit;font-size:13px;font-weight:800;letter-spacing:.03em}'
    + '#lab .lab-btn.primary{background:linear-gradient(135deg,rgba(212,175,55,.32),rgba(226,190,96,.22));border-color:rgba(212,175,55,.55);color:#f6ecc9}'
    + '#lab .lab-btn.ghost{background:transparent;border-color:rgba(255,255,255,.14);color:#ded3bb}'
    + '#lab .lab-btn[disabled]{opacity:.5}'
    + '#lab .lab-status{margin:10px 0 0;font-size:11.5px;line-height:1.6;color:#a89c86;min-height:16px}'
    + '#lab .lab-status.err{color:#e9a79b}'
    + '#lab .lab-chart{margin-top:12px;position:relative;border-radius:14px;background:#0a0a0b;border:1px solid rgba(226,190,96,.1);overflow:hidden}'
    + '#lab #labChart{display:block;width:100%;height:300px;touch-action:pan-y}'
    + '#lab .lab-block{margin-top:14px}'
    + '#lab .lab-h3{margin:0 0 6px;font-size:12.5px;font-weight:800;letter-spacing:.02em;color:#e8dcc0}'
    + '#lab .lab-money{display:flex;gap:10px;justify-content:space-between;align-items:center;font-size:11.5px;color:#a89c86;margin:6px 2px 0}'
    + '#lab .lab-key{display:inline-flex;align-items:center;gap:6px;color:#ded3bb;font-weight:700}'
    + '#lab .mk.sq{width:9px;height:3px;background:#5fd08a;border-radius:2px}'
    + '#lab .mk.sq2{width:9px;height:3px;background:#8fd6a8;border-radius:2px}'
    + '#lab .lab-money b{color:#f6ecc9;font-weight:800;font-size:12.5px}'
    + '#lab #labChart{display:block;width:100%;height:300px;touch-action:pan-y}'
    + '#lab #labChartCompare{display:block;width:100%;height:300px;touch-action:pan-y}'
    + '#lab .cmp-toggle{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;margin-top:14px;padding:0 13px;'
    + 'background:transparent;border:1px solid rgba(226,190,96,.18);border-radius:12px;color:#ded3bb;font:inherit;font-size:12px;text-align:start}'
    + '#lab .cmp-toggle .chev{margin-inline-start:auto;font-size:15px;color:#a89c86;transition:transform .18s ease}'
    + '#lab .cmp-toggle[aria-expanded="true"] .chev{transform:rotate(180deg)}'
    + '#lab .cmp-panel{margin-top:10px}'
    + '#lab .lab-fit{margin:12px 0 0;padding:10px 12px;border-radius:12px;font-size:11.5px;line-height:1.6;'
    + 'background:rgba(224,106,90,.12);border:1px solid rgba(224,106,90,.42);color:#f0b4a6}'
    + '#lab .lab-marks{display:inline-flex;align-items:center;gap:5px;font-size:10.5px;color:#a89c86}'
    + '#lab .mk{width:0;height:0;display:inline-block}'
    + '#lab .mk.up{border-left:4px solid transparent;border-right:4px solid transparent;border-bottom:6px solid #5fd08a}'
    + '#lab .mk.dn{border-left:4px solid transparent;border-right:4px solid transparent;border-top:6px solid #e06a5a}'
    + '#lab .lab-legend{display:flex;flex-wrap:wrap;gap:10px;margin-top:8px;font-size:11px;color:#a89c86}'
    + '#lab .lab-legend span{display:inline-flex;align-items:center;gap:5px}'
    + '#lab .lab-legend i{width:10px;height:3px;border-radius:2px;display:block}'
    + '#lab .lab-res{margin-top:12px;border-top:1px solid rgba(226,190,96,.14)}'
    + '#lab .lab-row{display:grid;grid-template-columns:1fr auto;gap:4px 10px;padding:9px 2px;border-bottom:1px solid rgba(226,190,96,.08)}'
    + '#lab .lab-row b{font-size:12.5px;color:#e8dcc0;font-weight:700}'
    + '#lab .lab-row .v{font-size:13px;font-weight:800;color:#f6ecc9;text-align:end}'
    + '#lab .lab-row .m{font-size:11px;color:#8d8271}'
    + '#lab .lab-row .m b{color:#a89c86;font-weight:600}'
    + '#lab .lab-note{margin:10px 0 0;font-size:11px;line-height:1.6;color:#8d8271}'
    + '#lab .lab-log{margin-top:12px}'
    + '#lab .log-toggle{display:flex;align-items:center;gap:10px;width:100%;min-height:50px;margin-top:12px;padding:0 14px;'
    + 'background:#141210;border:1px solid rgba(226,190,96,.16);border-radius:13px;color:#efe8d8;font:inherit;text-align:start}'
    + '#lab .log-toggle span:first-child{display:flex;align-items:baseline;gap:8px;flex:1;min-width:0}'
    + '#lab .log-toggle b{font-size:13px;font-weight:800;color:#e8dcc0}'
    + '#lab .log-toggle i{font-style:normal;font-size:11px;color:#a89c86}'
    + '#lab .log-toggle .chev{font-size:16px;color:#a89c86;transition:transform .18s ease;line-height:1}'
    + '#lab .log-toggle[aria-expanded="true"] .chev{transform:rotate(180deg)}'
    + '#lab .log-toggle[aria-expanded="true"]{border-color:rgba(212,175,55,.42)}'
    + '#lab .log-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}'
    + '#lab .log-head b{font-size:12.5px;color:#e8dcc0}'
    + '#lab .log-count{margin-inline-start:auto;font-size:11px;color:#a89c86}'
    + '#lab .log-chips{display:flex;gap:6px;flex-wrap:wrap}'
    + '#lab .chip{min-height:34px;padding:0 11px;border-radius:999px;border:1px solid rgba(226,190,96,.22);'
    + 'background:transparent;color:#a89c86;font:inherit;font-size:11.5px;font-weight:700}'
    + '#lab .chip.on{background:rgba(212,175,55,.18);border-color:rgba(212,175,55,.5);color:#f6ecc9}'
    + '#lab .log-scroll{max-height:320px;overflow-y:auto;-webkit-overflow-scrolling:touch;border-radius:12px;border:1px solid rgba(226,190,96,.1)}'
    + '#lab .log-row{display:grid;grid-template-columns:1fr auto;gap:2px 10px;padding:9px 11px;border-bottom:1px solid rgba(226,190,96,.07)}'
    + '#lab .log-row:last-child{border-bottom:0}'
    + '#lab .log-row .d{font-size:11.5px;color:#ded3bb}'
    + '#lab .log-row .s{font-size:10.5px;font-weight:800;letter-spacing:.05em}'
    + '#lab .log-row .s.buy{color:#8fd6a8}'
    + '#lab .log-row .s.sell{color:#e9a79b}'
    + '#lab .log-row .amt{font-size:11.5px;color:#a89c86;text-align:end}'
    + '#lab .log-row .val{font-size:11.5px;color:#e2be60;text-align:end;font-weight:700}'
    + '#lab .sheet{position:fixed;inset:0;z-index:240;display:none}'
    + '#lab .sheet.open{display:block}'
    + '#lab .sheet .bd{position:absolute;inset:0;background:rgba(3,3,4,.66)}'
    + '#lab .sheet .card{position:absolute;inset-inline:0;bottom:0;background:linear-gradient(180deg,#1e1a15,#141210);'
    + 'border-top:1px solid rgba(212,175,55,.24);border-radius:18px 18px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom))}'
    + '#lab .sheet h3{margin:0 0 12px;font-size:14px;color:#efe8d8}'
    + '#lab .sheet label{display:block;font-size:11.5px;color:#a89c86;margin:0 0 5px}'
    + '#lab .sheet input[type=date]{width:100%;min-height:46px;padding:0 12px;border-radius:12px;'
    + 'background:#0f0e0d;border:1px solid rgba(226,190,96,.2);color:#efe8d8;font:inherit;font-size:14px;margin-bottom:12px}'
    + '#lab .sheet .sheet-note{font-size:11px;color:#e9a79b;min-height:15px;margin:0 0 10px}'
    + '#lab .sheet .sheet-actions{display:flex;gap:8px}';

  var st = document.createElement('style');
  st.appendChild(document.createTextNode(CSS));
  document.head.appendChild(st);

  host.innerHTML = ''
    + '<h2>Strategy lab</h2>'
    + '<p class="lab-sub"><b>Simulation only.</b> Historical data, no real money, no exchange keys. '
    + 'Nothing here sends an order anywhere.</p>'
    + '<div class="ranges">'
    + '<button class="range" type="button" id="rTrain"><span><b>Train</b><i id="rTrainT">-</i></span><span class="r-ic" aria-hidden="true">›</span></button>'
    + '<button class="range" type="button" id="rTest"><span><b>Test</b><i id="rTestT">-</i></span><span class="r-ic" aria-hidden="true">›</span></button>'
    + '</div>'
    + '<div class="lab-actions">'
    + '<button class="lab-btn primary" type="button" id="btnTest">RUN</button>'
    + '</div>'
    + '<p class="lab-status" id="labStatus" role="status" aria-live="polite"></p>'
    + '<p class="lab-fit" id="labFit" hidden></p>'
    + '<div class="lab-block"><div class="lab-chart"><canvas id="labChart"></canvas></div>'
    + '<div class="lab-money" id="moneyTrain"><span class="lab-key"><i class="mk sq"></i>TRAIN</span><span>$1,000 → —</span></div>'
    + '<div class="lab-money" id="moneyTest"><span class="lab-key"><i class="mk sq2"></i>TEST</span><span>$1,000 → —</span></div>'
    + '<p class="lab-note" id="labNote"></p></div>'
    + '<button class="cmp-toggle" type="button" id="cmpToggle" aria-expanded="false" aria-controls="cmpPanel">'
    + 'Compare the three versions <span class="chev" aria-hidden="true">⌄</span></button>'
    + '<div class="cmp-panel" id="cmpPanel" hidden>'
    + '<div class="lab-chart"><canvas id="labChartCompare"></canvas></div>'
    + '<div class="lab-legend" id="labLegend"></div>'
    + '<div class="lab-res" id="labRes"></div>'
    + '<button class="lab-btn ghost" type="button" id="btnModel" style="margin-top:10px;flex:1;width:100%">Model</button>'
    + '</div>'
    + '<button class="log-toggle" type="button" id="logToggle" aria-expanded="false" aria-controls="labLog">'
    + '<span><b>Trade log</b><i id="logCount">—</i></span><span class="chev" aria-hidden="true">⌄</span></button>'
    + '<div class="lab-log" id="labLog" hidden></div>'
    + '<div class="sheet" id="labSheet"><div class="bd" data-close="1"></div><div class="card">'
    + '<h3 id="sheetTitle">Pick a range</h3>'
    + '<label for="dFrom">From</label><input type="date" id="dFrom">'
    + '<label for="dTo">To</label><input type="date" id="dTo">'
    + '<p class="sheet-note" id="sheetNote"></p>'
    + '<div class="sheet-actions"><button class="lab-btn ghost" type="button" id="sheetCancel">Cancel</button>'
    + '<button class="lab-btn primary" type="button" id="sheetApply">Apply</button></div>'
    + '</div></div>';

  var el = {
    rTrain: document.getElementById('rTrain'), rTrainT: document.getElementById('rTrainT'),
    rTest: document.getElementById('rTest'), rTestT: document.getElementById('rTestT'),
    test: document.getElementById('btnTest'), model: document.getElementById('btnModel'),
    logToggle: document.getElementById('logToggle'), logCount: document.getElementById('logCount'), status: document.getElementById('labStatus'),
    fit: document.getElementById('labFit'),
    chart: document.getElementById('labChart'), cCompare: document.getElementById('labChartCompare'),
    cmpToggle: document.getElementById('cmpToggle'), cmpPanel: document.getElementById('cmpPanel'),
    moneyTrain: document.getElementById('moneyTrain'), moneyTest: document.getElementById('moneyTest'),
    legend: document.getElementById('labLegend'),
    res: document.getElementById('labRes'), log: document.getElementById('labLog'),
    note: document.getElementById('labNote'), sheet: document.getElementById('labSheet'),
    sheetTitle: document.getElementById('sheetTitle'), dFrom: document.getElementById('dFrom'),
    dTo: document.getElementById('dTo'), sheetNote: document.getElementById('sheetNote'),
    sheetApply: document.getElementById('sheetApply'), sheetCancel: document.getElementById('sheetCancel')
  };

  function snd(n){ try { if (root.iaSound) root.iaSound.play(n); } catch(e){} }
  function say(msg, isErr){ el.status.textContent = msg || ''; el.status.className = 'lab-status' + (isErr ? ' err' : ''); }

  function paintRanges(){
    el.rTrainT.textContent = fmtDay(state.train.from) + ' → ' + fmtDay(state.train.to) + ' · ' + days(state.train.from, state.train.to) + ' days';
    el.rTestT.textContent = fmtDay(state.test.from) + ' → ' + fmtDay(state.test.to) + ' · ' + days(state.test.from, state.test.to) + ' days';
  }

  /* ---------------- الشيت ---------------- */
  var editing = null;
  function isoDay(ms){ return new Date(ms).toISOString().slice(0, 10); }
  function fromIso(s){ return s ? Date.parse(s + 'T00:00:00Z') : NaN; }
  function openSheet(which){
    editing = which;
    var r = state[which];
    el.sheetTitle.textContent = which === 'train' ? 'Train range' : 'Test range';
    el.dFrom.value = isoDay(r.from);
    el.dTo.value = isoDay(r.to);
    el.dFrom.max = isoDay(today);
    el.dTo.max = isoDay(today);
    el.sheetNote.textContent = '';
    el.sheet.classList.add('open');
  }
  function closeSheet(){ el.sheet.classList.remove('open'); }
  function applySheet(){
    var from = fromIso(el.dFrom.value), to = fromIso(el.dTo.value);
    if (!isFinite(from) || !isFinite(to)) { el.sheetNote.textContent = 'Pick both dates.'; return; }
    if (to <= from) { el.sheetNote.textContent = 'The end has to be after the start.'; return; }
    if (days(from, to) < MIN_DAYS) { el.sheetNote.textContent = 'At least ' + MIN_DAYS + ' days.'; return; }
    if (to > today) { el.sheetNote.textContent = 'The end cannot be in the future.'; return; }
    if (from < FIRST_BAR) { el.sheetNote.textContent = 'Bitcoin data starts on ' + fmtDay(FIRST_BAR) + '.'; return; }
    state[editing] = { from: from, to: to };
    state.params = null;
    state.result = null;
    closeSheet();
    paintRanges();
    renderResults();
    draw();
    say('Ranges set. Run it.');
  }
  el.rTrain.addEventListener('click', function(){ openSheet('train'); });
  el.rTest.addEventListener('click', function(){ openSheet('test'); });
  el.sheetCancel.addEventListener('click', closeSheet);
  el.sheetApply.addEventListener('click', applySheet);
  el.sheet.addEventListener('click', function(e){ if (e.target && e.target.closest && e.target.closest('[data-close]')) closeSheet(); });

  /* ---------------- الداتا ---------------- */
  function needCandles(){
    var from = Math.min(state.train.from, state.test.from) - B.WARMUP * DAY;
    var to = Math.max(state.train.to, state.test.to);
    if (state.candles && state.candles.length) {
      var have = state.candles[0].t <= from && state.candles[state.candles.length - 1].t >= to - DAY;
      if (have) return Promise.resolve(state.candles);
    }
    return cacheGet().then(function(c){
      var cached = (c && c.candles) || null;
      if (cached) { state.savedAt = c.savedAt || 0; }
      return fetchRange(binancePage, from, to).catch(function(){
        return fetchRange(bitstampPage, from, to);
      }).then(function(fresh){
        if (!fresh || fresh.length < MIN_DAYS) throw new Error('thin');
        var all = mergeInto(cached, fresh);
        state.source = 'market';
        state.offline = false;
        return cachePut(all, Date.now()).then(function(){ return all; });
      }).catch(function(){
        if (cached && cached.length) {
          state.offline = true;
          state.source = 'cache';
          return cached;
        }
        throw new Error('offline');
      });
    }).then(function(all){
      state.candles = all;
      return all;
    });
  }

  /* ---------------- الرسم ---------------- */
  var COL = { price: 'rgba(180,170,150,.5)', hold: '#cfc6b2', rule: '#d4af37', model: '#6fc3a8', wallet: '#5fd08a' };
  var FONT = '10px -apple-system,BlinkMacSystemFont,Tahoma,Arial,sans-serif';

  function seriesOn(candles, from, to){ return candles.filter(function(k){ return k.t >= from && k.t <= to; }); }

  function setup(c){
    var w = c.clientWidth || 320, h = c.clientHeight || 190;
    var dpr = root.devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    var ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx: ctx, w: w, h: h };
  }

  function emptyNote(c, msg){
    if (!c) return;
    var s = setup(c);
    s.ctx.fillStyle = '#8d8271';
    s.ctx.font = '12px -apple-system,BlinkMacSystemFont,Tahoma,Arial,sans-serif';
    s.ctx.textAlign = 'center';
    s.ctx.fillText(msg, s.w / 2, s.h / 2);
  }

  function dateLabels(ctx, t0, t1, w, padL, padR, h){
    ctx.font = FONT; ctx.fillStyle = '#8d8271';
    ctx.textAlign = 'left';
    ctx.fillText(new Date(t0).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }), padL, h - 6);
    ctx.textAlign = 'right';
    ctx.fillText(new Date(t1).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }), w - padR, h - 6);
  }

  /* الشارت الواحد: السعر + محفظة TRAIN + محفظة TEST فوق بعض، بمحورين */
  function drawOverlay(){
    var c = el.chart;
    if (!c) return;
    var tr = state.train, te = state.test;
    var t0Range = Math.min(tr.from, te.from), t1Range = Math.max(tr.to, te.to);
    var span = seriesOn(state.candles || [], t0Range, t1Range);
    if (span.length < 2) { emptyNote(c, 'Run it to see the chart'); return; }
    var s = setup(c), ctx = s.ctx, w = s.w, h = s.h;
    var padL = 10, padR = 56, padT = 24, padB = 22;
    var t0 = span[0].t, t1 = span[span.length - 1].t || t0 + DAY;
    var X = function(t){ return padL + (t - t0) / (t1 - t0) * (w - padL - padR); };
    var res = state.result;

    /* تظليل النافذتين زي v78 */
    if (res) {
      var xCut = X(Math.max(te.from, t0));
      ctx.fillStyle = 'rgba(212,175,55,.07)';
      ctx.fillRect(padL, padT, Math.max(0, xCut - padL), h - padT - padB);
      ctx.fillStyle = 'rgba(95,208,138,.07)';
      ctx.fillRect(xCut, padT, Math.max(0, (w - padR) - xCut), h - padT - padB);
      ctx.strokeStyle = 'rgba(226,190,96,.35)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(xCut, padT); ctx.lineTo(xCut, h - padB); ctx.stroke();
      ctx.font = FONT;
      ctx.fillStyle = 'rgba(226,190,96,.9)'; ctx.textAlign = 'left';
      ctx.fillText('TRAIN', padL + 6, padT + 12);
      ctx.fillStyle = 'rgba(143,214,168,.95)'; ctx.textAlign = 'right';
      ctx.fillText('TEST', w - padR - 6, padT + 12);
    }

    /* محور السعر (يمين) */
    var pmin = Infinity, pmax = -Infinity;
    span.forEach(function(k){ if (k.c < pmin) pmin = k.c; if (k.c > pmax) pmax = k.c; });
    var ppad = (pmax - pmin) * 0.08 || 1; pmin -= ppad; pmax += ppad;
    var Yp = function(v){ return padT + (pmax - v) / (pmax - pmin) * (h - padT - padB); };
    ctx.beginPath();
    span.forEach(function(k, i){ var x = X(k.t), y = Yp(k.c); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.strokeStyle = COL.price; ctx.lineWidth = 1.3; ctx.stroke();

    /* محور المحفظة (شمال) + الخطين */
    var curves = [];
    if (res && res.trainCurve) curves.push({ curve: res.trainCurve, trades: res.train ? res.train.trades : null });
    if (res && res.testCurve) curves.push({ curve: res.testCurve, trades: res.test ? res.test.trades : null });
    if (curves.length) {
      var vmin = Infinity, vmax = -Infinity;
      curves.forEach(function(o){ o.curve.forEach(function(pt){ if (pt.v < vmin) vmin = pt.v; if (pt.v > vmax) vmax = pt.v; }); });
      var vpad = (vmax - vmin) * 0.12 || 1;
      vmin = Math.max(0, vmin - vpad); vmax += vpad;
      var Yv = function(v){ return padT + (vmax - v) / (vmax - vmin) * (h - padT - padB); };

      /* خط البداية $1,000 */
      if (vmin <= 1000 && vmax >= 1000) {
        ctx.save(); ctx.setLineDash([2, 4]); ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, Yv(1000)); ctx.lineTo(w - padR, Yv(1000)); ctx.stroke(); ctx.restore();
      }
      curves.forEach(function(o){
        ctx.beginPath();
        o.curve.forEach(function(pt, i){ var x = X(pt.t), y = Yv(pt.v); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        ctx.strokeStyle = COL.wallet; ctx.lineWidth = 2.1; ctx.lineJoin = 'round'; ctx.stroke();
        (o.trades || []).forEach(function(trade){
          var px = X(trade.t), py = Yv(trade.v);
          if (!isFinite(px) || !isFinite(py) || px < padL - 6 || px > w - padR + 6) return;
          var up = trade.side === 'buy', r = 4.2;
          ctx.beginPath();
          if (up) { ctx.moveTo(px, py - r); ctx.lineTo(px - r, py + r * 0.8); ctx.lineTo(px + r, py + r * 0.8); }
          else { ctx.moveTo(px, py + r); ctx.lineTo(px - r, py - r * 0.8); ctx.lineTo(px + r, py - r * 0.8); }
          ctx.closePath();
          ctx.fillStyle = up ? '#5fd08a' : '#e06a5a';
          ctx.fill();
        });
      });
      ctx.font = FONT; ctx.fillStyle = '#a89c86'; ctx.textAlign = 'left';
      ctx.fillText(fmtMoney(vmax), padL, padT - 8);
      ctx.fillText(fmtMoney(vmin), padL, h - padB - 2);
    }

    /* محور السعر أرقام (يمين) */
    ctx.font = FONT; ctx.fillStyle = 'rgba(180,170,150,.75)'; ctx.textAlign = 'right';
    ctx.fillText(fmtPrice(pmax), w - 4, padT - 8);
    ctx.fillText(fmtPrice(pmin), w - 4, h - padB - 4);
    dateLabels(ctx, t0, t1, w, padL, padR, h);
  }

  /* المقارنة (مخفية ورا التوجل): 3 محافظ على مدى الاختبار */
  function drawCompare(){
    var c = el.cCompare;
    if (!c) return;
    var span = seriesOn(state.candles || [], state.test.from, state.test.to);
    if (span.length < 2) { emptyNote(c, 'Run it to see the chart'); return; }
    var s = setup(c), ctx = s.ctx, w = s.w, h = s.h;
    var padL = 10, padR = 56, padT = 18, padB = 22;
    var t0 = span[0].t, t1 = span[span.length - 1].t || t0 + DAY;
    var X = function(t){ return padL + (t - t0) / (t1 - t0) * (w - padL - padR); };
    var lines = compareLines();
    if (lines.length) {
      var vmin = Infinity, vmax = -Infinity;
      lines.forEach(function(L){ L.curve.forEach(function(pt){ if (pt.v < vmin) vmin = pt.v; if (pt.v > vmax) vmax = pt.v; }); });
      var vpad = (vmax - vmin) * 0.1 || 1;
      vmin = Math.max(0, vmin - vpad); vmax += vpad;
      var Yv = function(v){ return padT + (vmax - v) / (vmax - vmin) * (h - padT - padB); };
      lines.forEach(function(L){
        ctx.beginPath();
        L.curve.forEach(function(pt, i){ var x = X(pt.t), y = Yv(pt.v); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        ctx.strokeStyle = L.color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
      });
      ctx.font = FONT; ctx.fillStyle = '#a89c86'; ctx.textAlign = 'left';
      ctx.fillText(fmtMoney(vmax), padL, padT - 4);
      ctx.fillText(fmtMoney(vmin), padL, h - padB + 12);
    }
    dateLabels(ctx, t0, t1, w, padL, padR, h);
    paintLegend(lines);
  }

  function compareLines(){
    var r = state.result, lines = [];
    if (!r) return lines;
    lines.push({ key: 'hold', name: 'Buy and hold', color: COL.hold, curve: r.hold.curve });
    lines.push({ key: 'rule', name: 'Three-line rule', color: COL.rule, curve: r.test.curve });
    if (r.model) lines.push({ key: 'model', name: r.model.name || 'Model', color: COL.model, curve: r.model.curve });
    return lines;
  }

  function draw(){
    drawOverlay();
    if (el.cmpToggle && el.cmpToggle.getAttribute('aria-expanded') === 'true') drawCompare();
  }

  function paintLegend(lines){
    if (!el.legend) return;
    var parts = ['<span><i style="background:' + COL.price + '"></i>BTC price</span>'];
    (lines || []).forEach(function(L){ parts.push('<span><i style="background:' + L.color + '"></i>' + L.name + '</span>'); });
    if (state.result && !state.result.model) parts.push('<span style="color:#8d8271">Model: research, not loaded</span>');
    el.legend.innerHTML = parts.join('');
  }

  /* ---------------- النتائج ---------------- */
  function moneyLine(el2, final, trades){
    if (!el2) return;
    var nBuy = 0, nSell = 0;
    (trades || []).forEach(function(t){ if (t.side === 'buy') nBuy++; else nSell++; });
    el2.innerHTML = '<span><b>' + fmtMoney(1000) + ' → ' + (final == null ? '—' : fmtMoney(final)) + '</b></span>'
      + (trades && trades.length
        ? '<span class="lab-marks"><i class="mk up"></i>' + nBuy + ' buys <i class="mk dn"></i>' + nSell + ' sells</span>'
        : '');
  }

  function row(name, r, note){
    return '<div class="lab-row"><div><b>' + name + '</b><div class="m">' + note + '</div></div>'
      + '<div><div class="v">' + fmtMoney(r.final) + '</div>'
      + '<div class="m" style="text-align:end">' + pct(r.pct) + ' · max DD ' + r.maxDD.toFixed(1) + '%</div></div></div>';
  }

  function renderResults(){
    var r = state.result;
    if (!r) {
      if (el.res) el.res.innerHTML = '';
      if (el.legend) el.legend.innerHTML = '';
      moneyLine(el.moneyTrain, null, null); moneyLine(el.moneyTest, null, null);
      if (el.note) el.note.textContent = '';
      if (el.fit) { el.fit.hidden = true; el.fit.textContent = ''; }
      el.log.hidden = true; el.logCount.textContent = '—'; el.logToggle.setAttribute('aria-expanded', 'false');
      return;
    }
    moneyLine(el.moneyTrain, r.train ? r.train.final : null, r.train ? r.train.trades : null);
    moneyLine(el.moneyTest, r.test.final, r.test.trades);
    if (el.note) el.note.textContent = 'The TEST run starts again at $1,000 — the step at the boundary is a fresh start, not a loss.';
    if (el.fit) {
      if (r.overlap) { el.fit.hidden = false; el.fit.textContent = 'This range was used in training, so the figure is a fit, not a test.'; }
      else { el.fit.hidden = true; el.fit.textContent = ''; }
    }
    if (el.res) {
      el.res.innerHTML = row('Buy and hold', r.hold, 'Holds BTC for the whole test range · fees ' + fmtMoney(r.hold.fees))
        + row('Three-line rule', r.test, 'SMA 50 / 100 / 200 · ' + r.test.trades.length + ' trades · fees ' + fmtMoney(r.test.fees))
        + (r.model ? row(r.model.name || 'Model', r.model, 'Trained to ' + fmtDay(r.cutoff) + ' · ' + r.model.trades.length + ' trades · fees ' + fmtMoney(r.model.fees)) : '');
    }
    paintLegend(compareLines());
  }

  /* ---------------- سجل الصفقات ---------------- */
  function logSeries(){
    var r = state.result;
    if (!r) return null;
    if (state.logFor === 'model' && r.model) return { name: r.model.name || 'Model', res: r.model };
    if (state.logFor === 'hold') return { name: 'Buy and hold', res: r.hold };
    return { name: 'Three-line rule', res: r.test };
  }
  function renderLog(){
    var r = state.result;
    if (!r) { el.log.hidden = true; return; }
    var cur = logSeries();
    var chips = '<button class="chip' + (state.logFor === 'hold' ? ' on' : '') + '" type="button" data-log="hold">Buy and hold</button>'
      + '<button class="chip' + (state.logFor === 'rule' ? ' on' : '') + '" type="button" data-log="rule">Three-line rule</button>';
    if (r.model) chips += '<button class="chip' + (state.logFor === 'model' ? ' on' : '') + '" type="button" data-log="model">' + (r.model.name || 'Model') + '</button>';
    var trades = cur.res.trades.slice().reverse();      // الأحدث فوق
    var rows = trades.map(function(tr){
      return '<div class="log-row">'
        + '<div><span class="s ' + tr.side + '">' + (tr.side === 'buy' ? 'BUY' : 'SELL') + '</span> '
        + '<span class="d">' + fmtDay(tr.t) + '</span></div>'
        + '<div class="val">' + fmtMoney(tr.v) + '</div>'
        + '<div class="amt">' + fmtPrice(tr.price) + '</div>'
        + '<div class="amt">' + tr.btc.toFixed(6) + ' BTC · ' + fmtMoney(tr.usd) + '</div>'
        + '</div>';
    }).join('');
    if (!rows) rows = '<div class="log-row"><div class="d">No trades in this range.</div><div></div><div></div><div></div></div>';
    el.log.hidden = false;
    el.log.innerHTML = '<div class="log-head"><b>' + cur.name + '</b>'
      + '<span class="log-count">' + cur.res.trades.length + ' trades</span></div>'
      + '<div class="log-chips">' + chips + '</div>'
      + '<div class="log-scroll" style="margin-top:8px">' + rows + '</div>';
  }
  el.log.addEventListener('click', function(e){
    var b = e.target && e.target.closest ? e.target.closest('[data-log]') : null;
    if (!b) return;
    state.logFor = b.getAttribute('data-log');
    renderLog();
    snd('nav');
  });

  /* ---------------- الأفعال ---------------- */
  function setBusy(on){
    state.busy = on;
    el.test.disabled = on; if (el.model) el.model.disabled = on;
  }

  function pickModelNow(){
    var pick = pickModel(state.bank, state.test.from);
    state.modelPick = pick;
    if (!pick) {
      say('No model in the bank was trained before this test window starts. The model line will not be drawn.', true);
      return null;
    }
    say('Model selected: trained up to ' + fmtDay(pick.end) + ' (a fixed model, not trained here).');
    return pick;
  }

  function showModel(){
    var pick = state.modelPick || pickModel(state.bank, state.test.from);
    if (!pick) { say('Model bank has nothing trained before this test window.', true); return; }
    say('Model · trained to ' + fmtDay(pick.end) + ' · ' + pick.model.rows + ' training rows · selected, not trained here.');
    snd('nav');
  }

  function doTest(){
    if (state.busy) return;
    setBusy(true);
    say('Loading data…');
    needCandles().then(function(all){
      if (!B.warmedUp(all, state.test.from)) throw new Error('warmup');
      var testRes = B.runRule(all, state.test.from, state.test.to);
      var trainRes = B.warmedUp(all, state.train.from) ? B.runRule(all, state.train.from, state.train.to) : null;
      var hold = B.runHold(all, state.test.from, state.test.to);
      var pick = pickModel(state.bank, state.test.from);
      var model = null;
      if (pick) {
        var pos = modelPositions(state.bank, all, pick);
        var mr = B.runModel(all, pos, state.test.from, state.test.to);
        model = { name: 'Model (to ' + new Date(pick.end).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) + ')', curve: mr.curve, trades: mr.trades, final: mr.final, pct: mr.pct, maxDD: mr.maxDD, fees: mr.fees };
      }
      state.modelPick = pick;
      var overlap = !(state.test.to < state.train.from || state.test.from > state.train.to);
      state.result = {
        hold: hold, test: testRes, train: trainRes,
        testCurve: testRes.curve, trainCurve: trainRes ? trainRes.curve : null,
        model: model, cutoff: pick ? pick.end : null, overlap: overlap
      };
      setBusy(false);
      renderResults();
      draw();
      if (el.cmpToggle.getAttribute('aria-expanded') === 'true') drawCompare();
      el.logCount.textContent = testRes.trades.length + ' trades';
      if (el.logToggle.getAttribute('aria-expanded') === 'true') renderLog(); else el.log.hidden = true;
      var tag = state.offline ? 'Offline · data saved ' + fmtDay(state.savedAt) : 'Market data';
      say(tag + ' · TRAIN ' + fmtDay(state.train.from) + ' → ' + fmtDay(state.train.to)
        + ' · TEST ' + fmtDay(state.test.from) + ' → ' + fmtDay(state.test.to));
      el.note.textContent = trainRes
        ? 'The TEST run starts again at $1,000 — the step at the boundary is a fresh start, not a loss.'
        : 'The TRAIN range starts too early for the moving averages to have 200 days behind them, so only the TEST wallet is shown.';
      snd('confirm');
    }).catch(function(err){
      setBusy(false);
      renderResults(); draw();
      var msg = err && err.message === 'offline'
        ? 'No connection and nothing saved for this range yet. Connect once to load it.'
        : err && err.message === 'warmup'
          ? 'The TEST range starts too early: it needs 200 days of history before it.'
          : 'Not enough data for this range. Try a longer one.';
      say(msg, true);
      snd('error');
    });
  }

  function setCompare(open){
    el.cmpToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    el.cmpPanel.hidden = !open;
    if (open) { renderResults(); drawCompare(); }
  }
  el.cmpToggle.addEventListener('click', function(){
    setCompare(el.cmpToggle.getAttribute('aria-expanded') !== 'true');
    snd('nav');
  });

  el.test.addEventListener('click', doTest);
  el.model.addEventListener('click', showModel);
  function setLogOpen(open){
    el.logToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { renderLog(); } else { el.log.hidden = true; }
  }
  el.logToggle.addEventListener('click', function(){
    if (!state.result) { say('Run TEST first — there is nothing to list yet.'); setLogOpen(false); return; }
    var open = el.logToggle.getAttribute('aria-expanded') !== 'true';
    setLogOpen(open);
    snd('nav');
  });

  /* ---------------- البداية ---------------- */
  paintRanges();
  loadBank().then(function(bank){
    state.bank = bank;
    state.modelPick = pickModel(bank, state.test.from);
    if (!bank) el.note.textContent = 'Model bank is not available offline yet — the model line stays missing until the page loads it once.';
  });
  say('Pick the two ranges, then run it.');
  draw();
  root.iaLab = { state: state, draw: draw, test: doTest, model: showModel, log: renderLog, openLog: setLogOpen, compare: setCompare };
})(typeof window !== 'undefined' ? window : globalThis);
