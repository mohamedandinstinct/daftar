// فحوصات التحديث: قرار السحب، فحص النسخة قبل مسح الكاش، حالات المؤشر السبعة،
// وطريق التحديث اللي مش محتاج إيماءة. التشغيل: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');

await import('../refresh.js');
const { pull, isNewer, cause, reduce, THRESH, causes } = globalThis.iaRefreshCore;

const app = read('app.js');
const sw = read('sw.js');
const shell = read('shell.js');
const version = JSON.parse(read('version.json'));

/* ---------------- قرار السحب (دالة صافية) ---------------- */

test('سحب: من أول الصفحة ولفوق = تحديث', () => {
  assert.equal(pull({ dy: 10, atTop: true }), 'pulling');
  assert.equal(pull({ dy: THRESH, atTop: true }), 'ready');
  assert.equal(pull({ dy: THRESH + 40, atTop: true }), 'ready');
});

test('سحب: مش من أول الصفحة = مفيش تحديث', () => {
  assert.equal(pull({ dy: 200, atTop: false }), 'ignore');
});

test('سحب: اللمسة جوه حاجة بتسكرول مش بتسحب الصفحة', () => {
  assert.equal(pull({ dy: 200, atTop: true, inScroller: true }), 'ignore');
});

test('سحب: لفوق أو من غير حركة = مفيش حاجة', () => {
  assert.equal(pull({ dy: 0, atTop: true }), 'none');
  assert.equal(pull({ dy: -60, atTop: true }), 'none');
});

/* ---------------- مقارنة النسخة ---------------- */

test('نسخة: السيرفر مختلف عن الشغال = فيه جديد', () => {
  assert.equal(isNewer('daftar-v36', 'daftar-v37'), true);
  assert.equal(isNewer('daftar-v36', 'daftar-v36'), false);
  assert.equal(isNewer('daftar-v36', ''), false, 'رد فاضي مش «فيه جديد»');
});

test('نسخة: version.json وsw.js وapp.js على نفس الرقم', () => {
  assert.match(sw, /var CACHE = 'daftar-v48'/);
  assert.match(app, /var BUILD = 'daftar-v48'/);
  assert.equal(version.cache, 'daftar-v48');
});

/* ---------------- السبب الحقيقي للفشل ---------------- */

test('سبب: النت واقف مش زي السيرفر مش بيرد', () => {
  assert.match(cause('offline'), /نت/);
  assert.match(cause('timeout'), /السيرفر/);
  assert.notEqual(cause('offline'), cause('timeout'));
  const seen = new Set(causes.map(cause));
  assert.equal(seen.size, causes.length, 'سببين بنفس الكلام = الفرق مش واضح');
  assert.equal(cause('حاجة غريبة'), cause('unknown'));
});

/* ---------------- حالات المؤشر ---------------- */

test('حالة: working → ok / current / fail → idle', () => {
  assert.equal(reduce('idle', { type: 'start' }), 'working');
  assert.equal(reduce('working', { type: 'newer' }), 'ok');
  assert.equal(reduce('working', { type: 'same' }), 'current');
  assert.equal(reduce('working', { type: 'error' }), 'fail');
  assert.equal(reduce('fail', { type: 'rest' }), 'idle');
});

test('حالة: النصوص مختلفة والشكل مختلف بالأيقونة مش باللون', () => {
  assert.match(app, /بحدّث…/);
  assert.match(app, /اتحدّث/);
  assert.match(app, /إنت على آخر نسخة/);
  assert.match(app, /معرفناش نحدّث، النسخة اللي معاك شغالة/);
  assert.match(app, /ia-spin/, 'مفيش سبينر في حالة الشغل');
  assert.match(app, /✓/, 'مفيش علامة نجاح');
  assert.match(app, /⚠/, 'مفيش علامة فشل');
});

test('حالة: مفيش لون بيفرّق — المؤشر ليه لون واحد لكل الحالات', () => {
  // مفيش ستايل بيتغيّر بلون حسب الحالة (زي ok/fail)
  assert.doesNotMatch(app, /pill\.style\.(background|borderColor|color)\s*=/);
  assert.doesNotMatch(app, /p\.style\.(background|borderColor|color)\s*=/);
});

/* ---------------- التيمايت ---------------- */

test('وقت: سقف «بحدّث…» 8 ثواني وبعده فشل', () => {
  assert.match(app, /var PULL_MS = 8000/);
  const wd = app.slice(app.indexOf('function armPullWatchdog('));
  assert.match(wd.slice(0, 500), /fail\(\{ kind: 'timeout' \}\)/);
});

test('وقت: «اتحدّث» بين 1.5 و2 ثانية قبل إعادة التحميل', () => {
  const m = app.match(/var OK_MS = (\d+)/);
  assert.ok(m, 'مفيش OK_MS');
  const ms = Number(m[1]);
  assert.ok(ms >= 1500 && ms <= 2000, 'OK_MS لازم 1500–2000: ' + ms);
  const ok = app.slice(app.indexOf('function ok('));
  assert.match(ok.slice(0, 500), /setTimeout\(forceUpdate, OK_MS\)/);
});

test('وقت: الفشل 5 ثواني والمؤشر يرجع لوضعه', () => {
  assert.match(app, /var FAIL_MS = 5000/);
  const fail = app.slice(app.indexOf('function fail('));
  assert.match(fail.slice(0, 900), /setTimeout\(/);
  assert.match(fail.slice(0, 900), /FAIL_MS/);
});

test('وقت: الإلغاء صامت وبيرجع في 150–200 مللي', () => {
  assert.match(app, /transition:transform \.18s ease,opacity \.18s ease/, 'حركة المؤشر مش 180 مللي');
  assert.match(app, /hdr\.style\.transition = 'transform \.18s ease'/);
  const reset = app.slice(app.indexOf('function resetPull('));
  assert.doesNotMatch(reset.slice(0, 400), /announce\(/, 'الإلغاء لازم يبقى صامت');
});

/* ---------------- مسح الكاش بعد التأكد بس ---------------- */

test('أمان: بنسأل السيرفر الأول (version.json بـno-store) قبل أي مسح', () => {
  assert.match(app, /var VERSION_URL = 'version\.json'/);
  assert.match(app, /fetch\(VERSION_URL \+ '\?t=' \+ Date\.now\(\), \{/);
  assert.match(app, /cache: 'no-store'/);
  // forceUpdate بيتنادى من فرع «فيه نسخة جديدة» بس
  const refresh = app.slice(app.indexOf('function refresh('), app.indexOf('window.iaRefreshNow'));
  assert.match(refresh, /if \(!quiet\) \{ ok\(\); return; \}/);
  assert.match(refresh, /فيه نسخة جديدة، بنعيد التحميل/);
  assert.match(app, /setTimeout\(forceUpdate, OK_MS\)/, 'مسار الضغط');
  assert.equal((app.match(/setTimeout\(forceUpdate/g) || []).length, 2,
    'forceUpdate: مسار الضغط ومسار الفحص التلقائي بس');
});

test('أمان: مفيش إلغاء لتسجيل الـservice worker (اشتراك الإشعارات)', () => {
  assert.doesNotMatch(app, /\.unregister\(/, 'إلغاء التسجيل ممكن يضيّع اشتراك الإشعارات');
  assert.doesNotMatch(app, /\.unregister\(/, 'unregister لسه موجود');
});

test('أمان: لو الفحص فشل مفيش حاجة بتتمسح', () => {
  const failBranch = app.slice(app.indexOf('}, function(err){'), app.indexOf('function pullRefresh('));
  assert.match(failBranch.slice(0, 200), /fail\(err\)/);
  assert.doesNotMatch(failBranch.slice(0, 200), /caches\.delete/);
});

test('أمان: sw.js بيجيب version.json من الشبكة مش من الكاش', () => {
  const fetchHandler = sw.slice(sw.indexOf("addEventListener('fetch'"));
  assert.match(fetchHandler.slice(0, 700), /version\.json/);
  assert.match(fetchHandler.slice(0, 700), /cache: 'no-store'/);
  assert.match(sw, /'version\.json'/, 'version.json مش في قايمة الكاش');
});

/* ---------------- منطقة الإعلان ---------------- */

test('إعلان: role=status منفصلة، والمؤشر aria-hidden', () => {
  assert.match(app, /el\.setAttribute\('role', 'status'\)/);
  assert.match(app, /el\.setAttribute\('aria-live', 'polite'\)/);
  assert.match(app, /el\.setAttribute\('aria-atomic', 'true'\)/);
  assert.match(app, /pill\.setAttribute\('aria-hidden', 'true'\)/);
  assert.match(app, /announce\('بحدّث…'\)/);
  assert.match(app, /announce\('إنت على آخر نسخة'\)/);
  assert.match(app, /announce\('معرفناش نحدّث، النسخة اللي معاك شغالة\. ' \+ why\)/);
});

/* ---------------- أسباب فشل السحب على الآيفون ---------------- */

test('iOS: touchmove بـpassive:false وبيلغي سحب النظام', () => {
  const move = app.slice(app.indexOf("addEventListener('touchmove'"));
  assert.match(move.slice(0, 900), /e\.preventDefault\(\)/);
  assert.match(move.slice(0, 1200), /\}, \{ passive: false \}\)/);
});

test('iOS: السحب بيتحسب حتى لو scrollY كسر عشري', () => {
  const atTop = app.slice(app.indexOf('function atTop('));
  assert.match(atTop.slice(0, 200), /<= 1/, 'atTop لسه بيرفض أي كسر');
});

test('iOS: اللمسة جوه سكرولر مش بتشغّل تحديث الصفحة', () => {
  assert.match(app, /function inScroller\(/);
  const start = app.slice(app.indexOf("addEventListener('touchstart'"));
  assert.match(start.slice(0, 400), /inScroller\(e\.target\)/);
});

test('iOS: سحب النظام (pull-to-refresh) مقفول على html', () => {
  for (const f of ['index.html', 'notes.html', 'btc.html', 'history.html', 'game.html']) {
    const src = read(f);
    const html = src.slice(src.indexOf('html{'), src.indexOf('}', src.indexOf('html{')));
    assert.match(html, /overscroll-behavior-y:none/, f + ': سحب Safari لسه شغال');
  }
});

test('iOS: الإيماءة متسجّلة على كل الصفحات (game كمان)', () => {
  for (const f of ['index.html', 'notes.html', 'btc.html', 'history.html', 'game.html']) {
    const src = read(f);
    const r = src.indexOf('refresh.js');
    const a = src.indexOf('app.js');
    assert.ok(r > 0, f + ' مش بيحمّل refresh.js');
    assert.ok(r < a, f + ': refresh.js لازم يتحمّل قبل app.js');
  }
});

test('iOS: فحص التحديث بيمشي مع الرجوع للتطبيق مش بس أول تحميل', () => {
  assert.match(app, /addEventListener\('visibilitychange'/);
  assert.match(app, /addEventListener\('pageshow'/);
  assert.match(app, /addEventListener\('focus', checkUpdate\)/);
});

/* ---------------- طريق التحديث من غير إيماءة ---------------- */

test('بديل: زرار «حدّث التطبيق» في الدرج وفي لوحة الاختيارات', () => {
  assert.match(shell, /data-refresh="1"/);
  assert.match(shell, /حدّث التطبيق/);
  assert.match(shell, /function runRefresh\(/);
  assert.match(shell, /window\.iaRefreshNow/);
  assert.match(shell, /closest\('\[data-refresh\]'\)/);
  // الزرار مساحته 44
  const css = shell.slice(shell.indexOf("'#iaPanel .ia-refresh{"));
  assert.match(css.slice(0, 400), /min-height:44px/);
  // وفي اللوحة كمان
  const build = shell.slice(shell.indexOf('function buildSheet('));
  assert.match(build.slice(0, 1600), /refBtn/);
});

test('بديل: لو app.js مش موجود، الزرار بيعيد التحميل برضه', () => {
  const run = shell.slice(shell.indexOf('function runRefresh('));
  assert.match(run.slice(0, 300), /location\.replace\(location\.pathname/);
});

test('نجاح: بعد إعادة التحميل «إنت على آخر نسخة» مرة واحدة', () => {
  assert.match(app, /var JUST_KEY = 'ia\.just\.refreshed'/);
  assert.match(app, /sessionStorage\.setItem\(JUST_KEY, '1'\)/);
  const boot = app.slice(app.indexOf('var justRefreshed = false;'));
  assert.match(boot.slice(0, 400), /removeItem\(JUST_KEY\)/, 'العلم لازم يتشال عشان تبان مرة واحدة');
  assert.match(boot.slice(0, 400), /announce\('التطبيق اتحدّث'\)/);
});
