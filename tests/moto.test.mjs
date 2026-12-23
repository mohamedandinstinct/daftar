// فحوصات لعبة «Road Beast»: منطق الميل والسرعة والانحناء والمدى (دوال صافية)،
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
  assert.equal(C.tiltToSteer({ tilt: 60, neutral: 0 }), 1, 'أقصى من 18 still 1');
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

test('سرعة: بتبدأ 70 وتزيد وتقف عند 200 (v86: طلعة أهدى وتسلّق أسرع)', () => {
  assert.equal(C.speedAt(0), 70);
  assert.ok(C.speedAt(500) > C.speedAt(100));
  assert.equal(C.speedAt(999999), 200);
  assert.equal(C.speedAt(-50), 70, 'مسافة سالبة مش بتخبّط');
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
  assert.match(js, /Tilt permission is off/);
  assert.match(html, /id="permBtn"/);
});

test('صفحة اللعبة: الأسهم واللكمة و«اضبط» موجودين ومساحتهم 44', () => {
  for (const id of ['stick', 'stickKnob', 'actionPad', 'btnCal']) {
    assert.match(html, new RegExp('id="' + id + '"'), 'ناقص: ' + id);
  }
  for (const act of ['punch-l', 'punch-r', 'kick-l', 'kick-r']) {
    assert.match(html, new RegExp('data-act="' + act + '"'), 'ناقص: ' + act);
  }
  assert.match(html, /\.ctl-btn\{[^}]*min-height:44px/s, 'الأسهم أصغر من 44');
  assert.match(html, /\.azone\{[^}]*min-height:44px/s, 'مناطق الضرب أصغر من 44');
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
  assert.match(sw, /var CACHE = 'daftar-v89'/);
  assert.match(app, /var BUILD = 'daftar-v89'/);
  assert.equal(version.cache, 'daftar-v89');
});

test('قلوب: التلاتة بيظهروا دايماً — المتبقي مليان واللي راح مفرّغ', () => {
  assert.match(js, /function paintHearts\(\)/);
  assert.match(js, /h-empty/);
  assert.match(html, /#hearts \.h-empty/);
  assert.doesNotMatch(js, /hearts > 0 \? new Array/, 'الشرطة القديمة still موجودة');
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

test('فيزيق: الميل بيرجع لصفر وبيعمل تأخير', () => {
  const C = globalThis.iaMotoCore;
  let st = { lean: 0, vel: 0 };
  for (let i = 0; i < 60; i++) st = C.leanStep(st.lean, st.vel, 1, 1 / 60, 170, 16);
  assert.ok(st.lean > 0.85, 'الميل ما وصلش للتوجيه الكامل');
  let back = st;
  for (let i = 0; i < 60; i++) back = C.leanStep(back.lean, back.vel, 0, 1 / 60, 170, 16);
  assert.ok(Math.abs(back.lean) < 0.05, 'الميل مش بيرجع لصفر');
});

test('فيزيق: السرعة بتقرب من السقف، والفرملة أسرع من التسارع', () => {
  const C = globalThis.iaMotoCore;
  let v = 80;
  for (let i = 0; i < 300; i++) v = C.stepSpeed(v, 1 / 60, { target: 200, accel: 1 });
  assert.ok(v > 190 && v <= 200.001, 'السرعة مش بتقرب من السقف: ' + v);
  let braked = 200;
  for (let i = 0; i < 30; i++) braked = C.stepSpeed(braked, 1 / 60, { target: 200, accel: 0, brake: 1 });
  assert.ok(braked < 120, 'الفرملة ضعيفة: ' + braked);
  let sand = 200;
  for (let i = 0; i < 180; i++) sand = C.stepSpeed(sand, 1 / 60, { target: 200, accel: 1, off: true });
  assert.ok(sand <= 200 * 0.45 + 1, 'الرمل مش بيبطّأ: ' + sand);
});

test('فيزيق: قوة اللفة بتزيد مع مربع السرعة، والاصطدام مابيزودش السرعة', () => {
  const C = globalThis.iaMotoCore;
  const a = C.curvePush(1, 100), b = C.curvePush(1, 200);
  assert.ok(Math.abs(b / a - 4) < 0.01, 'الطرد المركزي مش تربيعي');
  assert.ok(C.curvePush(-1, 150) < 0, 'الإشارة غلط');
  const im = C.impact(180, 0.4, true);
  assert.ok(im.loss > 0 && im.loss <= 180, 'فقد السرعة مش منطقي');
  assert.ok(C.impact(180, 0.4, true).loss > C.impact(180, 0.4, false).loss, 'الصدام الأمامي أخف من الجانبي');
});

test('فيزيق: الطريق بتلال ناعمة وميلها محدود', () => {
  const C = globalThis.iaMotoCore;
  for (let s = 0; s < 5000; s += 37) {
    assert.ok(Math.abs(C.hillAt(s + 0.5) - C.hillAt(s)) < 0.3, 'التلال فيها قفزة');
    assert.ok(Math.abs(C.gradeAt(s)) <= 1, 'الميل بره المدى');
  }
});

test('تصادم على مقاس الرسمة: سيدان 1.92م — اللمس بيوقع و6 سم بعيد بيعدي', () => {
  const C = globalThis.iaMotoCore;
  const halfW = (1.92 + 0.55) / 2;                 // 1.235 م من نص البايك لحد العربية
  const lane = (m) => m / C.ROAD_HALF_M;           // متر → وحدة حارة
  assert.ok(C.hits(0, lane(halfW - 0.01), 0, 'sedan'), 'لمس العربية لازم يوقع');
  assert.ok(!C.hits(0, lane(halfW + 0.06), 0, 'sedan'), '6 سم بعيد لازم يعدي');
  const halfL = (4.4 + 1.9) / 2;
  assert.ok(C.hits(0, 0, halfL - 0.01, 'sedan'), 'قريب في الطول = تصادم');
  assert.ok(!C.hits(0, 0, halfL + 0.06, 'sedan'), 'بعيد في الطول = مفيش تصادم');
});

test('تصادم على مقاس الرسمة: التريللا أعرض من السيدان', () => {
  const C = globalThis.iaMotoCore;
  const lane = (m) => m / C.ROAD_HALF_M;
  // 1.45م: السيدان (حد 1.235) بيعدي، التريللا (حد 1.625) بتوقع
  assert.ok(!C.hits(0, lane(1.45), 0, 'sedan'));
  assert.ok(C.hits(0, lane(1.45), 0, 'truck'));
  assert.ok(C.dimsOf('truck').w > C.dimsOf('sedan').w);
  assert.ok(C.dimsOf('nope').w === C.dimsOf('sedan').w, 'نوع مش معروف = سيدان');
});

test('لعبة: اللكمتين ظاهرين دايماً، والوقفة والخروج موجودين', () => {
  assert.doesNotMatch(html, /id="btnPunchL"[^>]*hidden/, 'لكمة الشمال بتختفي');
  assert.doesNotMatch(html, /id="btnPunchR"[^>]*hidden/, 'لكمة اليمين بتختفي');
  assert.match(html, /id="btnPause"/);
  assert.match(html, /id="ovExit"[^>]*href="\.\/"/);
  assert.match(js, /classList\.toggle\('ready'/, 'اللكمة ملهاش حالة ظهور');
  assert.match(js, /if \(state !== 'playing' && state !== 'crash'\) return;/, 'الوقفة مش بتشتغل وسط الوقعة');
});

test('لعبة: جويستيك وAction Pad بدل الأزرار الستة، وسحب لتحت بيوقف', () => {
  assert.doesNotMatch(html, /id="btnGas"/, 'زرار البنزين لسه موجود');
  assert.doesNotMatch(html, /id="btnLeft"/, 'سهم الشمال لسه موجود');
  assert.match(html, /class="stick" id="stick"/);
  assert.match(html, /class="actionpad" id="actionPad"/);
  assert.match(html, /\.azone\{[^}]*min-height:44px/s, 'مناطق الضرب أصغر من 44');
  assert.match(js, /accel: 0\.55 \+ 0\.45 \* gas/, 'البنزين مش تناظري في الفيزيق');
  assert.match(js, /brake: brk,/, 'الفرملة مش تناظرية في الفيزيق');
  assert.match(js, /target: targetKmh \* \(0\.62 \+ 0\.38 \* gas\)/, 'السقف مش تابع لقوة البنزين');
  assert.match(js, /actFromZone/);
  assert.match(js, /dy > 70 && Math\.abs\(dy\) > Math\.abs\(dx\) \* 1\.6/, 'سحب الوقفة مش موجود');
});

test('v70: كاميرا أهدى + باد مش لازق + جويستيك فلوتينج', () => {
  /* v74: الحد الأدنى نزل من 96 لـ78 عشان الراكب يحافظ على نفس النسبة في العرضي */
  assert.match(js, /var h = C\.clamp\(H \* 0\.21, 78, 168\)/, 'حجم الراكب مش 21% من الكانفس');
  assert.match(js, /var LIFT = 90/, 'الراكب مش مرفوع عن الدايرتين');
  assert.match(html, /\.actionpad\{right:32px\}/, 'الباد لسه لازق في الطرف');
  assert.match(js, /function stickPlaceAt\(/, 'مفيش مكان اللمس للجويستيك');
  assert.match(js, /stickHideT = setTimeout\(stickGoHome, 600\)/, 'الجويستيك مش بيرجع لزاويه');
  assert.match(html, /\.stick\.live\{opacity:1\}/, 'الجويستيك مش بيبان لما يتلمس');
});

test('فيزيق: الجويستيك بيحوّل الإزاحة لبنزين/فرامل/توجيه', () => {
  const C = globalThis.iaMotoCore;
  const idle = C.stickToDrive(0, 0, { max: 40, dead: 10 });
  assert.deepEqual(idle, { throttle: 0, brake: 0, steer: 0 }, 'المنطقة الميتة مش شغالة');
  const gas = C.stickToDrive(0, -40, { max: 40, dead: 10 });
  assert.ok(gas.throttle > 0.95 && gas.brake === 0, 'فوق مش بنزين كامل');
  const brk = C.stickToDrive(0, 40, { max: 40, dead: 10 });
  assert.ok(brk.brake > 0.95 && brk.throttle === 0, 'تحت مش فرامل كاملة');
  const right = C.stickToDrive(40, 0, { max: 40, dead: 10 });
  assert.ok(right.steer > 0.9, 'يمين مش توجيه يمين');
  const diag = C.stickToDrive(28, -28, { max: 40, dead: 10 });
  assert.ok(diag.throttle > 0.5 && diag.steer > 0.5, 'الميل القطري مش شغال');
});

test('Action Pad: أربع مناطق، وكل واحدة فعلها', () => {
  const C = globalThis.iaMotoCore;
  assert.equal(C.padZone(0, -30), 'punch-r');
  assert.equal(C.padZone(0, 30), 'kick-r');
  assert.equal(C.padZone(-30, -30), 'punch-l');
  assert.equal(C.padZone(-30, 30), 'kick-l');
  assert.equal(C.padZone(2, 3), 'none');
});

test('الضربة بتمشي في ناحيتك أو على الخصم اللي عدّاك في النص', () => {
  const C = globalThis.iaMotoCore;
  assert.ok(C.strikeHitsSide(0, 0.4, 1), 'يمين على خصم يمين');
  assert.ok(!C.strikeHitsSide(0, 0.4, -1), 'شمال على خصم يمين لازم تفوت');
  assert.ok(C.strikeHitsSide(0, 0.0, 1), 'الخصم اللي في النص ينضرب من اليمين');
  assert.ok(C.strikeHitsSide(0, 0.0, -1), 'الخصم اللي في النص ينضرب من الشمال');
  assert.ok(C.strikeHitsSide(0, 0.4, 0), 'الضربة التلقائية بتاخد أي ناحية');
});

test('الرفس: مدى أقصر من اللكمة', () => {
  const C = globalThis.iaMotoCore;
  assert.ok(C.inKickReach(0, 0.2, 3.0));
  assert.ok(!C.inKickReach(0, 0.2, 6.0), 'الرفس بيوصل لمسافة اللكمة');
  assert.ok(C.inPunchReach(0, 0.2, 6.0), 'اللكمة مداها قصير');
});

test('جهة اللكمة: شمال ويمين وفوقه بالظبط', () => {
  const C = globalThis.iaMotoCore;
  assert.equal(C.sideOf(0, -0.3), -1);
  assert.equal(C.sideOf(0, 0.3), 1);
  assert.equal(C.sideOf(0, 0.005), 0);
});

test('الميل شغال = الأسهم بتختفي، ومقفول = بتظهر، والخيار جوه الكالبريت', () => {
  assert.match(html, /id="btnTiltToggle"/);
  assert.match(html, /class="actionpad" id="actionPad"/);
  assert.match(js, /var useTilt = tiltEnabled && tiltOn;/);
  assert.match(js, /if \(!useTilt\) touchSteer = 0;/);
  assert.match(js, /TILT_ON_KEY/);
  assert.match(js, /if \(!tiltEnabled\) return;/, 'الميل المقفول لسه بيحرّك الدراجة');
  assert.match(js, /if \(tiltEnabled && !tiltOn\) askTilt\(\);/, 'مفيش طريقة ترجّع الميل لو قفله');
});

test('ثلاث حالات للميل بلابل واضحة', () => {
  assert.match(js, /!tiltEnabled \? 'Tilt: off'/, 'حالة الميل المقفول مش واضحة');
  assert.match(js, /tiltOn \? 'Tilt: on' : 'Tilt: tap to allow'/, 'حالة «مفتوح بس الإذن ناقص» مش متسمّية');
  assert.match(js, /btnCal\.hidden = false/, 'الكالبريت مش ظاهر لما الميل شغال');
});
