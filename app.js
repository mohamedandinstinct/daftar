/* IA — التحديث التلقائي والسحب لأسفل للتحديث (مفيش زرار «تحديث» خلاص) */
(function(){
  var refreshing = false;
  function reloadFresh(){
    if (refreshing) return;
    refreshing = true;
    location.replace(location.pathname + '?v=' + Date.now());
  }

  function forceUpdate(){
    if (refreshing) return;
    var go = function(){ setTimeout(reloadFresh, 450); };
    var work = [];
    if ('serviceWorker' in navigator) {
      work.push(navigator.serviceWorker.getRegistrations().then(function(regs){
        return Promise.all(regs.map(function(r){ return r.unregister().catch(function(){}); }));
      }).catch(function(){}));
    }
    if (window.caches) {
      work.push(caches.keys().then(function(keys){
        return Promise.all(keys.map(function(k){ return caches.delete(k); }));
      }).catch(function(){}));
    }
    var guard = setTimeout(go, 3000);
    Promise.all(work).then(function(){ clearTimeout(guard); go(); }, function(){ clearTimeout(guard); go(); });
  }
  window.iaForceUpdate = forceUpdate;

  // السحب لأسفل بيعمل اللي الزرار القديم كان بيعمله: صفحة ليها تحديث خاص بيها
  // (زي سجل الإشعارات) بتسجّل iaPageRefresh، وغير كده بنكسر الكاش ونعيد التحميل
  function pullRefresh(){
    var hook = window.iaPageRefresh;
    if (typeof hook === 'function') {
      var p;
      try { p = hook(); } catch(e){ resetPull(); return; }
      if (p && typeof p.then === 'function') { p.then(resetPull, resetPull); }
      else { resetPull(); }
      return;
    }
    forceUpdate();
  }

  /* السحب لأسفل من أول الصفحة = تحديث */
  var THRESH = 72, startY = null, dy = 0, pill = null;
  var pullTimer = null;
  var PULL_MS = 8000;   // سقف أمان: لو التحديث اتعلّق، المؤشر يرجع مكانه لوحده

  // المؤشر والشريط بيرجعوا لوضعهم في كل الحالات: نجح، فشل، أو اتساب
  function resetPull(){
    if (pullTimer) { clearTimeout(pullTimer); pullTimer = null; }
    hidePill();
    slide(0);
  }
  function armPullWatchdog(){
    if (pullTimer) clearTimeout(pullTimer);
    pullTimer = setTimeout(function(){
      pullTimer = null;
      refreshing = false;   // مفيش إعادة تحميل حصلت — نسمح بمحاولة تانية
      hidePill();
      slide(0);
    }, PULL_MS);
  }
  function pillEl(){
    if (pill) return pill;
    pill = document.createElement('div');
    pill.id = 'iaPull';
    pill.setAttribute('aria-hidden', 'true');
    pill.style.cssText =
      'position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 8px);z-index:99;pointer-events:none;' +
      'transform:translate(-50%,-70px);opacity:0;transition:transform .18s ease,opacity .18s ease;' +
      'background:rgba(20,18,16,.97);border:1px solid rgba(212,175,55,.42);color:#efe8d8;' +
      'border-radius:999px;padding:7px 16px;white-space:nowrap;' +
      'font:700 12.5px/1.2 -apple-system,BlinkMacSystemFont,"SF Arabic","Geeza Pro",Tahoma,Arial,sans-serif;' +
      'box-shadow:0 10px 24px rgba(0,0,0,.42)';
    document.body.appendChild(pill);
    return pill;
  }
  function showPill(text, offset, opacity){
    var p = pillEl();
    p.textContent = text;
    p.style.opacity = String(opacity === undefined ? 1 : opacity);
    p.style.transform = 'translate(-50%,' + offset + 'px)';
  }
  function hidePill(){
    if (!pill) return;
    pill.style.opacity = '0';
    pill.style.transform = 'translate(-50%,-70px)';
  }
  function atTop(){
    return (window.scrollY || document.documentElement.scrollTop || 0) <= 0;
  }
  var hdr = null, mnn = null;
  function slide(off){
    if (!hdr) { hdr = document.querySelector('header'); if (hdr) hdr.style.transition = 'transform .18s ease'; }
    if (!mnn) { mnn = document.querySelector('main'); if (mnn) mnn.style.transition = 'transform .18s ease'; }
    var v = off ? 'translateY(' + off + 'px)' : '';
    if (hdr) hdr.style.transform = v;
    if (mnn) mnn.style.transform = v;
  }
  document.addEventListener('touchstart', function(e){
    if (e.touches.length !== 1 || !atTop()) { startY = null; return; }
    if (!refreshing) resetPull();       // لمّة قديمة اتسابت متفضلش معلقة
    startY = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  document.addEventListener('touchmove', function(e){
    if (startY === null) return;
    dy = e.touches[0].clientY - startY;
    if (dy <= 0 || !atTop()) { if (dy < -8) startY = null; resetPull(); return; }
    var off = Math.min(dy * 0.5, 56);
    slide(off);
    showPill(dy >= THRESH ? 'سيب عشان تحدّث' : 'اسحب للتحديث', Math.min(0, off - 40), Math.min(1, off / 26));
  }, { passive: true });
  document.addEventListener('touchend', function(){
    if (startY === null) return;
    var go = dy >= THRESH && atTop();
    startY = null;
    dy = 0;
    if (go) {
      slide(46); showPill('بحدّث…', 0, 1);
      armPullWatchdog();
      pullRefresh();
    } else {
      resetPull();
    }
  }, { passive: true });
  document.addEventListener('touchcancel', function(){ startY = null; dy = 0; resetPull(); }, { passive: true });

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
      b.textContent = 'فعّل الإشعارات';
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
    var body = 'التطبيق اتحدّث' + (n > 1 ? ' — ' + n + ' تحديثات' : '') + '. افتح التطبيق تشوف الجديد.';
    var shown = false;
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('IA', { body: body, icon: 'icons/icon-192.png', tag: 'ia-update' });
        shown = true;
      }
    } catch(e){}
    if (!shown) banner('التطبيق اتحدّث' + (n > 1 ? ' (' + n + ' تحديثات)' : '') + ' — الإشعارات بتوصلك لما تفتح التطبيق', true);
  }
  var pendingUpdates = readCount();
  if (pendingUpdates > 0) {
    setBadge(pendingUpdates);
    banner('التطبيق اتحدّث' + (pendingUpdates > 1 ? ' — ' + pendingUpdates + ' تحديثات' : '') + '. أنت على آخر نسخة دلوقتي.', false);
    setTimeout(function(){ setBadge(0); writeCount(0); }, 4000);
  } else {
    setBadge(0);
  }

  if ('serviceWorker' in navigator) {
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function(){
      if (!hadController) return;
      var n = readCount() + 1;
      writeCount(n);
      setBadge(n);
      notifyUpdate(n);
      reloadFresh();
    });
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
      document.addEventListener('visibilitychange', function(){
        if (document.visibilityState !== 'visible') return;
        navigator.serviceWorker.getRegistration().then(function(reg){
          if (reg) reg.update().catch(function(){});
        }).catch(function(){});
      });
    });
  }
})();
