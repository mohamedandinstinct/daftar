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

test('المختبر: مدى تدريب ومدى اختبار، ومنع التداخل', () => {
  const lab = read('lab.js');
  assert.match(lab, /train: \{ from:/);
  assert.match(lab, /test: \{ from:/);
  assert.match(lab, /has to end before the test range starts/, 'مفيش منع لتداخل التدريب مع الاختبار');
  assert.match(lab, /has to start after the train range ends/, 'مفيش منع لبداية الاختبار قبل نهاية التدريب');
  assert.match(lab, /MIN_DAYS/);
});

test('المختبر: الموديل «selected» مش «trained» في الكلام', () => {
  const lab = read('lab.js');
  assert.match(lab, /function pickModel\(/, 'مفيش اختيار للموديل من البنك');
  assert.match(lab, /end < testFrom/, 'الاختيار مش مشروط بأن التدريب يخلص قبل الاختبار');
  assert.match(lab, /selected, not trained/, 'الواجهة مش بتقول إنه اختيار مش تدريب');
  assert.doesNotMatch(lab, /train\(\)/, 'لسه فيه تدريب في المتصفح');
});

test('المختبر: الشارت بيرسم 3 خطوط وتظليل النافذتين', () => {
  const lab = read('lab.js');
  assert.match(lab, /Fitted here/);
  assert.match(lab, /Not seen/);
  assert.match(lab, /lines\.push\(\{ key: 'hold'/);
  assert.match(lab, /lines\.push\(\{ key: 'rule'/);
  assert.match(lab, /res\.model/);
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
