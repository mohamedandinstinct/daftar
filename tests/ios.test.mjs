// فحوصات اللي اتصلح بعد ملاحظات الآيفون: hidden اللي مش بيخفي، التصدير/الاسترجاع على iOS،
// وسحب الدرج بإصبعك. التشغيل: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
const PAGES = ['index.html', 'notes.html', 'btc.html', 'history.html', 'game.html'];

/* ---------------- hidden اللي مش بيخفي ---------------- */

test('hidden: كل صفحة عندها [hidden]{display:none !important}', () => {
  for (const f of PAGES) {
    assert.match(read(f), /\[hidden\]\{display:none !important\}/, f + ' ناقصها القاعدة');
  }
});

test('hidden: زرار الإشعارات مفعّلة بيختفي فعلًا (display في الستايل كان بيكسب)', () => {
  const index = read('index.html');
  // السبب: .push-btn{display:inline-flex} بيكسب على hidden، فالسطر فضل ظاهر على الآيفون
  assert.match(index, /\.push-btn\{display:inline-flex/);
  assert.match(index, /\[hidden\]\{display:none !important\}/);
  assert.match(read('push.js'), /btn\.hidden = true/);
});

/* ---------------- التصدير على الآيفون ---------------- */

test('تصدير: قائمة المشاركة بملف لما تكون متاحة', () => {
  const b = read('backup.js');
  assert.match(b, /navigator\.canShare/);
  assert.match(b, /navigator\.share\(\{ files: \[res\.file\]/);
  assert.match(b, /new File\(\[blob\], name/);
  assert.match(b, /return 'shared'/);
});

test('تصدير: لو المستخدم لغى بنقول اتلغى، ولو مش متاح بننزّل ونقول الحقيقة', () => {
  const b = read('backup.js');
  assert.match(b, /'cancelled'/);
  assert.match(b, /'downloaded'/);
  assert.match(b, /function download\(res\)/);
});

test('تصدير: فيه طريق تاني مفتوح لو الملف مش موجود (openLast)', () => {
  const b = read('backup.js');
  assert.match(b, /function openLast\(/);
  assert.match(b, /deliver: deliver, openLast: openLast/);
  assert.match(read('notes.html'), /iaBackup\.openLast\(\)/);
  assert.match(read('index.html'), /iaBackup\.openLast\(\)/);
  assert.match(read('index.html'), /id="frOpenFile"/);
});

test('تصدير: الشاشة بتقول اللي حصل في كل الحالات', () => {
  const notes = read('notes.html');
  const fn = notes.slice(notes.indexOf('function exportAll('), notes.indexOf('function importData('));
  assert.match(fn, /iaBackup\.deliver\(res\)/);
  for (const word of ['قائمة المشاركة', 'اتلغى التصدير', 'نزلت النسخة']) {
    assert.match(fn, new RegExp(word), 'الرسالة ناقصة: ' + word);
  }
  // الرسالة جوه فرع التنزيل اللي بعد التسليم، مش قبل ما نعرف إيه اللي حصل
  assert.match(fn, /if \(how === 'downloaded'\)|how === 'shared'/);
});

test('استرجاع: بيقول إنه بيقرا الملف، والملف الغلط ليه رسالة', () => {
  const notes = read('notes.html');
  assert.match(notes, /toast\('بقرا الملف…'\)/);
  assert.match(notes, /الملف ده مش نسخة من الدفتر/);
});

/* ---------------- سحب الدرج بإصبعك ---------------- */

test('درج: الحركة بتبدأ بعد ما البطاقة تبان (مش نقلة حالة)', () => {
  const shell = read('shell.js');
  assert.match(shell, /#iaPanel\.in \.ia-card\{transform:none\}/);
  assert.match(shell, /void panel\.offsetWidth/, 'لازم reflow قبل الحركة وإلا الدرج بيقفز');
  assert.match(shell, /#iaSheet\.in \.ia-scard\{transform:none\}/);
  assert.match(shell, /void sheet\.offsetWidth/);
});

test('درج: البطاقة بتتبع الإصبع', () => {
  const shell = read('shell.js');
  assert.match(shell, /function setCardX\(/);
  assert.match(shell, /card\.style\.transform = x \? 'translateX\(' \+ Math\.round\(x\) \+ 'px\)'/);
  const move = shell.slice(shell.indexOf("panel.addEventListener('touchmove'"));
  assert.match(move.slice(0, 900), /setCardX\(/, 'السحب مش بيحرّك البطاقة');
  assert.match(move.slice(0, 1200), /\}, \{ passive: false \}\)/);
});

test('درج: الحد والقفل بعد السيب', () => {
  const shell = read('shell.js');
  const end = shell.slice(shell.indexOf("panel.addEventListener('touchend'"));
  assert.match(end.slice(0, 700), /cardW \* 0\.3/, 'مفيش حد للسحب');
  assert.match(end.slice(0, 700), /v > 0\.5/, 'مفيش اعتبار لسرعة السحب');
  assert.match(end.slice(0, 700), /setCardX\(0, true\)/, 'مفيش رجوع بحركة');
});

test('درج: الإيماءة العامة مش بتقفل تاني بعد ما السحب يتولى', () => {
  assert.match(read('shell.js'), /if \(dragHandled\) \{ dragHandled = false;/);
});

/* ---------------- المسافات ---------------- */

test('مسافات: المسافة تحت المحتوى بتتقاس من الشريط مش رقم ثابت', () => {
  const app = read('app.js');
  assert.match(app, /function fitBottom\(/);
  assert.match(app, /main\.style\.paddingBottom = \(h \+ 16\) \+ 'px'/);
  assert.match(app, /addEventListener\('orientationchange'/);
  assert.match(app, /MutationObserver/, 'مش بيراقب طول المحتوى');
});

test('مسافات: إيقاع واحد بين البلوكات في الرئيسية والدفتر', () => {
  assert.match(read('index.html'), /\.push-row\{margin:16px 4px 0/);
  assert.match(read('index.html'), /margin:0 0 16px;/);
  assert.match(read('notes.html'), /\.section\{[^}]*margin:16px 4px 10px\}/);
  assert.match(read('notes.html'), /\.tiles\{display:flex;flex-direction:column;gap:12px;margin:16px 0 0\}/);
});

test('مسافات: سطر الكتابة في الدفتر مش بيطلّع زرار «أضف» بره الكارت', () => {
  const notes = read('notes.html');
  assert.match(notes, /\.hint\{font-size:12px;color:var\(--muted\); flex:1 1 auto; min-width:0; overflow:hidden/);
});
