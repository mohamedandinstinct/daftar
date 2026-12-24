// فحوصات P1: التراجع بعد المسح، مقاسات اللمس 44، الـtoast المتعلن، رسالة الخطأ الصح، كارت أول تشغيل
// التشغيل: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');

// بيدوّر على قاعدة CSS بالاسم ويUndo جسمها (لحد أول })
function rule(src, selector) {
  const i = src.indexOf(selector + '{');
  if (i < 0) return '';
  const j = src.indexOf('}', i);
  return src.slice(i, j);
}

await import('../undo.js');
await import('../net.js');
const { createUndo, UNDO_MS } = globalThis.iaUndo;
const { kind, message, kinds } = globalThis.iaNet;

function fakeClock() {
  let seq = 0;
  const jobs = new Map();
  return {
    setTimeout(fn, ms) { seq += 1; jobs.set(seq, { fn, ms }); return seq; },
    clearTimeout(id) { jobs.delete(id); },
    tick(ms) { [...jobs.entries()].forEach(([id, j]) => { if (j.ms <= ms) { jobs.delete(id); j.fn(); } }); },
    size() { return jobs.size; }
  };
}

/* ---------------- التراجع بعد المسح ---------------- */

test('undo: نافذة التراجع 30 ثانية', () => {
  assert.equal(UNDO_MS, 30000);
});

test('undo: العملية بتتثبت لوحدها بعد ما النافذة تقفل', () => {
  const clock = fakeClock();
  let committed = 0, reverted = 0;
  const u = createUndo({ ms: 6000, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  u.schedule({ commit: () => committed++, revert: () => reverted++ });
  assert.equal(committed, 0);
  clock.tick(6000);
  assert.equal(committed, 1);
  assert.equal(reverted, 0);
});

test('undo: «Undo» بيUndo الحاجة وبيمنع التثبيت', () => {
  const clock = fakeClock();
  let committed = 0, reverted = 0;
  const u = createUndo({ ms: 6000, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  u.schedule({ commit: () => committed++, revert: () => reverted++ });
  assert.equal(u.undo(), true);
  assert.equal(reverted, 1);
  assert.equal(committed, 0);
  clock.tick(6000);
  assert.equal(committed, 0, 'بعد التراجع مفيش تثبيت');
  assert.equal(u.isPending(), false);
});

test('undo: مسح تاني بيثبّت اللي قبله على طول', () => {
  const clock = fakeClock();
  const order = [];
  const u = createUndo({ ms: 6000, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  u.schedule({ commit: () => order.push('first'), revert: () => order.push('first-back') });
  u.schedule({ commit: () => order.push('second'), revert: () => order.push('second-back') });
  assert.deepEqual(order, ['first'], 'الأول بيتثبت لما التاني يبدأ');
  assert.equal(u.undo(), true);
  assert.deepEqual(order, ['first', 'second-back']);
});

test('undo: commitNow بتثبّت المستني (قفل الصفحة)', () => {
  const clock = fakeClock();
  let committed = 0;
  const u = createUndo({ ms: 6000, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  u.schedule({ commit: () => committed++ });
  assert.equal(u.commitNow(), true);
  assert.equal(committed, 1);
  assert.equal(u.isPending(), false);
});

test('undo: التراجع من غير حاجة مستنية بيUndo false', () => {
  const u = createUndo({ ms: 6000 });
  assert.equal(u.undo(), false);
});

/* ---------------- تصنيف أخطاء الشبكة ---------------- */

test('net: 401/403 رفض مش انقطاع نت', () => {
  assert.equal(kind({ status: 401 }), 'unauthorized');
  assert.equal(kind({ status: 403 }), 'unauthorized');
});

test('net: كل سبب وله نوعه', () => {
  assert.equal(kind({ status: 500 }), 'server');
  assert.equal(kind({ status: 503 }), 'server');
  assert.equal(kind({ status: 429 }), 'busy');
  assert.equal(kind({ status: 418 }), 'rejected');
  assert.equal(kind({ name: 'AbortError' }), 'timeout');
  assert.equal(kind({ kind: 'timeout' }), 'timeout');
  assert.equal(kind({ name: 'TypeError' }), 'network');
  assert.equal(kind(null), 'unknown');
  assert.equal(kind({}), 'unknown');
});

test('net: الرسايل مختلفة وكل واحدة ليها زرار', () => {
  const seen = new Set();
  kinds.forEach((k) => {
    const m = message(k);
    assert.ok(m.title && m.body, k + ' ناقصة رسالة');
    assert.ok(m.action === 'retry' || m.action === 'activate', k + ' من غير إجراء');
    seen.add(m.title + '|' + m.body);
  });
  assert.equal(seen.size, kinds.length, 'رسالتين متطابقتين معناها إن الفرق مش واضح');
  assert.equal(message('unauthorized').action, 'activate');
});

test('net: رسالة التأخير مش بتقول إن النت واقع', () => {
  const t = message('timeout');
  assert.doesNotMatch(t.title + t.body, /No internet/);
  assert.match(message('offline').title, /No internet/);
});

/* ---------------- التراجع مربوط بالمسح في Notes ---------------- */

test('P1-1: مسح الملاحظة بيرجع بتراجع، والصور بتتشال بعد النافذة', () => {
  const notes = read('notes.html');
  assert.match(notes, /iaUndo\.createUndo\(\{ ms: iaUndo\.UNDO_MS \}\)/);
  assert.match(notes, /function deleteNote\(/);
  assert.match(notes, /function undoLast\(/);
  // الصور بتتشال جوه commit، مش قبل ما نافذة التراجع تقفل
  const del = notes.slice(notes.indexOf('function deleteNote('));
  const commit = del.slice(del.indexOf('commit: function()'), del.indexOf('revert: function()'));
  assert.match(commit, /idbDel\(pid\)/);
  assert.doesNotMatch(del.slice(0, del.indexOf('undo.schedule(')), /idbDel\(pid\)/, 'الصورة بتتشال قبل نافذة التراجع');
});

test('P1-1: مسح الصورة من العارض كمان ليه تراجع', () => {
  const notes = read('notes.html');
  const vdel = notes.slice(notes.indexOf('confirmTap(vdel, '));
  const body = vdel.slice(0, vdel.indexOf('toast('));
  assert.match(body, /undo\.schedule\(/);
  assert.match(body, /revert: function\(\)/);
  assert.match(vdel, /Photo deleted/);
});

test('P1-1: قفل الصفحة مبيقصرش نافذة التراجع', () => {
  // pagehide كان بيثبّت المسح على طول، فأي تبديل تطبيق كان بيلغي التراجع
  assert.doesNotMatch(read('notes.html'), /pagehide[^\n]*undo\.commitNow\(\)/);
});

test('P1-1: المسح محتاج تأكيد بدوسة تانية، والتراجع 30 ثانية', () => {
  const notes = read('notes.html');
  assert.match(notes, /function confirmTap\(/);
  assert.match(notes, /confirmTap\(del, 'Delete note', 'Tap again to delete'/);
  assert.match(notes, /confirmTap\(vdel, 'Delete photo', 'Tap again to delete'/);
  assert.match(notes, /disarmAll\(\)/);
  assert.match(notes, /toastTimer = setTimeout\(hideToast, action \? actMs : 3400\)/);
});

/* ---------------- مقاسات اللمس 44x44 ---------------- */

const CASES = [
  ['notes.html', ['.back', '.shot', '.add', '.tool', '.vbtn', '.editing-bar button']],
  ['index.html', ['.push-btn', '.fr-btn', '.fr-link']],
  ['crypto.html', ['.back', '.prow input[type=date]', '.pdel', '.add']],
  ['history.html', ['.back', '.retry']],
  ['game.html', ['.back']],
  ['offline.html', ['a', 'button']]
];

for (const [file, selectors] of CASES) {
  test('P1-2: كل زرار في ' + file + ' مساحته 44 على الأقل', () => {
    const src = read(file);
    for (const sel of selectors) {
      const body = rule(src, sel);
      assert.ok(body, file + ': مفيش قاعدة ' + sel);
      assert.match(body, /min-height:\s*44px/, file + ' → ' + sel + ' still أصغر من 44');
    }
  });
}

test('P1-2: أزرار الأيقونات (الجرس، إغلاق اللوحة، إعادة المحاولة) 44', () => {
  const shell = read('shell.js');
  const bell = shell.slice(shell.indexOf("'#iaBell{"));
  assert.match(bell.slice(0, 400), /width:44px;height:44px/, 'الجرس still 36');
  const x = shell.slice(shell.indexOf("'#iaPanel .ia-x{"));
  assert.match(x.slice(0, 400), /min-height:44px/);
  const retry = shell.slice(shell.indexOf("'#iaPanel .ia-retry{"));
  assert.match(retry.slice(0, 400), /min-height:44px/);
});

test('P1-2: أزرار صفحة «No connection» في الـservice worker كمان 44', () => {
  const sw = read('sw.js');
  const off = sw.slice(sw.indexOf('var OFFLINE_HTML'));
  assert.match(off.slice(0, 1200), /min-height:44px/);
});

test('P1-2: المسح بقى جوه «…» مش زرار لوحده على كل ملاحظة', () => {
  const notes = read('notes.html');
  assert.match(notes, /more\.className = 'more'/);
  assert.match(notes, /aria-haspopup/);
  assert.match(notes, /\.more\{[\s\S]*?width:44px; height:44px/);
  assert.match(notes, /\.menu button\{[\s\S]*?min-height:44px/);
  assert.doesNotMatch(notes, /del\.className = 'del'/, 'زرار المسح القديم still موجود');
  assert.doesNotMatch(notes, /\.del\{/, 'ستايل زرار المسح القديم still موجود');
});

/* ---------------- الـtoast المتعلن ---------------- */

test('P1-3: الـtoast role=status و aria-live=polite', () => {
  const notes = read('notes.html');
  const m = notes.match(/<div class="toast" id="toast">[\s\S]*?<\/div>/);
  assert.ok(m, 'مفيش toast في الصفحة');
  assert.match(m[0], /role="status"/);
  assert.match(m[0], /aria-live="polite"/);
  assert.match(m[0], /aria-atomic="true"/);
  // النص هو اللي بيتعلن، والزرار براه
  assert.match(m[0], /<span class="toast-msg"[^>]*role="status"/);
  assert.match(notes, /toastMsg\.textContent = msg/);
});

test('P1-3: الحفظ والتصدير والمسح كلهم بيعلموا بالـtoast', () => {
  const notes = read('notes.html');
  assert.match(notes, /Note saved/);
  assert.match(notes, /Note updated/);
  assert.match(notes, /Exported /);
  assert.match(notes, /Note deleted/);
});

/* ---------------- رسالة الخطأ الصح ---------------- */

test('P1-4: الدرج مبقاش يقول «يمكن النت واقف» على كل حاجة', () => {
  for (const f of ['shell.js', 'history.html']) {
    const src = read(f);
    assert.doesNotMatch(src, /يمكن النت واقف/, f + ' still بيقول الرسالة الغلط');
    assert.match(src, /iaNet/, f + ' مش بيستخدم تصنيف الأخطاء');
  }
});

test('P1-4: التأخير بيتسجّل كـtimeout مش كخطأ شبكة', () => {
  assert.match(read('shell.js'), /te\.kind = 'timeout'/);
});

test('P1-4: صفحة السجل ليها نفس مهلة الـ7 ثواني ورسالة التأخير', () => {
  const h = read('history.html');
  assert.match(h, /\}, 7000\)/);
  assert.match(h, /kind: 'timeout'/);
  assert.match(h, /timedOut/);
});

test('P1-2: لينك «Full log» في اللوحة مساحته 44', () => {
  const shell = read('shell.js');
  const foot = shell.slice(shell.indexOf("'#iaPanel .ia-foot a{"));
  assert.match(foot.slice(0, 400), /min-height:44px/);
});

/* ---------------- كارت أول تشغيل ---------------- */

test('P1-5: الكارت فيه التثبيت، وفين البيانات، وتحذير المسح، ونسخة بضغطة', () => {
  const index = read('index.html');
  assert.match(index, /id="firstRun"/);
  assert.match(index, /Add to Home Screen/);
  assert.match(index, /installed app/);
  assert.match(index, /gone for good/);
  assert.match(index, /No account, no server/);
  assert.doesNotMatch(index, /separate from Safari/, 'الكارت مينفعش يدّعي إن بيانات التطبيق منفصلة عن سفاري');
  assert.match(index, /id="frExport"/);
  assert.match(index, /ia\.firstrun\.v1/);
  assert.match(index, /role="status"/, 'export status must be announced');
});

test('P1-5: التصدير مسار واحد للدفتر وللكارت', () => {
  assert.match(read('backup.js'), /function exportAll\(/);
  assert.match(read('notes.html'), /iaBackup\.exportAll\(\)/);
  assert.match(read('index.html'), /iaBackup\.exportAll\(\)/);
});

/* ---------------- النسخة والملفات ---------------- */

test('P1-2: الشريط السفلي معتم ومش بيغطي نص الصفحة', () => {
  for (const f of ['index.html', 'notes.html', 'crypto.html', 'history.html']) {
    const src = read(f);
    const foot = rule(src, 'footer');
    assert.match(foot, /background:\s*#030304/, f + ': الشريط still شفاف');
    assert.doesNotMatch(foot, /rgba\(3,3,4,0\)/, f + ': الشريط still بتدرّج شفاف');
    // الصفحة لازم تطول مع المحتوى، عشان مساحة تحت المحتوى تفضل موجودة
    assert.match(src, /body\{min-height:100%\}/, f + ': body بـheight:100% فالمحتوى بيتعدّى المساحة');
    assert.doesNotMatch(src, /html,body\{height:100%\}/, f + ': body still height:100%');
  }
});

test('P1-2: شريط التحديث العائم فوق الشريط السفلي مش عليه', () => {
  const app = read('app.js');
  const m = app.match(/bottom:calc\((\d+)px \+ env\(safe-area-inset-bottom\)\);z-index:98/);
  assert.ok(m, 'مفيش شريط تحديث عائم');
  assert.ok(Number(m[1]) >= 80, 'شريط التحديث العائم still بينزل على الشريط السفلي');
  const toast = rule(read('notes.html'), '.toast');
  assert.match(toast, /bottom:calc\(env\(safe-area-inset-bottom\) \+ 84px\)/);
});

test('P1: نسخة الكاش اتغيّرت والملفات الNewة متخزنة', () => {
  const sw = read('sw.js');
  assert.match(sw, /var CACHE = 'daftar-v89'/);
  assert.doesNotMatch(sw, /daftar-v77/);
  for (const f of ['undo.js', 'net.js', 'backup.js']) {
    assert.match(sw, new RegExp("'" + f.replace('.', '\\.') + "'"), f + ' مش في قايمة الكاش');
  }
});

test('P1: كل صفحة فيها الجرس بتحمّل net.js قبل shell.js', () => {
  for (const f of ['index.html', 'notes.html', 'crypto.html', 'game.html', 'history.html']) {
    const src = read(f);
    const net = src.indexOf('net.js');
    const shell = src.indexOf('shell.js');
    assert.ok(net > 0, f + ' مش بيحمّل net.js');
    assert.ok(net < shell, f + ': net.js لازم يتحمّل قبل shell.js');
  }
});


test('P1-6: تحذير التدوير فوق التايلز، مش تحت أول شاشة، ومفيش ادّعاء سفاري', () => {
  const index = read('index.html');
  const iSafety = index.indexOf('id="safetyNote"');
  const iTiles = index.indexOf('<section class="tiles"');
  const iMain = index.indexOf('<main>');
  assert.ok(iSafety > 0 && iTiles > 0, 'مفيش تحذير أو تايلز');
  assert.ok(iSafety < iTiles, 'التحذير لازم ييجي قبل التايلز عشان يبان من غير سكرول');
  assert.ok(iSafety - iMain < 900, 'التحذير متأخر جوه main فمش هيبان في أول شاشة');
  assert.match(index, /id="safetyOk"/);
  assert.match(index, /Rotating the app\?/);
  assert.doesNotMatch(index, /Clear History and Website Data/);
});
