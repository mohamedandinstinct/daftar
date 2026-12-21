/* IA — التحديث التلقائي وزر «تحديث» */
(function(){
  var refreshing = false;
  function reloadFresh(){
    if (refreshing) return;
    refreshing = true;
    location.replace(location.pathname + '?v=' + Date.now());
  }

  var updBtn = document.getElementById('upd');
  function forceUpdate(){
    if (!updBtn) return;
    updBtn.disabled = true;
    updBtn.textContent = 'بحدّث…';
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
