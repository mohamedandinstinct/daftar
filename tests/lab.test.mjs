// فحوصات مختبر الاستراتيجية: الملفات، الودجت، والمصطلح الصح (selected مش trained)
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

test('المختبر: أي مدى تدريب وأي مدى اختبار — مفيش ترتيب إجباري (v79)', () => {
  const lab = read('lab.js');
  assert.match(lab, /train: \{ from:/);
  assert.match(lab, /test: \{ from:/);
  assert.match(lab, /MIN_DAYS/);
  // الترتيب الإجباري اتشال: مفيش رسالة «لازم التدريب يخلص قبل الاختبار»
  assert.doesNotMatch(lab, /has to end before the test range starts/, 'لسه فيه منع تداخل');
  assert.doesNotMatch(lab, /has to start after the train range ends/, 'لسه فيه منع تداخل');
  // والصدق اتحوّل لسطر واحد في النتيجة لما يحصل تداخل
  assert.match(lab, /overlap/, 'مفيش حساب للتداخل');
  assert.match(lab, /was used in training, so the figure is a fit, not a test/, 'مفيش سطر fit مش test');
});

test('المختبر: شارت واحد فيه السعر والمحفظتين فوق بعض (v79)', () => {
  const lab = read('lab.js');
  assert.match(lab, /id="labChart"/, 'مفيش الشارت');
  assert.doesNotMatch(lab, /id="labChartPrice"/, 'لسه فيه شارت سعر منفصل');
  assert.match(lab, /function drawOverlay\(/, 'مفيش رسم فوق بعض');
  assert.match(lab, /'TRAIN'/, 'مفيش لافتة TRAIN على الشارت');
  assert.match(lab, /'TEST'/, 'مفيش لافتة TEST على الشارت');
  assert.match(lab, /Compare the three versions/);
  assert.match(lab, /id="cmpPanel" hidden/, 'المقارنة مش مقفولة في الأول');
  assert.match(lab, /COL = \{[^}]*wallet: '#5fd08a'/, 'خط المحفظة مش أخضر');
  assert.match(lab, /'#5fd08a' : '#e06a5a'/, 'مفيش مثلثات شراء/بيع');
  assert.match(lab, /starts again at \$1,000/, 'مفيش توضيح لخطوة البداية عند الحد');
});

test('المختبر: المقارنة لسه بترسم 3 خطوط (ورا التوجل)', () => {
  const lab = read('lab.js');
  assert.match(lab, /function compareLines\(/, 'مفيش بناء لخطوط المقارنة');
  assert.match(lab, /key: 'hold'/);
  assert.match(lab, /key: 'rule'/);
  assert.match(lab, /r\.model/);
});

test('المختبر: سجل الصفقات disclosure بيفتح ويقفل', () => {
  const lab = read('lab.js');
  assert.match(lab, /aria-expanded/, 'مفيش حالة فتح/قفل');
  assert.match(lab, /log-toggle/, 'مفيش سطر السجل');
  assert.match(lab, /Trade log/);
  assert.match(lab, /trades\.slice\(\)\.reverse\(\)/, 'السجل مش مرتب من الأحدث');
  assert.match(lab, /btc\.toFixed\(6\)/, 'الكمية بالبيتكوين مش ظاهرة');
});

test('المختبر: أوفلاين — كاش الشموع واستخدامه', () => {
  const lab = read('lab.js');
  assert.match(lab, /indexedDB/, 'مفيش تخزين للشموع');
  assert.match(lab, /cacheGet\(/, 'مفيش قراءة من الكاش');
  assert.match(lab, /cachePut\(/, 'مفيش كتابة في الكاش');
  assert.match(lab, /state\.offline = true/, 'مفيش حالة أوفلاين');
});
