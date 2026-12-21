self.addEventListener('message', function(e){
 if (e.data && e.data.type === 'SKIP_WAITING') { self.skipWaiting(); }
});
var CACHE = 'daftar-v16';
var ASSETS = [
  './',
  'index.html',
  'notes.html',
  'game.html',
  'btc.html',
  'game.js',
  'app.js',
  'manifest.webmanifest',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-512-maskable.png',
  'icons/icon-1024.png'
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
