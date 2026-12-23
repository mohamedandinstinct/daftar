// فحوصات «Record session»: دوال التقرير الصافية + فحوصات ساكنة على الصفحات والكاش
// التشغيل: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');

await import('../recorder.js');
const C = globalThis.iaRecCore;
const rec = globalThis.iaRec;
const sw = read('sw.js');
const version = JSON.parse(read('version.json'));
const shell = read('shell.js');
const pages = ['index.html', 'notes.html', 'crypto.html', 'game.html', 'history.html'];

test('تنسيق الوقت بالمللي ثانية', () => {
  assert.equal(C.fmt(0), '0:00.000');
  assert.equal(C.fmt(1234), '0:01.234');
  assert.equal(C.fmt(61005), '1:01.005');
});

test('السطور المقروءة فيها النوع والتفاصيل', () => {
  assert.match(C.line({t: 1500, k: 'tap', el: '#add', txt: 'Add'}), /0:01\.500 · tap · #add/);
  assert.match(C.line({t: 0, k: 'input', el: '#input', len: 12, val: 'note'}), /typed · #input · 12 chars/);
  assert.match(C.line({t: 0, k: 'error', msg: 'x is not defined', src: 'app.js', line: 12}), /error · x is not defined/);
  assert.match(C.line({t: 0, k: 'state', name: 'game-start', data: {tilt: true}}), /state · game-start/);
  assert.match(C.line({t: 0, k: 'toast', msg: 'Note saved'}), /message · Note saved/);
});

test('عدّ Events بالنوع', () => {
  const c = C.counts([{k: 'tap'}, {k: 'tap'}, {k: 'error'}]);
  assert.deepEqual(c, {tap: 2, error: 1});
});

test('اسم الملف فيه التاريخ', () => {
  const name = C.stamp(new Date(2026, 11, 22, 4, 15));
  assert.equal(name, '2026-12-22-0415');
});

test('مفيش إرسال تلقائي: السجل Recording محلي وبس', () => {
  const src = read('recorder.js');
  assert.doesNotMatch(src, /fetch\(/, 'recorder must not send anything');
  assert.doesNotMatch(src, /XMLHttpRequest/);
  assert.doesNotMatch(src, /navigator\.sendBeacon/);
  assert.match(src, /localStorage\.setItem\(KEY/);
});

test('Recording الضغط والكتابة والأخطاء والرسائل', () => {
  const src = read('recorder.js');
  assert.match(src, /addEventListener\('click', onTap, true\)/);
  assert.match(src, /addEventListener\('input', onInput, true\)/);
  assert.match(src, /addEventListener\('change', onChange, true\)/);
  assert.match(src, /addEventListener\('error', onError, true\)/);
  assert.match(src, /unhandledrejection/);
  assert.match(src, /\[role="status"\],\[aria-live\]/);
});

test('كل الصفحات فيها السجل قبل باقي السكربتات', () => {
  for (const f of pages) {
    const html = read(f);
    const i = html.indexOf('src="recorder.js"');
    assert.ok(i > 0, f + ' مش فيه recorder.js');
    const first = html.indexOf('<script src="');
    assert.ok(i <= first + 40, f + ': recorder.js لازم يتحمّل الأول');
  }
});

test('الكاش فيه recorder.js والنسخة متطابقة', () => {
  assert.match(sw, /'recorder\.js'/);
  assert.match(sw, /var CACHE = 'daftar-v88'/);
  assert.equal(version.cache, 'daftar-v88');
  assert.match(read('app.js'), /var BUILD = 'daftar-v88'/);
});

test('الدرج فيه زرار التسجيل وزرار التصدير', () => {
  assert.match(shell, /Record session/);
  assert.match(shell, /Stop recording/);
  assert.match(shell, /Export session/);
  assert.match(shell, /iaRec\.share\(\)/);
  assert.match(shell, /data-rec="toggle"/);
  assert.match(shell, /data-rec="export"/);
});

test('اللعبة بتسجل بداية الجولة والوقعة وآخرها', () => {
  const game = read('game.js');
  assert.match(game, /game-start/);
  assert.match(game, /game-crash/);
  assert.match(game, /game-over/);
});

test('الجلسة بتفضل بين الصفحات (تخزين واحد)', () => {
  const src = read('recorder.js');
  assert.match(src, /var KEY = 'ia\.session\.v1'/);
  assert.match(src, /add\('page', pageMeta\(\)\)/);
  assert.equal(typeof rec.start, 'function');
  assert.equal(typeof rec.stop, 'function');
  assert.equal(typeof rec.share, 'function');
});

test('سطور رأس الملف مكتوبة بلابل واضحة', () => {
  const src = read('recorder.js');
  assert.ok(src.indexOf('Screen: ') > 0, 'screen line missing');
  assert.ok(src.indexOf('Device (UA): ') > 0, 'device line missing');
  assert.ok(src.indexOf('Duration: ') > 0, 'duration line missing');
});

test('مؤشر التسجيل بيختفي مع السكرول أو لما الدرج يفتح', () => {
  const src = read('recorder.js');
  assert.match(src, /function syncPill\(\)/);
  assert.match(src, /pageYOffset/);
  assert.match(src, /addEventListener\('scroll', onScroll, \{passive: true\}\)/);
  assert.match(read('shell.js'), /dispatchEvent\(new Event\('ia:panel'\)\)/);
});

test('التحديث: فحص تلقائي عند الرجوع للتطبيق، والشد لتحت فحص من المستخدم', () => {
  const app = read('app.js');
  assert.match(app, /function refresh\(opts\)/);
  assert.match(app, /var checkUpdate = function\(\)/, 'مفيش فحص تلقائي');
  assert.match(app, /visibilityState === 'visible'\) checkUpdate\(\)/, 'الرجوع للتطبيق مش بيفحص');
  const pull = app.slice(app.indexOf('function pullRefresh('), app.indexOf('function pullRefresh(') + 320);
  assert.match(pull, /refresh\(\)/, 'الشد لتحت مش بيعمل فحص');
  assert.doesNotMatch(pull, /quiet: true/, 'الشد لتحت بيسكت فالمستخدم مش شايف إن فيه فحص');
});

test('اللعبة اسمها «Road Beast» في الدرج ولوحة الاختيارات', () => {
  const shell = read('shell.js');
  assert.doesNotMatch(shell, /الديناصور/);
  assert.match(shell, /name: 'Road Beast'/);
});

test('الجلسة بتدمج بين الصفحات بدل ما تكتب فوق بعض', () => {
  const src = read('recorder.js');
  assert.match(src, /stored\.events\.length > S\.events\.length/);
});

test('الخروج من التطبيق بس بيتسجل: التنقّل والتكرار لأ', () => {
  const f = C.shouldLogHide;
  assert.equal(typeof f, 'function', 'shouldLogHide مش موجودة');
  assert.equal(f('hidden', 10000, 9200, 0), false, 'تنقّل بين الصفحات اتسجل كخروج');
  assert.equal(f('hidden', 10000, 5000, 0), true, 'خروج حقيقي مش بيتسجل');
  assert.equal(f('hidden', 10000, 0, 9994), false, 'نفس الحدث اتسجل مرتين ورا بعض');
  assert.equal(f('visible', 10000, 0, 0), false, 'الرجوع للتطبيق اتسجل كخروج');
  const src = read('recorder.js');
  assert.match(src, /closest\('a\[href\]'\)/, 'مفيش تعليم لضغطة اللينك الداخلي');
});

test('زرار النوتيفيكيشنز بيرد على كل ضغطة وبيسجّل اللي حصل', () => {
  const push = read('push.js');
  const index = read('index.html');
  assert.match(index, /id="pushMsg"[^>]*role="status"/, 'مفيش سطر رسالة للزرار');
  assert.match(push, /log\('tap', env\(\)\)/, 'الضغطة مش بتتسجل');
  assert.match(push, /function say\(/, 'مفيش رسالة للمستخدم');
  const unsupported = push.slice(push.indexOf("state === 'unsupported'"), push.indexOf("state === 'error'"));
  assert.doesNotMatch(unsupported, /btn\.disabled = true/, 'الزرار بيتعطّل في حالة unsupported فمش بيرد');
  const click = push.slice(push.indexOf("btn.addEventListener('click'"));
  assert.ok(click.indexOf('say(') > 0, 'الضغطة مش بترد بأي رسالة');
  assert.match(push, /iaRec\.event\('state'/, 'حالة الإشعارات مش بتتسجل في الجلسة');
});
