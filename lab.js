/* IA — مختبر الاستراتيجية في صفحة البيتكوين.
   مدى تدريب ومدى اختبار، شموع يومية من السوق (بتتخزن على الجهاز)، و3 خطوط من $1,000 على مدى الاختبار.
   مفيش فلوس حقيقية ومفيش مفاتيح: حساب على داتا تاريخية بس، كله على الجهاز. */
(function(root){
  if (root.iaLab) return;
  var host = document.getElementById('lab');
  if (!host || !root.iaBacktest) return;

  var DAY = 86400000;
  var DB = 'daftar-btc', STORE = 'klines', CKEY = 'BTCUSDT:1d';
  var FIRST_BAR = Date.UTC(2017, 7, 17);        // أول شمعة BTCUSDT على Binance (نقطة الوصل)
  var OLDEST = Date.UTC(2011, 7, 18);           // أول شمعة BTC/USD يومية على Bitstamp
  var MIN_DAYS = 30;
  var BINANCE = 'https://data-api.binance.vision/api/v3/klines';
  var BITSTAMP = 'https://www.bitstamp.net/api/v2/ohlc/btcusd/';   // BTC/USD مش USDT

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
    /* Bitstamp بيرجّع آخر 1000 شمعة في النافذة، فبنقسّم لـ900 يوم عشان ما نضيّعش أيام */
    if (to - from > 900 * DAY) to = from + 900 * DAY;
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
    + '#lab .algo-row{display:block;padding:9px 11px;border-bottom:1px solid rgba(226,190,96,.07)}'
    + '#lab .algo-row code{display:block;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;'
    + 'line-height:1.55;color:#e8dcc0;white-space:pre-wrap;word-break:break-word}'
    + '#lab .algo-row .al{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;margin-top:4px}'
    + '#lab .algo-row .al span{font-size:10.5px;color:#a89c86}'
    + '#lab .tag{font-size:9.5px;font-weight:800;letter-spacing:.04em;padding:2px 6px;border-radius:999px;'
    + 'border:1px solid rgba(226,190,96,.28);color:#d9c68a}'
    + '#lab .tag.run{border-color:rgba(95,208,138,.45);color:#8fd6a8}'
    + '#lab .algo-run{background:rgba(95,208,138,.05);border-top:1px solid rgba(95,208,138,.2);border-bottom:1px solid rgba(95,208,138,.2)}'
    + '#lab .algo-run .kv{display:grid;grid-template-columns:1fr auto;gap:3px 10px;padding:7px 11px;border-bottom:1px solid rgba(226,190,96,.06)}'
    + '#lab .algo-run .kv b{font-size:11px;color:#e8dcc0;font-weight:700}'
    + '#lab .algo-run .kv .v{font-size:11.5px;color:#f6ecc9;font-weight:800;text-align:end}'
    + '#lab .algo-run .kv .m{font-size:10px;color:#8d8271;grid-column:1/3}'
    + '#lab .algo-note{margin:10px 11px;font-size:11px;line-height:1.6;color:#e2be60}'
    + '#lab .lab-key{display:inline-flex;align-items:center;gap:6px;color:#ded3bb;font-weight:700}'
    + '#lab .mk.sq{width:9px;height:3px;background:#5fd08a;border-radius:2px}'
    + '#lab .mk.sq2{width:9px;height:3px;background:#8fd6a8;border-radius:2px}'
    + '#lab .lab-money b{color:#f6ecc9;font-weight:800;font-size:12.5px}'
    + '#lab #labChart{display:block;width:100%;height:300px;touch-action:pan-y}'
    + '#lab .lab-key{display:flex;flex-wrap:wrap;gap:12px;margin:8px 2px 0;font-size:10.5px;color:#a89c86}'
    + '#lab .lab-key span{display:inline-flex;align-items:center;gap:5px}'
    + '#lab .lab-key i{width:11px;height:3px;border-radius:2px;display:block}'
    + '#lab .lab-src{margin:7px 2px 0;font-size:10.5px;line-height:1.5;color:#8d8271}'
    + '#lab .lab-fit{margin:12px 0 0;padding:10px 12px;border-radius:12px;font-size:11.5px;line-height:1.6;'
    + 'background:rgba(224,106,90,.12);border:1px solid rgba(224,106,90,.42);color:#f0b4a6}'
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
    + '<div class="lab-key" id="labKey"><span><i style="background:#b9ae96"></i>Bitcoin price</span>'
    + '<span><i style="background:#5aa9e6"></i>TRAIN wallet</span>'
    + '<span><i style="background:#5fd08a"></i>TEST wallet</span></div>'
    + '<p class="lab-src" id="labSrc"></p>'
    + '<div class="lab-money" id="moneyTrain"><span class="lab-key"><i class="mk sq"></i>TRAIN</span><span>$1,000 → —</span></div>'
    + '<div class="lab-money" id="moneyTest"><span class="lab-key"><i class="mk sq2"></i>TEST</span><span>$1,000 → —</span></div>'
    + '<p class="lab-note" id="labNote"></p></div>'
    + '<button class="log-toggle" type="button" id="logToggle" aria-expanded="false" aria-controls="labLog">'
    + '<span><b>Trade log</b><i id="logCount">—</i></span><span class="chev" aria-hidden="true">⌄</span></button>'
    + '<div class="lab-log" id="labLog" hidden></div>'
    + '<button class="log-toggle" type="button" id="algoToggle" aria-expanded="false" aria-controls="algoPanel">'
    + '<span><b>Algorithm</b><i>what this run does, line by line</i></span><span class="chev" aria-hidden="true">⌄</span></button>'
    + '<div class="lab-log" id="algoPanel" hidden></div>'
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
    test: document.getElementById('btnTest'),
    logToggle: document.getElementById('logToggle'), logCount: document.getElementById('logCount'), status: document.getElementById('labStatus'),
    algoToggle: document.getElementById('algoToggle'), algo: document.getElementById('algoPanel'),
    fit: document.getElementById('labFit'),
    chart: document.getElementById('labChart'), src: document.getElementById('labSrc'),
    moneyTrain: document.getElementById('moneyTrain'), moneyTest: document.getElementById('moneyTest'),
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
    if (from < OLDEST) { el.sheetNote.textContent = 'Bitcoin data starts on ' + fmtDay(OLDEST) + '.'; return; }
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
  /* بنجيب التاريخ القديم من Bitstamp (BTC/USD) وبنوصل عليه Binance (BTC/USDT)
     من يوم ما بدأ. الوصل على 17 أغسطس 2017، والاستراتيجية نفسها ما بتتغيرش. */
  function loadSpliced(from, to){
    var seam = FIRST_BAR;
    var needOld = from < seam;
    var oldTo = Math.min(to, seam - DAY);
    var newFrom = Math.max(from, seam);
    var oldPart = needOld && oldTo >= OLDEST
      ? fetchRange(bitstampPage, Math.max(from, OLDEST), oldTo).catch(function(){ return []; })
      : Promise.resolve([]);
    var newPart = newFrom <= to
      ? fetchRange(binancePage, newFrom, to).catch(function(){ return []; })
      : Promise.resolve([]);
    return Promise.all([oldPart, newPart]).then(function(res){
      var oldRows = res[0] || [], newRows = res[1] || [];
      state.span = {
        old: oldRows.length ? oldRows[0].t : null,
        oldEnd: oldRows.length ? oldRows[oldRows.length - 1].t : null,
        bin: newRows.length ? newRows[0].t : null,
        binEnd: newRows.length ? newRows[newRows.length - 1].t : null,
        oldFailed: needOld && !oldRows.length
      };
      /* لو Binance فشل خالص، بنكمّل على Bitstamp عشان الشارت ما يبقاش فاضي */
      if (!newRows.length && needOld) {
        return fetchRange(bitstampPage, newFrom, to).then(function(more){
          state.span.bin = null;
          return oldRows.concat(more);
        }).catch(function(){ return oldRows; });
      }
      return oldRows.concat(newRows);
    });
  }

  function needCandles(){
    var from = Math.min(state.train.from, state.test.from) - B.WARMUP * DAY;
    var to = Math.max(state.train.to, state.test.to);
    if (from < OLDEST) from = OLDEST;
    if (state.candles && state.candles.length) {
      var have = state.candles[0].t <= from && state.candles[state.candles.length - 1].t >= to - DAY;
      if (have) return Promise.resolve(state.candles);
    }
    return cacheGet().then(function(c){
      var cached = (c && c.candles) || null;
      if (cached) { state.savedAt = c.savedAt || 0; }
      var covered = cached && cached.length && cached[0].t <= from && cached[cached.length - 1].t >= to - DAY;
      if (covered) { state.source = 'cache'; return cached; }
      return loadSpliced(from, to).then(function(fresh){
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

  /* لافتة المصدر: بتقول مين غطّى الجزء اللي مرسوم، بصراحة */
  function sourceLabel(){
    var sp = state.span || {};
    var from = Math.min(state.train.from, state.test.from);
    if (state.offline) return 'Saved data from ' + fmtDay(state.savedAt);
    if (from >= FIRST_BAR) {
      if (sp.old) return 'Binance BTC/USDT · warm-up prices from Bitstamp BTC/USD';
      return sp.oldFailed ? 'Binance BTC/USDT only — older history did not load' : 'Binance BTC/USDT';
    }
    if (!sp.bin) return 'Bitstamp BTC/USD';
    return 'Bitstamp BTC/USD before ' + fmtDay(FIRST_BAR) + ' · Binance BTC/USDT from ' + fmtDay(FIRST_BAR);
  }

  /* ---------------- الرسم ---------------- */
  var COL = { price: 'rgba(180,170,150,.5)', wallet: '#5fd08a', train: '#5aa9e6' };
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
    var padL = 54, padR = 58, padT = 52, padB = 22;   /* padL واسع عشان أرقام المحفظة ما تتقصّش */
    var t0 = span[0].t, t1 = span[span.length - 1].t || t0 + DAY;
    var X = function(t){ return padL + (t - t0) / (t1 - t0) * (w - padL - padR); };
    var res = state.result;

    /* خطوط رأسية على بداية ونهاية كل مدى، ومكتوب عليها التاريخ */
    if (res) {
      var marks = [
        { x: X(tr.from), label: 'TRAIN START', t: tr.from, color: COL.train },
        { x: X(tr.to), label: 'TRAIN END', t: tr.to, color: COL.train },
        { x: X(te.from), label: 'TEST START', t: te.from, color: COL.wallet },
        { x: X(te.to), label: 'TEST END', t: te.to, color: COL.wallet }
      ].filter(function(m){ return isFinite(m.x) && m.x >= padL - 1 && m.x <= w - padR + 1; });

      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.lineWidth = 1;
      marks.forEach(function(m){
        ctx.strokeStyle = 'rgba(255,255,255,.20)';
        ctx.beginPath(); ctx.moveTo(m.x, padT - 4); ctx.lineTo(m.x, h - padB); ctx.stroke();
      });
      ctx.restore();

      /* اللافتات: كل واحدة ليها مدى أفقي، ولو مداها بيتقاطع مع اللي فوقها تنزل سطر */
      ctx.font = '9px -apple-system,BlinkMacSystemFont,Tahoma,Arial,sans-serif';
      var placed = [];
      marks.forEach(function(m){
        var txt = m.label + ' ' + fmtDay(m.t);
        var wdt = ctx.measureText(txt).width;
        var align = 'left', tx = m.x + 3;
        if (tx + wdt > w - padR) { align = 'right'; tx = m.x - 3; }
        var x0 = align === 'left' ? tx : tx - wdt;
        var x1 = align === 'left' ? tx + wdt : tx;
        var row = 0;
        for (var r = 0; r < 3; r++) {
          var clash = false;
          for (var q = 0; q < placed.length; q++) {
            if (placed[q].row === r && !(x1 < placed[q].x0 - 6 || x0 > placed[q].x1 + 6)) clash = true;
          }
          row = r;
          if (!clash) break;
        }
        placed.push({ row: row, x0: x0, x1: x1 });
        ctx.fillStyle = m.color;
        ctx.textAlign = align;
        ctx.fillText(txt, Math.min(Math.max(tx, padL + 1), w - padR - 1), padT - 20 - row * 11);
      });
    }

    /* محور السعر (يمين) */
    var pmin = Infinity, pmax = -Infinity;
    span.forEach(function(k){ if (k.c < pmin) pmin = k.c; if (k.c > pmax) pmax = k.c; });
    var ppad = (pmax - pmin) * 0.08 || 1;
    /* السعر ما ينفعش يبقى سالب: لو الحشو نزّل الحد تحت الصفر بنوقف عند 55% من أقل سعر */
    pmin = Math.max(pmin - ppad, pmin * 0.55);
    pmax += ppad;
    var Yp = function(v){ return padT + (pmax - v) / (pmax - pmin) * (h - padT - padB); };
    ctx.beginPath();
    span.forEach(function(k, i){ var x = X(k.t), y = Yp(k.c); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.strokeStyle = COL.price; ctx.lineWidth = 1.3; ctx.stroke();

    /* محور المحفظة (شمال) + الخطين */
    var curves = [];
    if (res && res.trainCurve) curves.push({ curve: res.trainCurve, color: COL.train });
    if (res && res.testCurve) curves.push({ curve: res.testCurve, color: COL.wallet });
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
        ctx.strokeStyle = o.color; ctx.lineWidth = 2.1; ctx.lineJoin = 'round'; ctx.stroke();
      });
      ctx.font = FONT; ctx.fillStyle = '#a89c86'; ctx.textAlign = 'right';
      ctx.fillText(fmtMoney(vmax), padL - 6, padT - 8);
      ctx.fillText(fmtMoney(vmin), padL - 6, h - padB - 2);
    }

    /* محور السعر أرقام (يمين) */
    ctx.font = FONT; ctx.fillStyle = 'rgba(180,170,150,.75)'; ctx.textAlign = 'right';
    ctx.fillText(fmtPrice(pmax), w - 6, padT - 8);
    ctx.fillText(fmtPrice(pmin), w - 6, h - padB - 4);
    dateLabels(ctx, t0, t1, w, padL, padR, h);
  }

  function draw(){
    drawOverlay();
  }

  /* ---------------- النتائج ---------------- */
  function renderResults(){
    var r = state.result;
    if (!r) {
      if (el.moneyTrain) el.moneyTrain.hidden = true;
      if (el.moneyTest) el.moneyTest.hidden = true;
      if (el.fit) { el.fit.hidden = true; el.fit.textContent = ''; }
      if (el.note) el.note.textContent = '';
      if (el.src) el.src.textContent = (state.candles && state.candles.length) ? sourceLabel() : '';
      el.log.hidden = true; el.logCount.textContent = '—'; el.logToggle.setAttribute('aria-expanded', 'false');
      return;
    }
    if (el.moneyTrain) el.moneyTrain.hidden = false;
    if (el.moneyTest) el.moneyTest.hidden = false;
    moneyLine(el.moneyTrain, r.train ? r.train.final : null);
    moneyLine(el.moneyTest, r.test.final);
    if (el.fit) {
      if (r.overlap) { el.fit.hidden = false; el.fit.textContent = 'This range was used in training, so the figure is a fit, not a test.'; }
      else { el.fit.hidden = true; el.fit.textContent = ''; }
    }
    if (el.src) el.src.textContent = sourceLabel();
    if (el.note) el.note.textContent = r.train
      ? 'The TEST run starts again at $1,000 — the step at the boundary is a fresh start, not a loss.'
      : 'The TRAIN range starts too early for the moving averages to have 200 days behind them, so only the TEST wallet is shown.';
  }

  function moneyLine(el2, final){
    if (!el2) return;
    el2.innerHTML = '<span>' + (el2.id === 'moneyTrain' ? 'TRAIN' : 'TEST') + '</span>'
      + '<span><b>' + fmtMoney(1000) + ' → ' + (final == null ? '—' : fmtMoney(final)) + '</b></span>';
  }

  /* ---------------- خوارزمية (v85) ---------------- */
  /* السطور 1..9 نص ثابت حرفي — مش محسوب، عشان البانل ما يعرضش حاجة غير اللي المحرك بيعمله */
  var ALGO_FIXED = [
    ['SMA_n(t) = mean( close over last n days )', 'the three averages', 'FIXED n = 50, 100, 200'],
    ['vote(t) = [close(t) > SMA_50(t)] + [close(t) > SMA_100(t)] + [close(t) > SMA_200(t)]', 'three votes, 0 to 3', 'FIXED'],
    ['exposure(t) = vote(t) / 3', 'how much to hold', 'FIXED'],
    ['exposure_final(t) = exposure(t) x gate(t),  gate(t) = 1 if ROC_30(t) > 0 else 0', 'momentum gate, off by default', 'FIXED, gate disabled'],
    ['position(t+1) = exposure_final(t)', 'decided at close, executed at next open', 'FIXED'],
    ['up = open(t+1) x 0.00001', 'price of one lot (0.00001 BTC)', 'FIXED'],
    ['units(t+1) = floor( (cash + units(t) x up) x position(t+1) / up )', 'lots to hold, integer', 'FIXED'],
    ['cost(t+1) = |units(t+1) - units(t)| x up x 0.0015', 'fee 0.10% + slippage 0.05%', 'FIXED'],
    ['value(t) = cash(t) + units(t) x open(t)', 'account value, marked at the open', 'FIXED']
  ];

  /* أرقام الرن نفسه — بتتقرأ من النتيجة، مش مكتوبة */
  function algoRun(){
    var r = state.result;
    if (!r || !r.train) return null;
    var from = state.train.from, to = state.train.to;
    var bars = (state.candles || []).filter(function(b){ return b.t >= from && b.t <= to; });
    var tr = r.train;
    var openAt = null, heldDays = 0;
    (tr.trades || []).forEach(function(t){
      if (t.side === 'buy') { if (openAt == null) openAt = t.t; }
      else if (openAt != null) { heldDays += Math.round((t.t - openAt) / DAY); openAt = null; }
    });
    if (openAt != null) heldDays += Math.round((to - openAt) / DAY);
    var spanDays = Math.max(1, Math.round((to - from) / DAY) + 1);
    return {
      variant: 'Vote (SMA 50/100/200)',
      range: fmtDay(from) + ' to ' + fmtDay(to),
      bars: bars.length,
      inMarket: Math.min(100, Math.max(0, Math.round(heldDays / spanDays * 100))) + '%',
      trades: (tr.trades || []).length,
      ret: pct(tr.pct),
      dd: '-' + Math.abs(tr.maxDD).toFixed(1) + '%'
    };
  }

  function renderAlgo(){
    if (!el.algo) return;
    var rows = ALGO_FIXED.map(function(r){
      return '<div class="algo-row"><code>' + r[0].replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</code>'
        + '<div class="al"><span class="tag">' + r[2] + '</span><span>' + r[1] + '</span></div></div>';
    }).join('');

    var run = algoRun();
    var runBlock = '<div class="algo-run">';
    if (run) {
      runBlock += '<div class="kv"><b>variant</b><div class="v">' + run.variant + '</div><div class="m">which variant is running</div></div>'
        + '<div class="kv"><b>train range</b><div class="v">' + run.range + '</div><div class="m">the window he chose</div></div>'
        + '<div class="kv"><b>bars in train range</b><div class="v">' + run.bars + '</div><div class="m">how much data it saw</div></div>'
        + '<div class="kv"><b>days in market</b><div class="v">' + run.inMarket + '</div><div class="m">share of days with exposure</div></div>'
        + '<div class="kv"><b>trades</b><div class="v">' + run.trades + '</div><div class="m">entries in the train range</div></div>'
        + '<div class="kv"><b>train return</b><div class="v">' + run.ret + '</div><div class="m">what it did on that range</div></div>'
        + '<div class="kv"><b>train max drawdown</b><div class="v">' + run.dd + '</div><div class="m">worst peak-to-trough</div></div>';
    } else {
      runBlock += '<div class="kv"><b>this run</b><div class="v">—</div><div class="m">run it to see the numbers for the range you picked</div></div>';
    }
    runBlock += '</div>';

    el.algo.innerHTML = rows + runBlock
      + '<p class="algo-note">This rule has no fitted parameters. Changing the train range does not change the algorithm; it changes the numbers reported for it.</p>';
  }

  function setAlgoOpen(open){
    if (!el.algoToggle) return;
    el.algoToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { renderAlgo(); el.algo.hidden = false; } else { el.algo.hidden = true; }
  }

  /* ---------------- سجل الصفقات ---------------- */
  function logSection(name, res){
    var trades = (res && res.trades ? res.trades : []).slice().reverse();   // الأحدث فوق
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
    return '<div class="log-head"><b>' + name + '</b>'
      + '<span class="log-count">' + (res && res.trades ? res.trades.length : 0) + ' trades</span></div>'
      + '<div class="log-scroll" style="margin-bottom:12px">' + rows + '</div>';
  }

  function renderLog(){
    var r = state.result;
    if (!r) { el.log.hidden = true; return; }
    el.log.hidden = false;
    el.log.innerHTML = logSection('TRAIN', r.train) + logSection('TEST', r.test);
  }

  /* ---------------- الأفعال ---------------- */
  function setBusy(on){
    state.busy = on;
    el.test.disabled = on;
  }

  /* أول يوم ينفع نبدأ منه: بعد 200 شمعة بالظبط من أول شمعة عندنا */
  function earliestStart(all){
    var bars = all || state.candles || [];
    if (bars.length <= B.WARMUP) return null;
    return bars[B.WARMUP].t;
  }

  function warmErr(which, all){
    var e = new Error('warmup');
    e.which = which;
    e.earliest = earliestStart(all);
    return e;
  }

  /* زرار الإصلاح: بيحط بداية المدى على أول يوم ينفع ويكمّل */
  function applyEarliest(which, earliest){
    var r = state[which];
    r.from = earliest;
    if (!(r.to > r.from + MIN_DAYS * DAY)) r.to = Math.min(r.from + MIN_DAYS * DAY, today);
    if (r.to <= r.from) r.to = Math.min(r.from + MIN_DAYS * DAY, today);
    state.params = null; state.result = null;
    paintRanges();
    renderResults();
    draw();
    say('Range set. Running…');
    doTest();
  }

  function doTest(){
    if (state.busy) return;
    setBusy(true);
    say('Loading data…');
    needCandles().then(function(all){
      if (!B.warmedUp(all, state.test.from)) throw warmErr('test', all);
      if (!B.warmedUp(all, state.train.from)) throw warmErr('train', all);
      var testRes = B.runRule(all, state.test.from, state.test.to);
      var trainRes = B.runRule(all, state.train.from, state.train.to);
      var overlap = !(state.test.to < state.train.from || state.test.from > state.train.to);
      state.result = {
        test: testRes, train: trainRes,
        testCurve: testRes.curve, trainCurve: trainRes ? trainRes.curve : null,
        overlap: overlap
      };
      setBusy(false);
      renderResults();
      draw();
      el.logCount.textContent = (testRes.trades.length + (trainRes ? trainRes.trades.length : 0)) + ' trades';
      if (el.logToggle.getAttribute('aria-expanded') === 'true') renderLog(); else el.log.hidden = true;
      if (el.algoToggle && el.algoToggle.getAttribute('aria-expanded') === 'true') renderAlgo();
      say(sourceLabel() + ' · TRAIN ' + fmtDay(state.train.from) + ' → ' + fmtDay(state.train.to)
        + ' · TEST ' + fmtDay(state.test.from) + ' → ' + fmtDay(state.test.to));
      snd('confirm');
    }).catch(function(err){
      setBusy(false);
      state.result = null;          /* الرن فشل: مفيش صف فلوس ولا سجل من رن قديم */
      renderResults(); draw();
      if (err && err.message === 'warmup' && err.earliest) {
        var which = (err.which || 'test').toUpperCase();
        var when = fmtDay(err.earliest);
        el.status.className = 'lab-status err';
        el.status.innerHTML = 'The ' + which + ' range starts too early: the moving averages need 200 days of prices before it starts. '
          + 'The earliest ' + which + ' start with the data we have is <b>' + when + '</b>.'
          + '<button type="button" class="lab-btn ghost" id="fixRange" style="display:block;width:100%;margin-top:9px;min-height:40px">'
          + 'Set ' + which + ' start to ' + when + ' and run</button>';
        var fb = document.getElementById('fixRange');
        if (fb) fb.addEventListener('click', function(){ applyEarliest((err.which || 'test'), err.earliest); });
        snd('error');
        return;
      }
      var msg = err && err.message === 'offline'
        ? 'No connection and nothing saved for this range yet. Connect once to load it.'
        : 'Not enough data for this range. Try a longer one.';
      say(msg, true);
      snd('error');
    });
  }

  el.test.addEventListener('click', doTest);
  function setLogOpen(open){
    el.logToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { renderLog(); } else { el.log.hidden = true; }
  }
  if (el.algoToggle) el.algoToggle.addEventListener('click', function(){
    var open = el.algoToggle.getAttribute('aria-expanded') !== 'true';
    setAlgoOpen(open);
    snd('nav');
  });

  el.logToggle.addEventListener('click', function(){
    if (!state.result) { say('Run TEST first — there is nothing to list yet.'); setLogOpen(false); return; }
    var open = el.logToggle.getAttribute('aria-expanded') !== 'true';
    setLogOpen(open);
    snd('nav');
  });

  /* ---------------- البداية ---------------- */
  paintRanges();
  say('Pick the two ranges, then run it.');
  draw();
  root.iaLab = { state: state, draw: draw, test: doTest, log: renderLog, openLog: setLogOpen, algo: renderAlgo, openAlgo: setAlgoOpen };
})(typeof window !== 'undefined' ? window : globalThis);
