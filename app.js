/* IA — التحديث: بنسأل السيرفر الأول، وبعد ما نتأكد إن فيه نسخة جديدة بس
   بنمسح الكاش ونعيد التحميل. لو الفحص فشل، مفيش حاجة بتتمسح.
   السحب لأسفل من أول الصفحة = تحديث، وفيه طريق تاني من غير إيماءة:
   زرار «حدّث التطبيق» في درج الإشعارات وفي لوحة «تروح فين؟» (shell.js بينده iaRefreshNow). */
(function(){
  var BUILD = 'daftar-v108';          // لازم يطابق CACHE في sw.js و version.json
  var VERSION_URL = 'version.json';
  var CHECK_MS = 6000;               // مهلة فحص النسخة
  var PULL_MS = 8000;                // سقف «بحدّث…» — بعده فشل
  var OK_MS = 1800;                  // «اتحدّث» قبل إعادة التحميل (1.5–2 ثانية)
  var FAIL_MS = 5000;                // «معرفناش نحدّث» على الشاشة
  var JUST_KEY = 'ia.just.refreshed';

  var R = window.iaRefreshCore || {
    THRESH: 72,
    pull: function(){ return 'none'; },
    isNewer: function(a, b){ return !!b && String(a) !== String(b); },
    cause: function(){ return 'Unknown reason'; },
    reduce: function(s){ return s; }
  };
  var THRESH = R.THRESH;

  var refreshing = false;   // فيه فحص شغال
  var state = 'idle';

  function reloadFresh(){
    location.replace(location.pathname + '?v=' + Date.now());
  }

  /* ---------- المؤشر + منطقة الإعلان ---------- */
  var pill = null;
  var styleEl = null;
  function ensureStyle(){
    if (styleEl || document.getElementById('iaRefreshStyle')) return;
    styleEl = document.createElement('style');
    styleEl.id = 'iaRefreshStyle';
    styleEl.appendChild(document.createTextNode(
      '@keyframes iaSpin{to{transform:rotate(360deg)}}'
      + '#iaPull .ia-spin{display:inline-block;width:11px;height:11px;border-radius:50%;'
      + 'border:2px solid rgba(226,190,96,.35);border-top-color:#e2be60;'
      + 'animation:iaSpin .8s linear infinite;vertical-align:-1px;margin-inline-end:6px}'
      + '#iaPull .ia-ic{font-style:normal;font-weight:800;margin-inline-end:6px}'
      + '#iaPull .ia-why{display:block;font-weight:600;font-size:11px;color:#cbbd9c;margin-top:2px}'
    ));
    document.head.appendChild(styleEl);
  }
  function pillEl(){
    if (pill) return pill;
    ensureStyle();
    pill = document.createElement('div');
    pill.id = 'iaPull';
    pill.setAttribute('aria-hidden', 'true');   // الإعلان من #iaLive مش من هنا
    pill.style.cssText =
      'position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 8px);z-index:240;pointer-events:none;'
      + 'transform:translate(-50%,-70px);opacity:0;transition:transform .18s ease,opacity .18s ease;'
      + 'background:rgba(20,18,16,.97);border:1px solid rgba(212,175,55,.42);color:#efe8d8;'
      + 'border-radius:14px;padding:7px 16px;white-space:nowrap;text-align:center;'
      + 'font:700 12.5px/1.35 -apple-system,BlinkMacSystemFont,"SF Arabic","Geeza Pro",Tahoma,Arial,sans-serif;'
      + 'box-shadow:0 10px 24px rgba(0,0,0,.42);max-width:min(88vw,340px);white-space:normal';
    document.body.appendChild(pill);
    return pill;
  }
  function liveEl(){
    var el = document.getElementById('iaLive');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'iaLive';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('aria-atomic', 'true');
    el.style.cssText = 'position:fixed;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;'
      + 'clip:rect(0 0 0 0);white-space:nowrap;border:0';
    document.body.appendChild(el);
    return el;
  }
  var liveText = '';
  function announce(text){
    if (!text || text === liveText) return;
    liveText = text;
    liveEl().textContent = text;
  }
  function paint(html, offset, opacity){
    var p = pillEl();
    p.innerHTML = html;
    p.style.opacity = String(opacity === undefined ? 1 : opacity);
    p.style.transform = 'translate(-50%,' + offset + 'px)';
  }
  function hidePill(){
    if (!pill) return;
    pill.style.opacity = '0';
    pill.style.transform = 'translate(-50%,-70px)';
  }

  /* ---------- حركة الصفحة ---------- */
  var hdr = null, mnn = null;
  function slide(off){
    if (!hdr) { hdr = document.querySelector('header'); if (hdr) hdr.style.transition = 'transform .18s ease'; }
    if (!mnn) { mnn = document.querySelector('main'); if (mnn) mnn.style.transition = 'transform .18s ease'; }
    var v = off ? 'translateY(' + off + 'px)' : '';
    if (hdr) hdr.style.transform = v;
    if (mnn) mnn.style.transform = v;
  }

  var pullTimer = null;
  // المؤشر بيرجع لوضعه في كل الحالات: نجح، فشل، اتساب، أو اتلغى
  function resetPull(){
    if (pullTimer) { clearTimeout(pullTimer); pullTimer = null; }
    state = R.reduce(state, { type: 'rest' });
    hidePill();
    slide(0);
  }
  function armPullWatchdog(){
    if (pullTimer) clearTimeout(pullTimer);
    pullTimer = setTimeout(function(){
      pullTimer = null;
      fail({ kind: 'timeout' });   // عدّى السقف من غير رد = فشل، مش «شغال» لآخر الدهر
    }, PULL_MS);
  }

  /* ---------- حالات المؤشر ---------- */
  function working(){
    state = R.reduce(state, { type: 'start' });
    slide(46);
    paint('<span class="ia-spin" aria-hidden="true"></span>Checking…', 0, 1);
    announce('Checking…');
  }
  function ok(){
    state = R.reduce(state, { type: 'newer' });
    if (pullTimer) { clearTimeout(pullTimer); pullTimer = null; }
    paint('<i class="ia-ic" aria-hidden="true">✓</i>Updated', 0, 1);
    announce('Updated. Reloading.');
    setTimeout(forceUpdate, OK_MS);   // «اتحدّث» تفضل 1.8 ثانية وبعدها إعادة التحميل
  }
  function current(){
    state = R.reduce(state, { type: 'same' });
    if (pullTimer) { clearTimeout(pullTimer); pullTimer = null; }
    paint('<i class="ia-ic" aria-hidden="true">✓</i>You are up to date', 0, 1);
    announce('You are up to date');
    setTimeout(function(){ if (state === 'current') resetPull(); }, OK_MS + 600);
  }
  function fail(err){
    if (state === 'ok') return;   // خلاص اتأكدنا وبنعيد التحميل، مفيش رجوع
    state = R.reduce(state, { type: 'error' });
    if (pullTimer) { clearTimeout(pullTimer); pullTimer = null; }
    refreshing = false;                 // المحاولة التانية مسموحة على طول
    var why = R.cause(kindOf(err));
    paint('<i class="ia-ic" aria-hidden="true">⚠</i>Could not update, your version still works'
      + '<span class="ia-why">' + why + '</span>', 0, 1);
    announce('Could not update, your version still works. ' + why);
    setTimeout(function(){
      if (state === 'fail') { resetPull(); }
    }, FAIL_MS);
  }
  function kindOf(err){
    if (!err) return 'unknown';
    if (err.kind) return err.kind;
    if (err.name === 'AbortError') return 'timeout';
    if (err.status === 401 || err.status === 403) return 'rejected';
    if (err.status === 429) return 'busy';
    if (typeof err.status === 'number' && err.status >= 500) return 'server';
    if (typeof err.status === 'number' && err.status > 0) return 'rejected';
    if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) return 'offline';
    if (err.name === 'TypeError') return 'network';
    return 'unknown';
  }

  /* ---------- فحص النسخة: قبل أي مسح ---------- */
  function checkVersion(){
    return new Promise(function(resolve, reject){
      var done = false;
      var ctrl = ('AbortController' in window) ? new AbortController() : null;
      var timer = setTimeout(function(){
        if (done) return;
        done = true;
        if (ctrl) { try { ctrl.abort(); } catch(e){} }
        var te = new Error('timeout'); te.kind = 'timeout'; reject(te);
      }, CHECK_MS);
      fetch(VERSION_URL + '?t=' + Date.now(), {
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      }).then(function(r){
        if (!r.ok) { var e = new Error('http ' + r.status); e.status = r.status; throw e; }
        return r.json();
      }).then(function(data){
        if (done) return;
        done = true; clearTimeout(timer);
        var remote = (data && data.cache) || '';
        resolve({ remote: remote, newer: R.isNewer(BUILD, remote) });
      }).catch(function(err){
        if (done) return;
        done = true; clearTimeout(timer);
        reject(err);
      });
    });
  }

  /* بعد ما نتأكد إن فيه نسخة جديدة بس: بنمسح الكاش ونعيد التحميل.
     مش بنلغي تسجيل الـservice worker — إلغاؤه ممكن يضيّع اشتراك الإشعارات. */
  function forceUpdate(){
    try { sessionStorage.setItem(JUST_KEY, '1'); } catch(e){}
    var work = [];
    if (window.caches) {
      work.push(caches.keys().then(function(keys){
        return Promise.all(keys.map(function(k){ return caches.delete(k); }));
      }).catch(function(){}));
    }
    if ('serviceWorker' in navigator) {
      work.push(navigator.serviceWorker.getRegistration().then(function(reg){
        if (!reg) return;
        return reg.update().then(function(){
          if (reg.waiting) { try { reg.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch(e){} }
        }).catch(function(){});
      }).catch(function(){}));
    }
    Promise.all(work).then(reloadFresh, reloadFresh);
  }

  // التحديث: فحص → (جديد: «اتحدّث» ثم إعادة تحميل) أو (نفس النسخة: «إنت على آخر نسخة») أو فشل بالسبب
  function refresh(opts){
    var quiet = !!(opts && opts.quiet);   // الفحص التلقائي بيسكت خالص
    if (refreshing) return;
    refreshing = true;
    if (!quiet) working(); else state = R.reduce(state, { type: 'start' });
    armPullWatchdog();
    checkVersion().then(function(res){
      if (!refreshing) return;   // السقف ضرب واعتبرناه فشل — مفيش داعي نكمّل
      if (pullTimer) { clearTimeout(pullTimer); pullTimer = null; }
      if (res.newer) {
        if (!quiet) { ok(); return; }
        // فحص تلقائي لقى نسخة جديدة: رسالة واحدة واضحة وبعدها إعادة تحميل
        if (pullTimer) { clearTimeout(pullTimer); pullTimer = null; }
        announce('New version found. Reloading.');
        setTimeout(forceUpdate, 700);
        return;
      }
      // نفس النسخة: مفيش مسح كاش ولا إعادة تحميل — بس بنسأل الصفحة لو ليها تحديث خاص بيها
      var hook = window.iaPageRefresh;
      if (typeof hook === 'function') {
        var p;
        try { p = hook(); } catch(e){ refreshing = false; resetPull(); return; }
        if (p && typeof p.then === 'function') {
          var settle = function(){ refreshing = false; current(); };
          var settled = function(){ refreshing = false; resetPull(); };
          p.then(settle, settled);
          return;
        }
      }
      refreshing = false;
      if (quiet) { resetPull(); return; }   // نفس النسخة في فحص تلقائي: مفيش كلام
      current();
    }, function(err){
      if (quiet) { refreshing = false; resetPull(); return; }
      fail(err);
    });
  }
  window.iaRefreshNow = refresh;
  window.iaForceUpdate = forceUpdate;

  function pullRefresh(){
    // الشد لتحت بقى إجراء من المستخدم (مش فحص تلقائي)، فبيشتغل كل مرة وبيبان على الشاشة
    resetPull();
    refresh();
  }

  /* ---------- السحب لتحت: لوحة الإشعارات، ولو طوّلت أو فضلت ماسك → فحص التحديث ---------- */
  var OPEN_THRESH = 56;        // مسافة فتح لوحة الإشعارات
  var REFRESH_THRESH = 150;    // مسافة الفحص — أكبر بكتير عشان الإيماءتين مايتلخبطوش
  var HOLD_MS = 500;           // أو تفضل ماسك نص ثانية بعد أول مسافة
  var startY = null, dy = 0, pulling = false, holdTimer = null, wantRefresh = false;

  function atTop(){
    var y = window.scrollY;
    if (typeof y !== 'number' || isNaN(y)) y = document.documentElement.scrollTop || 0;
    return y <= 1;   // iOS بيرجّع كسور أو أرقام سالبة بعد النطة، فـ0 بالظبط مش شرط
  }
  // الصفحة اللي مالهاش سكرول: السحب لتحت فيها في أي حتة يبقى إيماءة
  function pageScrolls(){
    var d = document.scrollingElement || document.documentElement;
    return !!d && (d.scrollHeight - d.clientHeight) > 4;
  }
  function canPull(){ return atTop() || !pageScrolls(); }
  // لو اللمسة بدأت جوه حاجة بتسكرول (درج، صور، قايمة) مش بناخد الإيماءة منها
  function inScroller(el){
    var node = el;
    while (node && node.nodeType === 1 && node !== document.body && node !== document.documentElement) {
      var cs = window.getComputedStyle ? window.getComputedStyle(node) : null;
      var oy = cs ? cs.overflowY : '';
      if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight - node.clientHeight > 4) return true;
      node = node.parentElement;
    }
    return false;
  }
  function skipTarget(el){
    if (!el || !el.closest) return false;
    return !!el.closest('canvas, #game, #chart, .chart-wrap, input, textarea, select, .viewer');
  }

  function clearHold(){ if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } }
  function pullOffset(){ return Math.min(dy * 0.5, 56); }
  function paintPull(hot){
    var off = pullOffset();
    paint(hot ? 'Release to check for updates' : 'Release to open notifications',
      Math.min(0, off - 40), Math.min(1, off / 26));
  }
  // تفضل ماسك بعد أول مسافة = نية فحص، مش نية فتح
  function armHold(){
    if (holdTimer) return;
    holdTimer = setTimeout(function(){
      holdTimer = null;
      if (!pulling || dy < OPEN_THRESH) return;
      wantRefresh = true;
      paintPull(true);
    }, HOLD_MS);
  }
  function openPanelFromPull(){
    var fn = window.iaShell && window.iaShell.openPanel;
    if (typeof fn === 'function') { fn(); return true; }
    return false;
  }

  document.addEventListener('touchstart', function(e){
    if (window.iaGameNoGestures) { startY = null; pulling = false; return; }
    if (e.touches.length !== 1 || skipTarget(e.target) || !canPull() || inScroller(e.target)) {
      startY = null; pulling = false; return;
    }
    if (!refreshing && state !== 'idle') resetPull();
    startY = e.touches[0].clientY; dy = 0; pulling = false; wantRefresh = false; clearHold();
  }, { passive: true });

  // passive:false مقصود: لازم نلغي سحب iOS ونative pull-to-refresh،
  // وإلا النظام بيسحب الإيماءة مننا وبيبعت touchcancel قبل ما نسيب
  document.addEventListener('touchmove', function(e){
    if (startY === null) return;
    if (e.touches.length !== 1) { startY = null; pulling = false; clearHold(); resetPull(); return; }
    dy = e.touches[0].clientY - startY;
    if (dy < -8) { startY = null; pulling = false; clearHold(); resetPull(); return; }
    if (dy < OPEN_THRESH) {
      if (pulling) { pulling = false; clearHold(); resetPull(); }
      return;
    }
    if (e.cancelable) e.preventDefault();
    pulling = true;
    slide(pullOffset());
    var hot = wantRefresh || dy >= REFRESH_THRESH;
    paintPull(hot);
    if (!hot) armHold();
  }, { passive: false });

  document.addEventListener('touchend', function(){
    if (startY === null) return;
    clearHold();
    var d = dy, hot = wantRefresh || d >= REFRESH_THRESH, open = !hot && d >= OPEN_THRESH;
    startY = null; pulling = false; dy = 0; wantRefresh = false;
    if (hot) { armPullWatchdog(); pullRefresh(); return; }
    resetPull();
    if (open) openPanelFromPull();
  }, { passive: true });

  document.addEventListener('touchcancel', function(){
    clearHold();
    var d = dy, hot = wantRefresh || d >= REFRESH_THRESH;
    startY = null; pulling = false; dy = 0; wantRefresh = false;
    if (hot) { armPullWatchdog(); pullRefresh(); } else { resetPull(); }
  }, { passive: true });

  /* «إنت على آخر نسخة» مرة واحدة بعد إعادة التحميل اللي عملناها إحنا */
  var justRefreshed = false;
  try {
    if (sessionStorage.getItem(JUST_KEY) === '1') {
      sessionStorage.removeItem(JUST_KEY);
      justRefreshed = true;
    }
  } catch(e){}
  if (justRefreshed) {
    // إحنا اللي عملنا التحديث: سطر واحد بس، مش «إنت على آخر نسخة»
    setTimeout(function(){ announce('App updated'); }, 350);
  }

  /* الشارة والإشعارات — كلها feature-detected */
  var BANNER_MS = 6000;   // الشريط بيقفل لوحده
  var bannerTimer = null;
  var BADGE_KEY = 'ia.updates';
  function readCount(){ try { return parseInt(localStorage.getItem(BADGE_KEY) || '0', 10) || 0; } catch(e){ return 0; } }
  function writeCount(n){ try { localStorage.setItem(BADGE_KEY, String(n)); } catch(e){} }
  function setBadge(n){
    try {
      if (navigator.setAppBadge) { var p = navigator.setAppBadge(n); if (p && p.catch) p.catch(function(){}); }
    } catch(e){}
  }
  /* شارة الأيقونة معناها «فيه إشعارات لسه ما اتقريتش» — مش عدّاد عمره ما بيصفّر.
     التطبيق لما يبان على الشاشة (فتح أو رجوع من الخلفية) أو الدرج يتفتح،
     بيقول للـservice worker إن مفيش غير مقروء: بيصفّر العدّاد والشارة مع بعض. */
  var STATE_CACHE = 'ia-badge-state';
  var UNREAD_URL = '/ia-badge-unread';
  function clearBadge(){
    setBadge(0);
    try {
      if (window.caches && caches.open) {
        caches.open(STATE_CACHE).then(function(c){
          return c.put(UNREAD_URL, new Response('0', { headers: { 'Content-Type': 'text/plain' } }));
        }).catch(function(){});
      }
    } catch(e){}
  }
  window.iaBadgeClear = clearBadge;
  function banner(text, withButton){
    var el = document.getElementById('iaBanner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'iaBanner';
      el.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(80px + env(safe-area-inset-bottom));z-index:98;'
        + 'background:rgba(20,18,16,.98);border:1px solid rgba(212,175,55,.4);border-radius:14px;color:#efe8d8;'
        + 'padding:11px 14px;font:600 12.5px/1.5 -apple-system,BlinkMacSystemFont,"SF Arabic",Tahoma,Arial,sans-serif;'
        + 'box-shadow:0 12px 28px rgba(0,0,0,.45);display:flex;align-items:center;gap:10px;flex-wrap:wrap';
      document.body.appendChild(el);
    }
    if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; }
    el.innerHTML = '';
    var t = document.createElement('span');
    t.style.flex = '1';
    t.textContent = text;
    el.appendChild(t);
    if (withButton && 'Notification' in window && Notification.permission === 'default') {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Turn on notifications';
      b.style.cssText = 'background:rgba(212,175,55,.16);color:#f0dfae;border:1px solid rgba(212,175,55,.4);border-radius:10px;padding:6px 12px;font:700 12px/1.2 inherit;cursor:pointer';
      b.addEventListener('click', function(){
        try {
          var r = Notification.requestPermission();
          if (r && r.then) r.then(function(p){ if (p === 'granted') b.remove(); });
        } catch(e){}
      });
      el.appendChild(b);
    }
    var x = document.createElement('button');
    x.type = 'button'; x.textContent = '×';
    x.style.cssText = 'background:transparent;border:0;color:#a89c86;font-size:18px;line-height:1;padding:2px 4px;cursor:pointer';
    x.addEventListener('click', function(){ if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; } el.remove(); });
    el.appendChild(x);
    // الشريط بيقفل نفسه بعد شوية — مش بيفضل قاعد على الشاشة
    bannerTimer = setTimeout(function(){ bannerTimer = null; if (el.parentNode) el.remove(); }, BANNER_MS);
  }
  function notifyUpdate(n){
    var body = 'App updated' + (n > 1 ? ' — ' + n + ' updates' : '') + '. Open the app to see what is new.';
    var shown = false;
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('IA', { body: body, icon: 'icons/icon-192.png', tag: 'ia-update' });
        shown = true;
      }
    } catch(e){}
    if (!shown) banner('App updated' + (n > 1 ? ' (' + n + ' updates)' : '') + ' — you get notifications when you open the app', true);
  }
  var pendingUpdates = readCount();
  if (pendingUpdates > 0 && !justRefreshed) {
    banner('App updated' + (pendingUpdates > 1 ? ' — ' + pendingUpdates + ' updates' : '') + '.', false);
  }
  writeCount(0);            // عدّاد التحديثات بيتقري مرة واحدة وبس — مالوش علاقة بشارة الإشعارات
  clearBadge();             // الشارة بتتصفّر أول ما التطبيق يبان
  document.addEventListener('visibilitychange', function(){
    if (document.visibilityState === 'visible') clearBadge();
  });
  window.addEventListener('pageshow', clearBadge);
  window.addEventListener('focus', clearBadge);
  // فتح درج الإشعارات = قرأها (shell.js بيبعت ia:panel وهو بيفتح)
  document.addEventListener('ia:panel', function(){
    setTimeout(function(){
      try { if (window.iaShell && window.iaShell.panelOpen && window.iaShell.panelOpen()) clearBadge(); } catch(e){}
    }, 0);
  });

    /* ---------- المسافة تحت المحتوى = ارتفاع الشريط السفلي + 16 ----------
     الشريط بيطول مع الـsafe area (الآيفون) وبالقايمة اللي بتطول،
     فالرقم الثابت كان بيطلع غلط: مسافة ميتة في الآخر وفراغ مختلف في كل صفحة. */
  function fitBottom(){
    var main = document.querySelector('main');
    var footer = document.querySelector('footer');
    if (!main || !footer) return;
    if (getComputedStyle(document.body).overflow === 'hidden') return;   // وضع العرض بيملأ الشاشة
    var h = Math.round(footer.getBoundingClientRect().height);
    if (h > 0) main.style.paddingBottom = (h + 16) + 'px';
  }
  window.iaFitBottom = fitBottom;
  fitBottom();
  window.addEventListener('resize', fitBottom);
  window.addEventListener('orientationchange', function(){ setTimeout(fitBottom, 250); });
  if (window.ResizeObserver) {
    try { new ResizeObserver(fitBottom).observe(document.querySelector('footer') || document.body); } catch(e){}
  }
  if (window.MutationObserver) {
    var mnnEl = document.querySelector('main');
    if (mnnEl) {
      var mo = new MutationObserver(function(){
        if (mo.t) clearTimeout(mo.t);
        mo.t = setTimeout(fitBottom, 120);
      });
      mo.observe(mnnEl, { childList: true, subtree: true });
    }
  }

  if ('serviceWorker' in navigator) {
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function(){
      if (!hadController) return;
      var n = readCount() + 1;
      writeCount(n);
      notifyUpdate(n);
      reloadFresh();
    });
    var checkUpdate = function(){
      navigator.serviceWorker.getRegistration().then(function(reg){
        if (reg) reg.update().catch(function(){});
      }).catch(function(){});
    };
    window.addEventListener('load', function(){
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function(reg){
        reg.update().catch(function(){});
        // لو فيه نسخة جديدة مستنية، فعّلها على طول
        if (reg.waiting) { try { reg.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch(e){} }
        reg.addEventListener('updatefound', function(){
          var nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', function(){
            if (nw.state === 'installed' && reg.waiting) {
              try { reg.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch(e){}
            }
          });
        });
      }).catch(function(){});
      // فحص التحديث مش بس أول تحميل: كل رجوع للتطبيق (من الـapp switcher كمان)
      document.addEventListener('visibilitychange', function(){
        if (document.visibilityState === 'visible') checkUpdate();
      });
      window.addEventListener('pageshow', function(e){ if (e.persisted) checkUpdate(); });
      window.addEventListener('focus', checkUpdate);
    });
  }

  // خطّاف للاختبار على الموقع الحقيقي (مش بيظهر في الواجهة)
  window.iaApp = { refresh: refresh, checkVersion: checkVersion, build: BUILD, state: function(){ return state; } };
})();
