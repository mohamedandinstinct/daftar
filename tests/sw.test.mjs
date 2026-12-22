// اختبارات service worker: الBack الأوفلاين (D7) وتNew الاشتراك (D8)
// التشغيل: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

const handlers = {};
const cached = new Map();
const posted = [];

globalThis.self = {
  addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
  registration: {
    scope: 'https://example.test/daftar/',
    pushManager: {
      async getSubscription() { return null; },
      async subscribe() { return { toJSON() { return { endpoint: 'https://push.test/new', keys: {} }; } }; }
    }
  },
  navigator: {},
  skipWaiting() {},
  clients: { claim() {}, matchAll: async () => [], openWindow: async () => {} }
};

globalThis.caches = {
  async open() { return { async put(k, v) { cached.set(String(k), v); } }; },
  async match(key) { return cached.get(typeof key === 'string' ? key : String(key.url)); },
  async keys() { return []; },
  async delete() { return true; }
};

globalThis.fetch = async (req, init) => {
  const url = typeof req === 'string' ? req : (req && req.url) || '';
  if (url.indexOf('/subscribe') >= 0) {
    posted.push(JSON.parse((init && init.body) || '{}'));
    return new Response('{"ok":true}', { status: 200 });
  }
  throw new TypeError('offline');   // الشبكة واقفة في الاختبار
};

await import('../sw.js');

function fireFetch(url, mode) {
  let out = null;
  const event = {
    request: { method: 'GET', url, mode, headers: {} },
    respondWith(p) { out = p; }
  };
  for (const fn of handlers.fetch) fn(event);
  return out;
}

function firePushChange(newSubscription) {
  let out = null;
  const event = { newSubscription, waitUntil(p) { out = p; } };
  for (const fn of handlers.pushsubscriptionchange) fn(event);
  return out;
}

test('offline: الصفحة المطلوبة لو متخزنة بترجع زي ما هي', async () => {
  const hit = new Response('game page', { status: 200 });
  cached.set('https://example.test/daftar/game.html', hit);
  const res = await fireFetch('https://example.test/daftar/game.html', 'navigate');
  assert.equal(await res.text(), 'game page');
});

test('offline: صفحة مش متخزنة بترجع صفحة «No connection» مش Home', async () => {
  cached.set('https://example.test/daftar/index.html', new Response('home', { status: 200 }));
  const res = await fireFetch('https://example.test/daftar/missing.html', 'navigate');
  const body = await res.text();
  assert.match(body, /No connection/);
  assert.doesNotMatch(body, /^home$/);
  assert.equal(res.status, 200);
});

test('offline: ملف مش صفحة بيرجع 504 مش HTML', async () => {
  const res = await fireFetch('https://example.test/daftar/missing.js', 'no-cors');
  assert.equal(res.status, 504);
});

test('pushsubscriptionchange: بيسجّل الاشتراك الNew عند الـWorker', async () => {
  posted.length = 0;
  await firePushChange({ toJSON() { return { endpoint: 'https://push.test/rotated', keys: {} }; } });
  assert.equal(posted.length, 1);
  assert.equal(posted[0].subscription.endpoint, 'https://push.test/rotated');
});

test('pushsubscriptionchange: من غير اشتراك New بيعمل subscribe من نفسه', async () => {
  posted.length = 0;
  await firePushChange(null);
  assert.equal(posted.length, 1);
  assert.equal(posted[0].subscription.endpoint, 'https://push.test/new');
});
