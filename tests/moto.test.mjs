// فحوصات لعبة «وحش الطريق»: منطق الميل والسرعة والانحناء والمدى (دوال صافية)،
// + فحوصات ساكنة على الصفحة والملفات. التشغيل: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');

await import('../motocore.js');
const C = globalThis.iaMotoCore;
const html = read('game.html');
const js = read('game.js');
const sw = read('sw.js');
const version = JSON.parse(read('version.json'));
const app = read('app.js');

/* ---------------- الميل ---------------- */

test('ميل: المنطقة الميتة بتسيب التوجيه صفر', () => {
  assert.equal(C.tiltToSteer({ tilt: 0, neutral: 0 }), 0);
  assert.equal(C.tiltToSteer({ tilt: 2, neutral: 0 }), 0, 'جوه المنطقة الميتة');
  assert.equal(C.tiltToSteer({ tilt: -2, neutral: 0 }), 0);
});

test('ميل: بعد المنطقة الميتة التوجيه بيكبر بالتدريج', () => {
  const mid = C.tiltToSteer({ tilt: 10, neutral: 0 });
  assert.ok(mid > 0.2 && mid < 1, 'نص الميل مش توجيه كامل: ' + mid);
  assert.equal(C.tiltToSteer({ tilt: 18, neutral: 0 }), 1);
  assert.equal(C.tiltToSteer({ tilt: 60, neutral: 0 }), 1, 'أقصى من 18 لسه 1');
  assert.equal(C.tiltToSteer({ tilt: -18, neutral: 0 }), -1);
});

test('ميل: «اضبط» بيخلّي الميل الحالي هو المنتصف', () => {
  assert.equal(C.tiltToSteer({ tilt: 12, neutral: 12 }), 0);
  assert.ok(Math.abs(C.tiltToSteer({ tilt: 22, neutral: 12 }) - 0.484) < 0.01);
  assert.ok(Math.abs(C.tiltToSteer({ tilt: 2, neutral: 12 }) + 0.484) < 0.01, 'الميل للتاني بيبقى العكس');
});

test('ميل: الشاشة المقلوبة بتعكس الاتجاه', () => {
  assert.equal(C.tiltToSteer({ tilt: 10, neutral: 0, invert: true }), -C.tiltToSteer({ tilt: 10, neutral: 0 }));
});

test('ميل: محور الميل بيتغيّر مع اتجاه الشاشة', () => {
  assert.deepEqual(C.axisFor(0), { axis: 'gamma', invert: false });
  assert.deepEqual(C.axisFor(90), { axis: 'beta', invert: false });
  assert.deepEqual(C.axisFor(180), { axis: 'gamma', invert: true });
  assert.deepEqual(C.axisFor(-90), { axis: 'beta', invert: true });
  assert.deepEqual(C.axisFor(360), { axis: 'gamma', invert: false });
});

/* ---------------- السرعة والصعوبة ---------------- */

test('سرعة: بتبدأ 80 وتزيد وتقف عند 200', () => {
  assert.equal(C.speedAt(0), 80);
  assert.ok(C.speedAt(500) > C.speedAt(100));
  assert.equal(C.speedAt(999999), 200);
  assert.equal(C.speedAt(-50), 80, 'مسافة سالبة مش بتخبّط');
});

test('صعوبة: من 0 لـ1 على 3 كم وبتقف', () => {
  assert.equal(C.difficultyAt(0), 0);
  assert.equal(C.difficultyAt(1500), 0.5);
  assert.equal(C.difficultyAt(3000), 1);
  assert.equal(C.difficultyAt(9000), 1);
});

test('انحناء: ثابت في [-1, 1] ونفس الطريق كل مرة', () => {
  for (let s = 0; s < 5000; s += 37) {
    const k = C.curveAt(s);
    assert.ok(k >= -1 && k <= 1, 'انحناء بره الحدود عند ' + s + ': ' + k);
  }
  assert.equal(C.curveAt(1234), C.curveAt(1234));
});

test('مسافات: السرعة الأعلى بتوسّع المسافة، والصعوبة بتقرّبها', () => {
  assert.ok(C.spawnGapM(200, 0, 0.5) > C.spawnGapM(80, 0, 0.5));
  assert.ok(C.spawnGapM(200, 1, 0.5) < C.spawnGapM(200, 0, 0.5));
  assert.ok(C.spawnGapM(80, 0, 0) >= 24, 'مفيش مسافة أقل من 24 متر');
});

test('نوع: خصوم أكتر مع الصعوبة', () => {
  assert.equal(C.nextKind(0, 0.2), 'rival');
  assert.equal(C.nextKind(0, 0.9), 'car');
  assert.equal(C.nextKind(1, 0.5), 'rival');
});

/* ---------------- النقاط والمدى ---------------- */

test('نقاط: المسافة + 150 لكل خصم', () => {
  assert.equal(C.scoreOf(0, 0), 0);
  assert.equal(C.scoreOf(120.7, 0), 120);
  assert.equal(C.scoreOf(120, 2), 420);
});

test('لكمة: المدى محدود بالحارة والمسافة', () => {
  assert.equal(C.inPunchReach(0, 0.3, 3), true);
  assert.equal(C.inPunchReach(0, 0.9, 3), false, 'بعيد في الحارة');
  assert.equal(C.inPunchReach(0, 0.1, 20), false, 'قدامك أوي');
  assert.equal(C.inPunchReach(0, 0.1, -6), false, 'وراك أوي');
});

test('تصادم: أضيق من مدى اللكمة', () => {
  assert.equal(C.collides(0, 0.2, 1), true);
  assert.equal(C.collides(0, 0.2, 1.1), true);
  assert.equal(C.collides(0, 0.6, 1), false);
  assert.equal(C.collides(0, 0.1, 5), false);
});

test('رمل: بره حدود الطريق بس', () => {
  assert.equal(C.offRoad(0.99), false);
  assert.equal(C.offRoad(1.01), true);
  assert.equal(C.offRoad(-1.2), true);
});

/* ---------------- فحوصات ساكنة ---------------- */

test('صفحة اللعبة: motocore قبل game.js', () => {
  assert.ok(html.indexOf('motocore.js') > 0);
  assert.ok(html.indexOf('motocore.js') < html.indexOf('game.js'));
});

test('صفحة اللعبة: الميل بيطلب إذن من زرار، والرفض ليه كلام', () => {
  assert.match(js, /DeviceOrientationEvent\.requestPermission/);
  assert.match(js, /requestPermission\(\)/);
  assert.match(js, /granted/);
  assert.match(js, /الإذن مقفول للميل/);
  assert.match(html, /id="permBtn"/);
});

test('لعبة: الميل بيرجع بعد إعادة التحميل (iOS بيدي الإذن لكل تحميل)', () => {
  // ممنوع نفعّل الميل من غير requestPermission جوه ضغطة
  assert.doesNotMatch(js, /saved === 'granted'\)\s*enableTilt/, 'لسه بيفعّل الميل من غير طلب إذن جديد');
  // الليسنر بيتربط في كل تحميل، مش جوه enableTilt بس
  assert.match(js, /\n  attachOrient\(\);/, 'الليسنر مش بيتربط عند التحميل');
  // الطلب بيجي من ضغطة: زرار البدء واللمس في الشاشة
  assert.match(js, /armTilt\(\);\s*\/\//, 'ضغطة البدء مش بتنادي الإذن');
  assert.match(js, /function armTilt\(\) \{ if \(!tiltOn\) askTilt\(\); \}/);
  // لما الإذن يفشل، الزرار بيفضل ظاهر بكلام يوضّح
  assert.match(js, /الميل مش شغال — دوس تاني/);
});

test('صفحة اللعبة: الأسهم واللكمة و«اضبط» موجودين ومساحتهم 44', () => {
  for (const id of ['btnLeft', 'btnRight', 'btnPunch', 'btnCal']) {
    assert.match(html, new RegExp('id="' + id + '"'), 'ناقص: ' + id);
  }
  const ctl = html.slice(html.indexOf('.ctl-btn{'), html.indexOf('}', html.indexOf('.ctl-btn{')));
  assert.match(ctl, /min-height:44px/);
  const punch = html.slice(html.indexOf('.punch{'), html.indexOf('}', html.indexOf('.punch{')));
  assert.match(punch, /min-height:44px/);
  const mini = html.slice(html.indexOf('.mini{'), html.indexOf('}', html.indexOf('.mini{')));
  assert.match(mini, /min-height:44px/);
});

test('لعبة: مفيش صور أو ملفات من بره (بتشتغل أوفلاين)', () => {
  assert.doesNotMatch(js, /https?:\/\//, 'اللعبة بتطلب حاجة من النت');
  assert.doesNotMatch(html, /<img /, 'اللعبة بتستخدم صورة');
});

test('لعبة: الملفات في الكاش والنسخة متطابقة', () => {
  assert.match(sw, /'motocore\.js'/);
  assert.match(sw, /'game\.js'/);
  assert.match(sw, /var CACHE = 'daftar-v50'/);
  assert.match(app, /var BUILD = 'daftar-v50'/);
  assert.equal(version.cache, 'daftar-v50');
});

test('قلوب: التلاتة بيظهروا دايماً — المتبقي مليان واللي راح مفرّغ', () => {
  assert.match(js, /function paintHearts\(\)/);
  assert.match(js, /h-empty/);
  assert.match(html, /#hearts \.h-empty/);
  assert.doesNotMatch(js, /hearts > 0 \? new Array/, 'الشرطة القديمة لسه موجودة');
  assert.match(html, /#hearts span\{display:inline/, 'القلوب بترجع تحت بعض لأن .chip span بيعملها block');
});

test('لعبة: خطّاف الاختبار موجود ومش بيغيّر الواجهة', () => {
  assert.match(js, /window\.iaMoto = \{/);
  assert.match(js, /stats: function/);
});

test('لعبة: إيماءات التطبيق بتقف وقت اللعب', () => {
  assert.match(js, /window\.iaGameNoGestures = true/);
  assert.match(read('shell.js'), /if \(window\.iaGameNoGestures\)/);
  assert.match(read('app.js'), /if \(window\.iaGameNoGestures\)/);
});
