self.addEventListener('push', function(e){
  var data = {};
  try { data = e.data ? e.data.json() : {}; } catch (err) {
    try { data = { body: e.data ? e.data.text() : '' }; } catch (e2) { data = {}; }
  }
  var title = data.title || 'IA';
  var body = data.body || 'التطبيق اتحدّث. افتح تشوف الجديد.';
  var url = data.url || './';
  var tag = data.tag || 'ia-update';
  var full = { body: body, tag: tag, data: { url: url }, icon: 'icons/icon-192.png', dir: 'rtl', lang: 'ar' };
  var minimal = { body: body, data: { url: url } };
  e.waitUntil(
    self.registration.showNotification(title, full).catch(function(){
      return self.registration.showNotification(title, minimal);
    }).then(function(){
      // شارة على أيقونة التطبيق بعدد الإشعارات اللي في التلاتة
      try {
        if (self.navigator && self.navigator.setAppBadge) {
          return self.registration.getNotifications().then(function(list){
            return self.navigator.setAppBadge(list.length);
          }).catch(function(){});
        }
      } catch (err) {}
    })
  );
});

self.addEventListener('notificationclick', function(e){
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(list){
    for (var i = 0; i < list.length; i++) {
      var u = list[i].url || '';
      if (u.indexOf(self.registration.scope) === 0 || u.indexOf('daftar') >= 0) {
        return list[i].focus();
      }
    }
    return clients.openWindow(url);
  }));
});

self.addEventListener('message', function(e){
 if (e.data && e.data.type === 'SKIP_WAITING') { self.skipWaiting(); }
});
var CACHE = 'daftar-v26';
var ASSETS = [
  './',
  'index.html',
  'notes.html',
  'game.html',
  'btc.html',
  'history.html',
  'game.js',
  'app.js',
  'shell.js',
  'push.js',
  'manifest.webmanifest',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-512-maskable.png'
];
self.addEventListener('install', function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){
    return Promise.all(ASSETS.map(function(url){
      // cache:'reload' bypasses the browser's HTTP cache so a fresh deploy is precached fresh
      return fetch(new Request(url, { cache: 'reload' })).then(function(res){
        if (res && res.ok) return c.put(url, res);
      }).catch(function(){
        return caches.match(url).then(function(hit){ if (hit) return c.put(url, hit); });
      });
    }));
  }).then(function(){ return self.skipWaiting(); }));
});
self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.filter(function(k){ return k !== CACHE; }).map(function(k){ return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});
self.addEventListener('fetch', function(e){
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(function(hit){
      if (hit) {
        fetch(e.request).then(function(res){
          if (res && res.ok) caches.open(CACHE).then(function(c){ c.put(e.request, res.clone()); });
        }).catch(function(){});
        return hit;
      }
      return fetch(e.request).then(function(res){
        if (res && res.ok && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function(c){ c.put(e.request, copy); });
        }
        return res;
      }).catch(function(){ return caches.match('index.html'); });
    })
  );
});
