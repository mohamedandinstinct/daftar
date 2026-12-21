/* IA — التحديث التلقائي وزر «تحديث» والسحب لأسفل للتحديث */
(function(){
  var refreshing = false;
  function reloadFresh(){
    if (refreshing) return;
    refreshing = true;
    location.replace(location.pathname + '?v=' + Date.now());
  }

  var updBtn = document.getElementById('upd');
  function forceUpdate(){
    if (refreshing) return;
    if (updBtn) { updBtn.disabled = true; updBtn.textContent = 'بحدّث…'; }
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
  if (updBtn) updBtn.addEventListener('click', forceUpdate);
  window.iaForceUpdate = forceUpdate;

  /* السحب لأسفل من أول الصفحة = تحديث */
  var THRESH = 72, startY = null, dy = 0, pill = null;
  function pillEl(){
    if (pill) return pill;
    pill = document.createElement('div');
    pill.setAttribute('aria-hidden', 'true');
    pill.style.cssText =
      'position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 8px);z-index:99;pointer-events:none;' +
      'transform:translate(-50%,-70px);opacity:0;transition:transform .18s ease,opacity .18s ease;' +
      'background:rgba(27,42,56,.97);border:1px solid rgba(57,211,163,.42);color:#eaf2f8;' +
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
    startY = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  document.addEventListener('touchmove', function(e){
    if (startY === null) return;
    dy = e.touches[0].clientY - startY;
    if (dy <= 0 || !atTop()) { if (dy < -8) startY = null; hidePill(); slide(0); return; }
    var off = Math.min(dy * 0.5, 56);
    slide(off);
    showPill(dy >= THRESH ? 'سيب عشان تحدّث' : 'اسحب للتحديث', Math.min(0, off - 40), Math.min(1, off / 26));
  }, { passive: true });
  document.addEventListener('touchend', function(){
    if (startY === null) return;
    var go = dy >= THRESH && atTop();
    startY = null;
    if (go) { slide(46); showPill('بحدّث…', 0, 1); forceUpdate(); } else { hidePill(); slide(0); }
    dy = 0;
  }, { passive: true });
  document.addEventListener('touchcancel', function(){ startY = null; dy = 0; hidePill(); slide(0); }, { passive: true });

  if ('serviceWorker' in navigator) {
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function(){
      if (!hadController) return;
      reloadFresh();
    });
    window.addEventListener('load', function(){
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function(reg){
        reg.update().catch(function(){});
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
