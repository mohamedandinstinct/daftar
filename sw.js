self.addEventListener('push', function(e){
 var data = {};
 try { data = e.data ? e.data.json() : {}; } catch (err) {
 try { data = { body: e.data ? e.data.text() : '' }; } catch (e2) { data = {}; }
 }
 var title = data.title || 'IA';
 var body = data.body || 'The app updated. Open it to see what is new.';
 var url = data.url || './';
 var tag = data.tag || 'ia-update';
 var full = { body: body, tag: tag, data: { url: url }, icon: 'icons/icon-192.png', dir: 'rtl', lang: 'ar' };
 var minimal = { body: body, data: { url: url } };
 e.waitUntil(
 self.registration.showNotification(title, full).catch(function(){
 return self.registration.showNotification(title, minimal);
 }).then(function(){
 // شارة الأيقونة = عدد الإشعارات اللي لسه ما اتقريتش، مش طول قائمة الإشعارات
 return bumpBadge();
 })
 );
});

/* ---------- شارة الأيقونة: عدد الإشعارات اللي لسه ما اتقريتش ----------
 قبل كده كانت بتتحسب من getNotifications().length، وده طول قائمة الإشعارات
 اللي في مركز الإشعارات (كل اللي جات من الأول)، مش غير المقروء.
 فكان الرقم بيكبر مع كل إشعار ومش بيتصفّر لما يتقرا.
 دلوقتي: عدّاد «غير مقروء» في الكاش، بيزيد واحد مع كل push،
 وapp.js بيصفّره أول ما التطبيق يبان على الشاشة أو الدرج يتفتح. */
var STATE_CACHE = 'ia-badge-state';
var UNREAD_URL = '/ia-badge-unread';
function readUnread(){
 return caches.open(STATE_CACHE).then(function(c){
 return c.match(UNREAD_URL);
 }).then(function(r){
 return r ? r.text() : '0';
 }).then(function(t){
 return Math.max(0, parseInt(t, 10) || 0);
 }).catch(function(){ return 0; });
}
function writeUnread(n){
 return caches.open(STATE_CACHE).then(function(c){
 return c.put(UNREAD_URL, new Response(String(n), { headers: { 'Content-Type': 'text/plain' } }));
 }).catch(function(){});
}
function setBadge(n){
 try {
 if (self.navigator && self.navigator.setAppBadge) {
 var p = self.navigator.setAppBadge(n);
 if (p && p.catch) p.catch(function(){});
 return p;
 }
 } catch (err) {}
 return Promise.resolve();
}
function bumpBadge(){
 return readUnread().then(function(n){
 var next = n + 1;
 return writeUnread(next).then(function(){ return setBadge(next); });
 });
}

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
 // خطّاف للاختبار على الموقع الحقيقي: نفس مسار الـpush بالظبط من غير إشعار حقيقي
 if (e.data && e.data.type === 'IA_TEST_PUSH') { e.waitUntil(bumpBadge()); }
});

/* الاشتراك بيتجدد لوحده (مثلاً بعد ما المتصفح يغيّر الـendpoint):
 من غير المعالج ده الإشعارات بتقف بصمت والجهاز مش بيعرف. */
var PUSH_API = 'https://ia-push.mohamedandinstinct.workers.dev';
var VAPID = 'BJPaGlWPbi2lzr3F9pruXm0E0SLwUl67W65S0P7mMAY0Jx45Z89Ts5U0SoiwLJNDDATLeSNc-xLUXR7uUU-6c_s';

function vapidBytes(s){
 s = String(s).replace(/-/g, '+').replace(/_/g, '/');
 while (s.length % 4) s += '=';
 var bin = atob(s);
 var out = new Uint8Array(bin.length);
 for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
 return out;
}

self.addEventListener('pushsubscriptionchange', function(e){
 e.waitUntil((function(){
 var get = (e.newSubscription ? Promise.resolve(e.newSubscription) : self.registration.pushManager.getSubscription())
 .then(function(sub){
 if (sub) return sub;
 return self.registration.pushManager.subscribe({
 userVisibleOnly: true,
 applicationServerKey: vapidBytes(VAPID)
 });
 });
 return get.then(function(sub){
 return fetch(PUSH_API + '/subscribe', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ subscription: sub.toJSON() })
 });
 });
 })().catch(function(){}));
});
var OFFLINE_HTML = ' '
 + ' '
 + ' No connection · IA '
 + 'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#030304;color:#efe8d8;'
 + 'font-family:-apple-system,BlinkMacSystemFont,"SF Arabic","Geeza Pro",Tahoma,Arial,sans-serif;'
 + 'text-align:center;padding:28px}h1{font-size:20px;margin:0 0 10px;color:#e2be60}'
 + 'p{color:#a89c86;font-size:14px;line-height:1.8;margin:0 0 20px}'
 + 'a{color:#100d07;background:linear-gradient(135deg,#d4af37,#e2be60);text-decoration:none;'
 + 'font-weight:800;padding:11px 20px;border-radius:12px;display:inline-flex;align-items:center;'
 + 'justify-content:center;min-height:44px;min-width:44px}'
 + ' No connection '
 + ' This page is not stored on your phone. Check your connection and try again. '
 + ' Open the app ';

var CACHE = 'daftar-v173';   // the worker's cache name: moves with the app, not with the game
var ASSETS = [
 './',
 'index.html',
 'notes.html',
 'game.html',
 'rr96.html',
 'btc.html',
 'crypto.html',
 'crypto-engine.js',
 'crypto-vp.json',
 'assets/crypto-daily.json',
 'history.html',
 'offline.html',
 'game.js',
 'rr_gl.js',
 'motocore.js',
 'app.js',
 'refresh.js',
 'gestures.js',
 'shell.js',
 'push.js',
 'undo.js',
 'net.js',
 'backup.js',
 'recorder.js',
 'sound.js',
 'assets/player.png',
 'assets/rival.png',
 'assets/car.png',
 'manifest.webmanifest',
 'version.json',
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
 return Promise.all(keys.filter(function(k){ return k !== CACHE && k !== STATE_CACHE; }).map(function(k){ return caches.delete(k); }));
 }).then(function(){ return self.clients.claim(); }));
});
self.addEventListener('fetch', function(e){
 if (e.request.method !== 'GET') return;
 // version.json هو اللي بيقول إذا كان فيه نسخة جديدة — عمره ما يتخدم من الكاش
 var path = '';
 try { path = new URL(e.request.url).pathname; } catch (err) { path = ''; }
 if (path.slice(-12) === 'version.json') {
 e.respondWith(
 fetch(e.request, { cache: 'no-store' }).catch(function(){
 return new Response('{"cache":""}', { status: 503, headers: { 'Content-Type': 'application/json' } });
 })
 );
 return;
 }
 // rr96.html: الشبكة الأول، والكاش بس لما النت يقع. الملف ده هو اللي البناء بيتغيّر فيه،
 // فمطابقة من الكاش هنا هي اللي كانت بتسلّم متصفح رجع قبل كده نسخة امبارح.
 if (path.slice(-9) === 'rr96.html') {
 e.respondWith(
 fetch(new Request(e.request.url, { cache: 'no-store', credentials: 'same-origin', mode: 'same-origin', redirect: 'follow' })).then(function(res){
 if (res && res.ok) {
 var copy = res.clone();
 caches.open(CACHE).then(function(c){ return c.put('rr96.html', copy); }).catch(function(){});
 }
 return res;
 }).catch(function(){
 return caches.match('rr96.html', { ignoreSearch: true }).then(function(hit){
 if (hit) return hit;
 if (e.request.mode === 'navigate') {
 return caches.match('offline.html').then(function(off){
 return off || new Response(OFFLINE_HTML, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
 });
 }
 return new Response('', { status: 504, statusText: 'offline' });
 });
 })
 );
 return;
 }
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
 }).catch(function(){
 // مفيش نت: الصفحة المطلوبة لو متخزنة، وإلا صفحة «مفيش نت» — مش الرئيسية بالغلط
 return caches.match(e.request, { ignoreSearch: true }).then(function(hit){
 if (hit) return hit;
 if (e.request.mode === 'navigate') {
 return caches.match('offline.html').then(function(off){
 return off || new Response(OFFLINE_HTML, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
 });
 }
 return new Response('', { status: 504, statusText: 'offline' });
 });
 });
 })
 );
});


