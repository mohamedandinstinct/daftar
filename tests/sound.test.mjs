// فحوصات طبقة الصوت: نغمات مولّدة، مفيش ملفات، ومفيش تشغيل قبل أول لمسة على الآيفون
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
const PAGES = ['index.html', 'notes.html', 'crypto.html', 'history.html', 'game.html'];

test('الصوت: ملف واحد، في الكاش، وعلى كل الصفحات', () => {
  assert.match(read('sw.js'), /'sound\.js'/, 'sound.js مش في كاش الـservice worker');
  for (const f of PAGES) {
    assert.match(read(f), /<script src="sound\.js"><\/script>/, f + ' مش بيحمّل sound.js');
  }
});

test('الصوت: النغمات بتتولّد جوه التطبيق، مفيش ملفات صوت', () => {
  const s = read('sound.js');
  assert.match(s, /function render\(spec\)/);
  assert.match(s, /function wav\(samples\)/);
  assert.match(s, /new Blob\(\[ab\], \{ type: 'audio\/wav' \}\)/);
  assert.doesNotMatch(s, /https?:\/\/[^'"]*\.(mp3|wav|ogg|m4a)/, 'فيه رابط ملف صوت');
  assert.doesNotMatch(read('sw.js'), /\.(mp3|ogg|m4a)'/, 'فيه ملف صوت في الكاش');
});

test('الصوت: مفيش أي محاولة تشغيل قبل أول لمسة على الآيفون', () => {
  const s = read('sound.js');
  assert.match(s, /if \(isIOS\(\) && !unlocked\) \{ return false; \}/, 'مفيش حماية من التشغيل قبل اللمسة');
  assert.match(s, /function arm\(/, 'مفيش انتظار لأول لمسة');
  assert.match(s, /addEventListener\('pointerdown', unlock/, 'اللمسة مش بتفتح الصوت');
  assert.match(s, /pending/, 'نغمة الصفحة مش محفوظة لحد أول لمسة');
  assert.match(s, /a\.play\(\)[\s\S]{0,120}catch/, 'فشل التشغيل لازم يتلقط من غير خطأ');
});

test('الصوت: بيتكتم ويتحفظ، وفيه زرار في الدرج', () => {
  const s = read('sound.js');
  assert.match(s, /var KEY = 'ia\.sound\.v1'/, 'مفيش مفتاح للكتم');
  assert.match(s, /function toggle\(\)/, 'مفيش تبديل للكتم');
  const shell = read('shell.js');
  assert.match(shell, /data-sound="1"/, 'مفيش زرار صوت في الدرج');
  assert.match(shell, /function toggleSound\(/, 'الزرار مش موصّل بحاجة');
});

test('الصوت: نغمة البيتكوين مختلفة، واللعبة مش بتاخد نغمة الصفحة', () => {
  const s = read('sound.js');
  assert.match(s, /btc:/, 'مفيش نغمة للبيتكوين');
  assert.match(s, /indexOf\('game'\) === 0\) return null/, 'اللعبة هتاخد نغمة الصفحة');
  for (const n of ['open', 'nav', 'confirm', 'error']) {
    assert.match(s, new RegExp(n + ':'), 'نغمة ناقصة: ' + n);
  }
});

test('الصوت: الكتم بيوقف التشغيل فعلًا', () => {
  const s = read('sound.js');
  const play = s.slice(s.indexOf('function play(name)'), s.indexOf('function unlock()'));
  assert.match(play, /if \(!on\) return false;/, 'الكتم مش بيمنع التشغيل');
});
