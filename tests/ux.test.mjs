// فحوصات الجولة دي: إيماءات الدرج، لوحة الاختيارات، شيل «تحديث» وسطر الحالة،
// New/Older في الدرج، قفل شريط التحديث لوحده، والعرض (landscape) في Bitcoin
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');

await import('../gestures.js');
const { decide, MIN, MAX_MS } = globalThis.iaGestures;

const swipe = (over) => decide(Object.assign({ dx: 0, dy: 0, ms: 200, panelOpen: false, sheetOpen: false, viewerOpen: false, isHome: false }, over));

/* ---------------- الإيماءات ---------------- */

test('إيماءة: السحب يمين بيقفل درج Notifications', () => {
  assert.equal(swipe({ dx: 120, panelOpen: true }), 'close-panel');
});

test('إيماءة: السحب شمال بيفتح الدرج من Home', () => {
  assert.equal(swipe({ dx: -120, isHome: true }), 'open-panel');
});

test('إيماءة: السحب شمال جوه ميزة بيعرض اختيارات مش الدرج', () => {
  assert.equal(swipe({ dx: -120, isHome: false }), 'open-sheet');
});

test('إيماءة: السحب يمين جوه ميزة = Back، ومن Home مفيش حاجة', () => {
  assert.equal(swipe({ dx: 120, isHome: false }), 'back');
  assert.equal(swipe({ dx: 120, isHome: true }), 'none');
});

test('إيماءة: السحب يمين بيقفل لوحة الاختيارات الأول', () => {
  assert.equal(swipe({ dx: 120, sheetOpen: true }), 'close-sheet');
  assert.equal(swipe({ dx: 120, sheetOpen: true, panelOpen: true }), 'close-sheet');
});

test('إيماءة: مش إيماءة لو قصيرة أو رأسية أو بطيئة', () => {
  assert.equal(swipe({ dx: MIN - 1, panelOpen: true }), 'none');
  assert.equal(swipe({ dx: 100, dy: 90, panelOpen: true }), 'none');
  assert.equal(swipe({ dx: 120, ms: MAX_MS + 1, panelOpen: true }), 'none');
});

test('إيماءة: لو الدرج مفتوح، السحب شمال مبيعملش حاجة', () => {
  assert.equal(swipe({ dx: -120, panelOpen: true }), 'none');
});

/* ---------------- shell.js: السحب بيوصل للدرج واللوحة ---------------- */

test('shell: الدرج مش مستثنى من الإيماءة (عشان اليمين يقفله)', () => {
  const shell = read('shell.js');
  const skip = shell.slice(shell.indexOf('function skipTarget('), shell.indexOf('function isHome('));
  assert.doesNotMatch(skip, /#iaPanel/, 'الدرج still مستثنى فالسحب جواه مش بيتشاف');
  assert.match(skip, /#chart/, 'الشارت لازم يفضل مستثنى');
  assert.match(shell, /iaGestures/);
});

test('shell: لوحة الاختيارات فيها الميزات وNotifications', () => {
  const shell = read('shell.js');
  assert.match(shell, /id = 'iaSheet'/);
  for (const name of ['Notes', 'Road Beast', 'Bitcoin', 'السجل', 'Home', 'Notifications']) {
    assert.match(shell, new RegExp(name), 'لوحة الاختيارات ناقصة: ' + name);
  }
  assert.match(shell, /notes\.html/);
  assert.match(shell, /btc\.html/);
  assert.match(shell, /game\.html/);
});

test('shell: الدرج بيفرّق بين الNew والOlder', () => {
  const shell = read('shell.js');
  assert.match(shell, /is-new/);
  assert.match(shell, /is-old/);
  assert.match(shell, /'New'/);
  assert.match(shell, /'Older'/);
  const render = shell.slice(shell.indexOf('function renderItems('));
  assert.match(render.slice(0, 900), /seenBefore/, 'لازم يقارن بآخر مرة قبل ما يعلّم مقروء');
});

test('shell: ملف الإيماءات متحمّل قبل shell.js في كل صفحة', () => {
  for (const f of ['index.html', 'notes.html', 'btc.html', 'game.html', 'history.html']) {
    const src = read(f);
    const g = src.indexOf('gestures.js');
    const sh = src.indexOf('shell.js');
    assert.ok(g > 0, f + ' مش بيحمّل gestures.js');
    assert.ok(g < sh, f + ': gestures.js لازم يتحمّل قبل shell.js');
  }
});

/* ---------------- شيل زرار «تحديث» ---------------- */

test('تحديث: الزرار اتشال من كل الصفحات', () => {
  for (const f of ['index.html', 'notes.html', 'btc.html', 'history.html']) {
    const src = read(f);
    assert.doesNotMatch(src, /id="upd"/, f + ' still فيه زرار تحديث');
    assert.doesNotMatch(src, /\.upd\{/, f + ' still فيه ستايل زرار تحديث');
  }
  assert.doesNotMatch(read('app.js'), /getElementById\('upd'\)/);
});

test('تحديث: السحب لأسفل بيعمل اللي الزرار كان بيعمله', () => {
  const app = read('app.js');
  assert.match(app, /function forceUpdate\(/);
  assert.match(app, /function pullRefresh\(/);
  assert.match(app, /iaPageRefresh/);
  // السحب بينده pullRefresh مش حاجة تانية
  const touchEnd = app.slice(app.indexOf("addEventListener('touchend'"));
  assert.match(touchEnd.slice(0, 400), /pullRefresh\(\)/);
  // صفحة السجل بتعيد تحميل نفسها من غير ما تكسر الكاش
  assert.match(read('history.html'), /window\.iaPageRefresh = load/);
  assert.match(read('history.html'), /<script src="app\.js"><\/script>/);
});

/* ---------------- شيل سطر حالة Notifications ---------------- */

test('حالة: مفيش سطر «Notifications شغالة» لما تكون مفعّلة', () => {
  const push = read('push.js');
  const on = push.slice(push.indexOf("state === 'on'"));
  assert.match(on.slice(0, 500), /btn\.hidden = true/);
  assert.match(on.slice(0, 500), /note\.hidden = true/);
});

/* ---------------- الشريط بيفل ---------------- */

test('الشريط: بيقفل لوحده بعد شوية', () => {
  const app = read('app.js');
  assert.match(app, /var BANNER_MS = \d+/);
  const banner = app.slice(app.indexOf('function banner('));
  assert.ok(banner.slice(0, 5000).indexOf('bannerTimer = setTimeout(') > 0, 'banner never auto-closes');
  assert.match(banner.slice(0, 2000), /el\.remove\(\)/);
});

/* ---------------- Bitcoin في العرض ---------------- */

test('العرض: الشارت بيكبر وبياخد عرض الشاشة', () => {
  const btc = read('btc.html');
  assert.match(btc, /@media \(orientation: landscape\)/);
  const mq = btc.slice(btc.indexOf('@media (orientation: landscape)'));
  const body = mq.slice(0, mq.indexOf('}\n  }\n') + 6);
  assert.match(body, /main\{max-width:none/);
  assert.match(body, /#chart\{flex:1 1 0/, 'الشارت still بطول ثابت');
  assert.match(body, /grid-template-columns/, 'مفيش تقسيم للعرض');
});

test('العرض: مدى أوسع متاح في العرض', () => {
  const btc = read('btc.html');
  assert.match(btc, /'30d':\s*\{[^}]*okxLimit:\s*30/);
  assert.match(btc, /data-p="30d"/);
  assert.match(btc, /\.periods button\.wide\{display:none\}/, '30D لازم يكون مخفي في الطولي');
  assert.match(btc, /\.periods button\.wide\{display:block\}/, '30D لازم يبان في العرض');
});

test('العرض: نسخة الكاش اتغيّرت وgestures.js متخزّن', () => {
  const sw = read('sw.js');
  assert.match(sw, /var CACHE = 'daftar-v50'/);
  assert.match(sw, /'gestures\.js'/);
});

/* ---------------- مؤشر السحب لأسفل بيرجع لوضعه ---------------- */

test('مؤشر السحب: بيرجع لوضعه لو التحديث فشل أو اتساب', () => {
  const app = read('app.js');
  assert.match(app, /function resetPull\(/);
  assert.match(app, /function armPullWatchdog\(/);
  assert.match(app, /var PULL_MS = \d+/);
  const end = app.slice(app.indexOf("addEventListener('touchend'"));
  assert.match(end.slice(0, 500), /armPullWatchdog\(\)/, 'مفيش سقف أمان بعد ما يسيب');
  assert.match(end.slice(0, 500), /resetPull\(\)/, 'لما يسيب قبل الحد لازم يرجع');
  const cancel = app.slice(app.indexOf("addEventListener('touchcancel'"));
  assert.match(cancel.slice(0, 200), /resetPull\(\)/, 'touchcancel مش بيUndo المؤشر');
  // المؤشر بيتشال (أو يعلن «آخر نسخة») لما وعد الصفحة يخلص
  assert.match(app, /p\.then\(settle, settled\)/);
  assert.match(app, /var settled = function\(\)\{ refreshing = false; resetPull\(\); \}/);
  // ومفيش كلمة «تحديث» زرار على Home
  assert.doesNotMatch(read('index.html'), /id="upd"/);
});

test('مؤشر السحب: صفحة السجل بتUndo وعد عشان المؤشر يقفل بعدها', () => {
  const h = read('history.html');
  assert.match(h, /function load\(\)\{\n    if \(loading\) return Promise\.resolve\(false\);/);
  assert.match(h, /return fetch\(historyURL\(50\)/);
});
