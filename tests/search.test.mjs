// فحوصات البحث + الوضع الأفقي
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');

test('search: خانة بحث في الدفتر بلابل إنجليزي', () => {
  const notes = read('notes.html');
  assert.match(notes, /id="q"/);
  assert.match(notes, /placeholder="Search…"/);
  assert.match(notes, /aria-label="Search notes"/);
  assert.match(notes, /id="qClear"/);
});

test('search: فلترة محلية وتظليل الكلمة', () => {
  const notes = read('notes.html');
  assert.match(notes, /function appendHL\(/);
  assert.match(notes, /createElement\('mark'\)/);
  assert.match(notes, /indexOf\(q\)/);
  assert.match(notes, /function setQuery\(/);
});

test('search: حالة فاضية برسالة وزر مسح', () => {
  const notes = read('notes.html');
  assert.match(notes, /No notes match/);
  assert.match(notes, /Clear search/);
});

test('search: محلي بالكامل — مفيش أي طلب شبكة', () => {
  const notes = read('notes.html');
  const block = notes.slice(notes.indexOf('function setQuery('), notes.indexOf('renderPending();'));
  assert.doesNotMatch(block, /fetch\(|XMLHttpRequest|navigator\.sendBeacon/);
});

test('manifest: التدوير مفتوح، واللغة إنجليزي LTR', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.orientation, 'any');
  assert.equal(m.lang, 'en');
  assert.equal(m.dir, 'ltr');
});

test('الوضع الأفقي: كل صفحة فيها قاعدة landscape', () => {
  for (const f of ['index.html', 'notes.html', 'crypto.html']) {
    assert.match(read(f), /orientation: landscape/, f + ' مش فيه قاعدة أفقية');
  }
});
