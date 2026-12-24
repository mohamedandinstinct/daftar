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

test('إيماءة: من الشمال لليمين = Back جوه أي ميزة، ومفيش حاجة من Home', () => {
  assert.equal(swipe({ dx: 120, isHome: false }), 'back');
  assert.equal(swipe({ dx: 120, isHome: true }), 'none');
});

test('إيماءة: من الشمال لليمين بيقفل الدرج ولوحة الاختيارات', () => {
  assert.equal(swipe({ dx: 120, panelOpen: true }), 'close-panel');
  assert.equal(swipe({ dx: 120, sheetOpen: true }), 'close-sheet');
  assert.equal(swipe({ dx: 120, sheetOpen: true, panelOpen: true }), 'close-sheet');
});

test('إيماءة: من اليمين للشمال بيفتح درج الإشعارات، ومش بيعمل حاجة لو حاجة مفتوحة', () => {
  assert.equal(swipe({ dx: -120 }), 'open-panel');
  assert.equal(swipe({ dx: -120, isHome: true }), 'open-panel');
  assert.equal(swipe({ dx: -120, panelOpen: true }), 'none');
  assert.equal(swipe({ dx: -120, sheetOpen: true }), 'none');
  assert.equal(swipe({ dx: -120, viewerOpen: true }), 'none');
});

test('إيماءة: مش إيماءة لو قصيرة أو رأسية أو بطيئة', () => {
  assert.equal(swipe({ dx: MIN - 1, panelOpen: true }), 'none');
  assert.equal(swipe({ dx: 100, dy: 90, panelOpen: true }), 'none');
  assert.equal(swipe({ dx: 120, ms: MAX_MS + 1, panelOpen: true }), 'none');
});

test('درج: مساحة فوق للنوتش، والقائمة بتبدأ من الأول، و«Go to» جوه الدرج', () => {
  const shell = read('shell.js');
  assert.match(shell, /max\(env\(safe-area-inset-top\), 52px\)/, 'الدرج لسه بيعتمد على env لوحده');
  assert.match(shell, /list\.scrollTop = 0/, 'القائمة مش بترجع لأولها لما الدرج يفتح');
  assert.match(shell, /data-goto/, 'مفيش طريق للوحة الاختيارات بعد ما الإيماءة اتغيّرت');
});

test('أفقي: التايلز مربعات جنب بعض في جريد على أي عرض', () => {
  const index = read('index.html');
  const rule = index.slice(index.indexOf('@media (orientation: landscape){'));
  assert.ok(rule.length > 0, 'مفيش قاعدة للأفقي');
  const block = rule.slice(0, 600);
  assert.match(block, /\.tiles\{display:grid;grid-template-columns:repeat\(3/, 'التايلز مش جريد 3 أعمدة');
  assert.match(block, /\.tile\{aspect-ratio:1/, 'التايلز مش مربعات');
});

/* ---------------- shell.js: السحب بيوصل للدرج واللوحة ---------------- */

test('shell: الدرج مش مستثنى من الإيماءة (عشان اليمين يقفله)', () => {
  const shell = read('shell.js');
  const skip = shell.slice(shell.indexOf('function skipTarget('), shell.indexOf('function isHome('));
  assert.doesNotMatch(skip, /#iaPanel/, 'الدرج still مستثنى فالسحب جواه مش بيتشاف');
  assert.match(skip, /#chart/, 'الشارت لازم يفضل مستثنى');
  assert.match(shell, /iaGestures/);
});

test('shell: لوحة الاختيارات فيها الميزات و«Notifications & tools»', () => {
  const shell = read('shell.js');
  assert.match(shell, /id = 'iaSheet'/);
  for (const name of ['Notes', 'Road Beast', 'Crypto', 'السجل', 'Home', 'Notifications & tools']) {
    assert.match(shell, new RegExp(name), 'لوحة الاختيارات ناقصة: ' + name);
  }
  assert.match(shell, /notes\.html/);
  assert.match(shell, /crypto\.html/);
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
  for (const f of ['index.html', 'notes.html', 'crypto.html', 'game.html', 'history.html']) {
    const src = read(f);
    const g = src.indexOf('gestures.js');
    const sh = src.indexOf('shell.js');
    assert.ok(g > 0, f + ' مش بيحمّل gestures.js');
    assert.ok(g < sh, f + ': gestures.js لازم يتحمّل قبل shell.js');
  }
});

/* ---------------- شيل زرار «تحديث» ---------------- */

test('تحديث: الزرار اتشال من كل الصفحات', () => {
  for (const f of ['index.html', 'notes.html', 'crypto.html', 'history.html']) {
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
  const cr = read('crypto.html');
  assert.match(cr, /@media \(orientation: landscape\)/);
  const mq = cr.slice(cr.indexOf('@media (orientation: landscape)'));
  const body = mq.slice(0, mq.indexOf('}\n  }\n') + 6);
  assert.match(body, /main\{max-width:none/);
  assert.match(body, /#chart\{height:calc\(100vh/, 'الشارت مش بيكبر في العرض');
  assert.match(body, /grid-template-columns/, 'مفيش تقسيم للعرض');
});

test('العرض: الفترات بتتحفظ وبتتضاف من غير حد', () => {
  const cr = read('crypto.html');
  assert.match(cr, /localStorage\.setItem\(STORE/, 'الفترات مش بتتحفظ');
  assert.match(cr, /localStorage\.getItem\(STORE/, 'الفترات مش بتتقري');
  assert.match(cr, /periods\.push\(/, 'زرار الإضافة مش بيضيف فترة');
  assert.doesNotMatch(cr, /periods\.length\s*>=?\s*\d+\s*\)\s*\{?\s*return/, 'فيه حد لعدد الفترات');
});

test('العرض: نسخة الكاش اتغيّرت وgestures.js متخزّن', () => {
  const sw = read('sw.js');
  assert.match(sw, /var CACHE = 'daftar-v89'/);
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
  assert.match(cancel.slice(0, 400), /resetPull\(\)/, 'touchcancel مش بيUndo المؤشر');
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

test('درج: السحب ناحية الشمال جواه بيرجع القرار لإيماءة الصفحة (رجوع/اقفل)', () => {
  const shell = read('shell.js');
  const end = shell.slice(shell.indexOf("panel.addEventListener('touchend'"));
  assert.match(end.slice(0, 700), /dragDx < 0/, 'سحب الدرج شمال مش متعامل معاه');
  assert.match(end.slice(0, 700), /dragHandled = false/, 'القرار مش راجع لإيماءة الصفحة');
});

/* ---------------- لغة التواريخ والوقت ---------------- */

test('كل تاريخ/وقت في الواجهة بلوكيل إنجليزي ثابت، مهما كان لوكيل الجهاز', () => {
  const files = ['app.js', 'shell.js', 'notes.html', 'crypto.html', 'history.html', 'index.html',
                 'recorder.js', 'backup.js', 'refresh.js', 'push.js', 'net.js', 'undo.js'];
  for (const f of files) {
    const src = read(f);
    assert.doesNotMatch(src, /'ar-EG'|"ar-EG"|'ar'|"ar"/, f + ': لسه فيه لوكيل عربي في تنسيق');
    const calls = src.match(/toLocale[A-Za-z]*\([^)]*\)/g) || [];
    for (const c of calls) {
      assert.match(c, /^toLocale[A-Za-z]*\(\s*'en-(GB|US)'/, f + ': تنسيق من غير لوكيل إنجليزي ثابت: ' + c);
    }
  }
  const out = new Date(Date.UTC(2026, 11, 22, 21, 26))
    .toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  assert.doesNotMatch(out, /[\u0600-\u06FF]/, 'التاريخ طلع فيه حروف عربي: ' + out);
  assert.match(out, /December/, 'التاريخ مش إنجليزي: ' + out);
});

/* ---------------- ترتيب الملاحظات بعد الاستيراد ---------------- */

test('الاستيراد بيرجّع الملاحظات بنفس ترتيبها، مش مقلوب', () => {
  const notes = read('notes.html');
  assert.match(notes, /function mergeNewestFirst\(/, 'مفيش دمج بيحافظ على الترتيب');
  const imp = notes.slice(notes.indexOf('function importData('), notes.indexOf('function importFile('));
  assert.doesNotMatch(imp, /notes\.unshift\(/, 'الاستيراد لسه بيقلب الترتيب بـ unshift');
  assert.match(imp, /incoming\.push\(/, 'الملاحظات المستوردة مش بتتجمع في ترتيبها');
  assert.match(imp, /mergeNewestFirst\(notes, incoming\)/, 'الدمج مش بيستخدم الترتيب المحفوظ');
});

/* ---------------- السحب لتحت: لوحة الإشعارات ولا فحص ---------------- */

test('سحب لتحت: بيعمل فحص تحديث بس، ومش بيفتح الإشعارات', () => {
  const app = read('app.js');
  assert.doesNotMatch(app, /openPanelFromPull/, 'السحب لتحت لسه بيفتح لوحة الإشعارات');
  assert.match(app, /var HOLD_MS = \d+/, 'مفيش تمييز بالمدة');
  assert.match(app, /function armHold\(/, 'المسك مش بيتحسب');
  assert.match(app, /Pull down to check for updates/, 'نص المؤشر لسه بيقول إن الشد بيفتح الإشعارات');
  const end = app.slice(app.indexOf("addEventListener('touchend'"));
  assert.match(end.slice(0, 600), /pullRefresh\(\)/, 'السحب لتحت مش بيعمل فحص');
  assert.match(end.slice(0, 600), /wantRefresh \|\| d >= REFRESH_THRESH/, 'الفحص مش متمايز');
  assert.doesNotMatch(end.slice(0, 600), /openPanel/, 'touchend لسه بينده فتح الدرج');
});

/* ---------------- مكان الجرس ---------------- */

test('الجرس جوه هيدر الصفحة، مش طاير فوق المحتوى', () => {
  const shell = read('shell.js');
  assert.match(shell, /function mountBell\(/, 'الجرس مش بيركب في الهيدر');
  assert.match(shell, /header\.page-head/, 'مش بيدوّر على هيدر الصفحة');
  assert.match(shell, /header\.brand/, 'مش بيدوّر على هيدر الرئيسية');
  const base = shell.slice(shell.indexOf("'#iaBell{"), shell.indexOf("'#iaBell.ia-bell-brand{"));
  assert.ok(base.length > 0, 'ستايل الجرس مش موجود');
  assert.doesNotMatch(base, /position:fixed/, 'الجرس لسه ثابت فوق المحتوى');
  assert.match(base, /margin-inline-start:auto/, 'الجرس مش متدفع لآخر صف الهيدر');
});
