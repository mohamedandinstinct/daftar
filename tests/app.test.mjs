// فحوصات ساكنة على الكود: بتمنع Back العيوب اللي اتصلحت (D2/D3/D1/D7)
// التشغيل: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');

test('D2: مفيش كتابة نسخة base64 للصور في localStorage', () => {
  const notes = read('notes.html');
  assert.doesNotMatch(notes, /localStorage\.setItem\(LSK\s*\+/, 'still writing photo copies to localStorage');
  assert.doesNotMatch(notes, /function lsPut/, 'lsPut should be gone');
  assert.match(notes, /function migrateLSPhotos/, 'one-time migration missing');
});

test('D3: صف الإشعار في اللوحة مش flex، والعنوان بيتكسر بالكلمة', () => {
  const shell = read('shell.js');
  assert.match(shell, /#iaPanel li\{display:block/);
  assert.doesNotMatch(shell, /\.ia-t\{[^}]*overflow-wrap:anywhere/);
});

test('D1: صفحة الكريبتو بتشتغل على المحرك وبتفتكر الفترات', () => {
  const crypto = read('crypto.html');
  assert.match(crypto, /<script src="crypto-engine\.js"><\/script>/, 'المحرك مش متحمّل');
  assert.match(crypto, /assets\/crypto-daily\.json/, 'ملف البيانات مش متحمّل');
  assert.match(crypto, /localStorage\.setItem\(STORE/, 'الفترات مش بتتحفظ');
  assert.match(crypto, /E\.run\(PREP, s, e\)/, 'مفيش تشغيل للمحرك على الفترة');
  const btc = read('btc.html');
  assert.match(btc, /crypto\.html/, 'btc.html مش بيحوّل للصفحة الجديدة');
});

test('D7: صفحة الأوفلاين متخزنة، والنسخة اتغيّرت', () => {
  const sw = read('sw.js');
  assert.match(sw, /'offline\.html'/);
  assert.doesNotMatch(sw, /daftar-v27/);
  assert.match(sw, /mode === 'navigate'/);
});

test('D8: معالج pushsubscriptionchange موجود وبيسجّل من New', () => {
  const sw = read('sw.js');
  assert.match(sw, /addEventListener\('pushsubscriptionchange'/);
  assert.match(sw, /\/subscribe/);
});

test('D5: تصدير واسترجاع موجودين في Notes', () => {
  const notes = read('notes.html');
  assert.match(notes, /function exportAll\(/);
  assert.match(notes, /function importData\(/);
  assert.match(notes, /id="expBtn"/);
  assert.match(notes, /id="impBtn"/);
});

test('D4: تعديل ملاحظة محفوظة موجود', () => {
  const notes = read('notes.html');
  assert.match(notes, /function startEdit\(/);
  assert.match(notes, /Save changes/);
});

test('D6: السجل بيتطلب معرّف اشتراك الجهاز', () => {
  for (const f of ['shell.js', 'history.html']) {
    const src = read(f);
    assert.match(src, /ia\.sub\.key/, f + ' does not send the subscription key');
    assert.match(src, /historyURL\(/, f + ' does not build the history URL');
  }
  assert.match(read('push.js'), /ia\.sub\.key/);
});
