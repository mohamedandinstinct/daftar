// فحوصات محرك المحاكاة: قاعدة الـ3 خطوط، التنفيذ على الافتتاح، العمولات، وأرقام المرجع
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
await import('../backtest.js');
const B = globalThis.iaBacktest;

const DAY = 86400000;
const T0 = Date.UTC(2020, 0, 1);
function bars(prices, opens){
  return prices.map((c, i) => ({ t: T0 + i * DAY, o: opens ? opens[i] : c, c }));
}
function ramp(from, to, n){
  const out = [];
  for (let i = 0; i < n; i++) out.push(from + (to - from) * (i / (n - 1)));
  return out;
}

test('SMA: أول n-1 قيمة null وبعدها متوسط صحيح', () => {
  const s = B.sma([1, 2, 3, 4, 5], 3);
  assert.equal(s[0], null);
  assert.equal(s[1], null);
  assert.equal(s[2], 2);
  assert.equal(s[4], 4);
});

test('تعرّض القاعدة واحد من 0 و 0.3333 و 0.6667 و 1 بس', () => {
  const b = bars(ramp(100, 400, 500).concat(ramp(400, 120, 200)));
  const t = B.ruleTargets(b);
  const allowed = [0, 0.3333, 0.6667, 1];
  t.forEach(v => assert.ok(allowed.some(a => Math.abs(a - v) < 1e-9), 'تعرّض غير مسموح: ' + v));
});

test('مفيش نظر للمستقبل: تغيير سعر بكرة مش بيغيّر قرار النهارده', () => {
  const a = bars(ramp(100, 300, 400));
  const b = bars(ramp(100, 300, 400));
  b[b.length - 1].c = 5000;
  const ta = B.ruleTargets(a), tb = B.ruleTargets(b);
  for (let i = 0; i < ta.length - 1; i++) assert.equal(ta[i], tb[i]);
});

test('شراء واحتفاظ: الشراء على افتتاح تاني يوم، والقيمة على آخر افتتاح', () => {
  const b = bars(ramp(100, 200, 120));
  const r = B.runHold(b, b[0].t, b[b.length - 1].t);
  const coins = Math.floor((1000 / (1 + B.FEE)) / b[1].o / B.LOT) * B.LOT;
  const expect = coins * b[b.length - 1].o;
  assert.ok(Math.abs(r.final - expect) < 0.5, 'النتيجة ' + r.final + ' والمتوقع ' + expect);
  assert.equal(r.trades.length, 1);
  assert.equal(r.trades[0].side, 'buy');
});

test('السوق النازل: القاعدة بتفضل كاش ومفيش صفقات', () => {
  const b = bars(ramp(400, 80, 400));
  const r = B.runRule(b, b[250].t, b[b.length - 1].t);
  assert.equal(r.trades.length, 0, 'دخل السوق وهو نازل');
  assert.ok(Math.abs(r.final - 1000) < 1e-6);
});

test('كل صفقة: الكمية × السعر = القيمة، والعمولة 0.15%', () => {
  const wave = [];
  for (let i = 0; i < 500; i++) wave.push(100 + 40 * Math.sin(i / 12) + i * 0.5);
  const b = bars(wave);
  const r = B.runRule(b, b[250].t, b[b.length - 1].t);
  assert.ok(r.trades.length > 4, 'مفيش صفقات كفاية');
  for (const tr of r.trades) {
    assert.ok(Math.abs(tr.usd - tr.btc * tr.price) < 0.01);
    assert.ok(Math.abs(tr.fee - tr.usd * B.FEE) < 0.01);
  }
});

test('أقصى هبوط: نازل 50% من القمة = -50%', () => {
  const b = bars([100, 200, 100, 100, 100]);
  const r = B.runHold(b, b[0].t, b[b.length - 1].t);
  assert.ok(Math.abs(r.maxDD + 50) < 1.5, 'الهبوط ' + r.maxDD);
});

test('أرقام المرجع من مهمة البحث: مطابقة بالقرش على 3 سلاسل و365 يوم', () => {
  const fx = JSON.parse(read('tests/fixtures/btcusdt_1d.json'));
  const bank = JSON.parse(read('model-bank.json'));
  const from = Date.UTC(2025, 0, 1), to = Date.UTC(2025, 11, 31);
  const iso = t => new Date(t).toISOString().slice(0, 10);

  const hold = B.runHold(fx.bars, from, to);
  const rule = B.runRule(fx.bars, from, to);

  const idx = {};
  bank.meta.dates.forEach((d, i) => { idx[d] = i; });
  const m = bank.models['model_2024-12-31'];
  const pos = fx.bars.map(b => {
    const k = iso(b.t);
    return idx[k] == null ? 0 : m.positions[idx[k]];
  });
  const model = B.runModel(fx.bars, pos, from, to);

  // الأرقام المرجعية بالقرش
  assert.equal(hold.final.toFixed(2), '934.08', 'شراء واحتفاظ');
  assert.equal(rule.final.toFixed(2), '958.14', 'القاعدة');
  assert.equal(model.final.toFixed(2), '769.31', 'الموديل');

  assert.equal(hold.trades.length, 1);
  assert.equal(rule.trades.length, 59);
  assert.equal(model.trades.length, 53);
  assert.equal(rule.fees.toFixed(2), '30.97');
  assert.equal(model.fees.toFixed(2), '78.00');
  assert.equal(hold.maxDD.toFixed(2), '-32.01');
  assert.equal(rule.maxDD.toFixed(2), '-20.80');
  assert.equal(model.maxDD.toFixed(2), '-33.10');

  // نقطتين فحص من مهمة البحث
  const at = (r, d) => r.curve.find(p => iso(p.t) === d).v.toFixed(2);
  assert.equal(at(rule, '2025-02-14'), '980.64', 'فحص 2025-02-14');
  assert.equal(at(rule, '2025-02-15'), '983.17', 'فحص 2025-02-15');
  assert.equal(rule.units, 0, 'آخر السنة لازم يكون كاش');
});

test('الوحدات عدد صحيح من قطع 0.00001 — مش كسر عشري', () => {
  const fx = JSON.parse(read('tests/fixtures/btcusdt_1d.json'));
  const r = B.runRule(fx.bars, Date.UTC(2025, 0, 1), Date.UTC(2025, 11, 31));
  r.trades.forEach(tr => {
    assert.ok(Number.isInteger(tr.lots), 'كمية مش عدد قطع صحيح: ' + tr.lots);
    assert.ok(Math.abs(tr.btc - tr.lots * B.LOT) < 1e-12);
    assert.ok(Math.abs(tr.usd - tr.lots * tr.price * B.LOT) < 1e-6);
  });
});

test('بنك الموديل: تواريخ ومصفوفات متساوية الطول، ومفيش موديل بيشوف المستقبل', () => {
  const bank = JSON.parse(read('model-bank.json'));
  const n = bank.meta.dates.length;
  assert.ok(n > 3000);
  Object.keys(bank.models).forEach(k => {
    const m = bank.models[k];
    assert.equal(m.positions.length, n, k + ': عدد المواضع مش مطابق للتواريخ');
    assert.ok(Date.parse(m.train_end) > Date.parse(m.train_start), k + ': مدى تدريب غلط');
    m.positions.forEach(p => assert.ok(p === 0 || p === 1, k + ': موضع مش 0/1'));
  });
});

test('warmedUp: النافذة اللي مالهاش 200 شمعة قبلها مش مسموحة', () => {
  const fx = JSON.parse(read('tests/fixtures/btcusdt_1d.json'));
  assert.equal(B.warmedUp(fx.bars, Date.UTC(2025, 0, 1)), true);
  assert.equal(B.warmedUp(fx.bars, fx.bars[10].t), false);
});
