// فحوصات مختبر الاستراتيجية: الملفات، الودجت، والشارت الواحد (v80: من غير مقارنة ولا مثلثات)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');

test('المختبر: الملفات موجودة ومتحمّلة ومتخزنة', () => {
  const btc = read('btc.html');
  assert.match(btc, /<section id="lab"/, 'مفيش مكان للمختبر في صفحة البيتكوين');
  assert.match(btc, /<script src="backtest\.js"><\/script>/);
  assert.match(btc, /<script src="lab\.js"><\/script>/);
  const sw = read('sw.js');
  for (const f of ['backtest.js', 'lab.js', 'model-bank.json']) {
    assert.match(sw, new RegExp("'" + f.replace('.', '\\.') + "'"), f + ' مش في كاش الـservice worker');
  }
});

test('المختبر: سطر «مفيش فلوس حقيقية ومفيش مفاتيح» ظاهر', () => {
  const lab = read('lab.js');
  assert.match(lab, /Simulation only/, 'مفيش سطر التحذير');
  assert.match(lab, /no real money/i);
  assert.match(lab, /no exchange keys/i);
});

test('المختبر: أي مدى تدريب وأي مدى اختبار — مفيش ترتيب إجباري', () => {
  const lab = read('lab.js');
  assert.match(lab, /train: \{ from:/);
  assert.match(lab, /test: \{ from:/);
  assert.match(lab, /MIN_DAYS/);
  assert.doesNotMatch(lab, /has to end before the test range starts/, 'لسه فيه منع تداخل');
  assert.doesNotMatch(lab, /has to start after the train range ends/, 'لسه فيه منع تداخل');
  assert.match(lab, /overlap/, 'مفيش حساب للتداخل');
  assert.match(lab, /was used in training, so the figure is a fit, not a test/, 'مفيش سطر fit مش test');
});

test('المختبر: شارت واحد فيه السعر والمحفظتين، من غير مثلثات ولا كلام مش مفهوم (v80)', () => {
  const lab = read('lab.js');
  assert.match(lab, /id="labChart"/, 'مفيش الشارت');
  assert.match(lab, /function drawOverlay\(/, 'مفيش رسم فوق بعض');
  assert.match(lab, /'TRAIN'/, 'مفيش لافتة TRAIN على الشارت');
  assert.match(lab, /'TEST'/, 'مفيش لافتة TEST على الشارت');
  assert.match(lab, /COL = \{[^}]*wallet: '#5fd08a'/, 'خط المحفظة مش أخضر');
  assert.match(lab, /starts again at \$1,000/, 'مفيش توضيح لخطوة البداية عند الحد');
  assert.doesNotMatch(lab, /Compare the three versions/, 'لسه فيه توجل مقارنة');
  assert.doesNotMatch(lab, /cmpPanel/, 'لسه فيه بانل مقارنة');
  assert.doesNotMatch(lab, /Buy and hold/, 'لسه فيه «buy and hold»');
  assert.doesNotMatch(lab, /Three-line rule/, 'لسه فيه «three-line rule»');
  assert.doesNotMatch(lab, /data-log/, 'لسه فيه تابات في السجل');
  assert.doesNotMatch(lab, /#e06a5a/, 'لسه فيه مثلثات بيع');
});

test('المختبر v81: رسالة «بدري أوي» بتقول أول يوم ينفع وفيه زرار إصلاح', () => {
  const lab = read('lab.js');
  assert.match(lab, /function earliestStart\(/, 'مفيش حساب لأول يوم ينفع');
  assert.match(lab, /B\.WARMUP\]\.t/, 'أول يوم مش محسوب من الـwarmup');
  assert.match(lab, /The earliest ' \+ which \+ ' start with the data we have is/, 'الرسالة مش بتقول التاريخ');
  assert.match(lab, /id="fixRange"/, 'مفيش زرار إصلاح');
  assert.match(lab, /function applyEarliest\(/, 'الزرار مش بيطبّق');
  assert.match(lab, /applyEarliest\(\(err\.which/, 'الزرار مش مربوط بالمدى اللي فشل');
});

test('المختبر v81: الرن الفاشل مش بيسيب صف فلوس ولا شارت نصّه صح', () => {
  const lab = read('lab.js');
  assert.match(lab, /state\.result = null;\s+\/\* الرن فشل/, 'النتيجة القديمة مش بتتمسح');
  assert.match(lab, /el\.moneyTrain\.hidden = true/, 'صف TRAIN مش بيتخبى');
  assert.match(lab, /el\.moneyTest\.hidden = true/, 'صف TEST مش بيتخبى');
});

test('المختبر v81: محور السعر مش بيطلع سالب', () => {
  const lab = read('lab.js');
  assert.match(lab, /Math\.max\(pmin - ppad, pmin \* 0\.55\)/, 'محور السعر لسه ممكن يبقى سالب');
});

test('المختبر: محرك الموديل في الريبو، بس مفيش ليه أي واجهة', () => {
  const lab = read('lab.js');
  assert.match(lab, /function pickModel\(/, 'اختيار الموديل اتشال من الكود');
  assert.doesNotMatch(lab, /id="btnModel"/, 'لسه فيه زرار موديل في الواجهة');
  assert.doesNotMatch(lab, /showModel/, 'لسه فيه عرض للموديل');
});

test('المختبر: سجل الصفقات قسمين TRAIN وTEST من غير تابات', () => {
  const lab = read('lab.js');
  assert.match(lab, /function logSection\(/, 'مفيش بناء لقسم السجل');
  assert.match(lab, /logSection\('TRAIN'/, 'مفيش قسم TRAIN');
  assert.match(lab, /logSection\('TEST'/, 'مفيش قسم TEST');
  assert.match(lab, /\.slice\(\)\.reverse\(\)/, 'السجل مش مرتب من الأحدث');
  assert.match(lab, /btc\.toFixed\(6\)/, 'الكمية بالبيتكوين مش ظاهرة');
});

test('المختبر: سجل الصفقات disclosure بيفتح ويقفل', () => {
  const lab = read('lab.js');
  assert.match(lab, /aria-expanded/, 'مفيش حالة فتح/قفل');
  assert.match(lab, /log-toggle/, 'مفيش سطر السجل');
  assert.match(lab, /Trade log/);
});

test('المختبر v85: بانل الخوارزمية — سطور ثابتة، أرقام من الرن، وجملة «مفيش معاملات متظبطة»', () => {
  const lab = read('lab.js');
  assert.match(lab, /id="algoToggle"/, 'مفيش عنوان الخوارزمية');
  assert.match(lab, /Algorithm/, 'مفيش كلمة Algorithm');
  // السطور الثابتة حرفيًا زي مستند الخوارزمية
  for (const line of [
    'SMA_n(t) = mean( close over last n days )',
    'vote(t) = [close(t) > SMA_50(t)] + [close(t) > SMA_100(t)] + [close(t) > SMA_200(t)]',
    'exposure(t) = vote(t) / 3',
    'exposure_final(t) = exposure(t) x gate(t),  gate(t) = 1 if ROC_30(t) > 0 else 0',
    'position(t+1) = exposure_final(t)',
    'up = open(t+1) x 0.00001',
    'units(t+1) = floor( (cash + units(t) x up) x position(t+1) / up )',
    'cost(t+1) = |units(t+1) - units(t)| x up x 0.0015',
    'value(t) = cash(t) + units(t) x open(t)',
  ]) assert.ok(lab.includes(line), 'سطر ناقص: ' + line);
  // الجملة المهمة
  assert.match(lab, /This rule has no fitted parameters\. Changing the train range does not change the algorithm; it changes the numbers reported for it\./);
  // الأرقام بتتقرأ من النتيجة مش مكتوبة
  assert.match(lab, /function algoRun\(/, 'مفيش قراءة لأرقام الرن');
  assert.match(lab, /tr\.pct/, 'العائد مش من الرن');
  assert.match(lab, /tr\.maxDD/, 'أقصى تراجع مش من الرن');
  assert.match(lab, /state\.train\.from/, 'المدى مش من الرن');
});

test('المختبر: أوفلاين — كاش الشموع واستخدامه', () => {
  const lab = read('lab.js');
  assert.match(lab, /indexedDB/, 'مفيش تخزين للشموع');
  assert.match(lab, /cacheGet\(/, 'مفيش قراءة من الكاش');
  assert.match(lab, /cachePut\(/, 'مفيش كتابة في الكاش');
  assert.match(lab, /state\.offline = true/, 'مفيش حالة أوفلاين');
});
