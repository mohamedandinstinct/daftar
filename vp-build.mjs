/* Builds crypto-vp.json: the R7 volume-profile multiplier for every
 * day of the crypto page's runnable history.
 *
 * Why a table and not the bars: R7's volume profile needs 90 days of closed
 * hourly candles for each day it evaluates. The page's backtest spans 2020-08
 * to today, which is ~58,000 hourly bars per coin — about 4.7 MB as page data,
 * too heavy for a phone that also has to load the daily bars and the app. So
 * this script runs the engine's own computeVolumeProfile() over the real
 * hourly bars, once per day per coin, and writes the resulting multiplier
 * (1.00 above VAH, 0.50 inside the value area, 0.25 below VAL) as one
 * character per day. The engine applies the real multiplier on every day of
 * every test period; nothing is stubbed.
 *
 * Source: Binance spot 1H klines from data-api.binance.vision, the same
 * endpoint the page already refreshes from. Re-run it to extend the table:
 *
 *   node vp-build.mjs            # writes crypto-vp.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const E = require(join(here, 'crypto-engine.js'));

const DAY = 86400000;
const HOUR = 3600000;
const API = 'https://data-api.binance.vision/api/v3/klines';
const FETCH_FROM = Date.UTC(2020, 4, 1);   // 90 days before the first runnable day

const raw = JSON.parse(readFileSync(join(here, 'assets/crypto-daily.json'), 'utf8'));
const by = {};
raw.symbols.forEach((s) => { by[s.s] = s; });

async function hourly(sym, fromMs, toMs) {
  const bars = [];
  let t = fromMs;
  while (t < toMs) {
    const url = `${API}?symbol=${sym}USDT&interval=1h&startTime=${t}&endTime=${toMs}&limit=1000`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`${sym} ${res.status} at ${new Date(t).toISOString()}`);
    const rows = await res.json();
    if (!rows.length) break;
    for (const r of rows) {
      bars.push({ t: r[6], h: +r[2], l: +r[3], c: +r[4], v: +r[5], closed: true });
    }
    const next = rows[rows.length - 1][0] + HOUR;
    if (next <= t) break;
    t = next;
    if (rows.length < 1000) break;
    await new Promise((r) => setTimeout(r, 120));
  }
  return bars;
}

const CODES = 'WAI B';            // 0 warming, 1 above VAH, 2 inside VA, 3 below VAL
function code(zone) {
  return zone === 'ABOVE_VAH' ? '1' : zone === 'INSIDE_VA' ? '2' : zone === 'BELOW_VAL' ? '3' : '0';
}

const prep = E.prepare(raw);
if (!prep.complete) throw new Error('the daily data is missing one of ' + E.SYMS.join(', '));

const out = {
  v: 1,
  source: 'Binance spot 1H klines (data-api.binance.vision)',
  built: new Date().toISOString().slice(0, 10),
  codes: '0 warming-up x1.00, 1 above VAH x1.00, 2 inside value area x0.50, 3 below VAL x0.25',
  first: prep.first,
  last: prep.last,
  symbols: {}
};

for (let i = 0; i < prep.symbols.length; i++) {
  const sym = prep.symbols[i];
  const s = by[sym.s];
  const startDay = E.isoToDay(s.start);
  const lastMs = (prep.lastDay + 1) * DAY - 1;
  console.log(sym.s, 'fetching 1H bars…');
  const bars = await hourly(sym.s, FETCH_FROM, lastMs);
  console.log(sym.s, bars.length, 'hourly bars from', new Date(bars[0].t).toISOString());

  // slide a window over the sorted bars instead of rescanning 58k per day
  let lo = 0, hi = 0, codes = '', minBars = Infinity, last = null;
  for (let d = 0; d < prep.n; d++) {
    const day = prep.firstDay + d;
    const closeMs = (day + 1) * DAY - 1;
    const winStart = closeMs - E.constants.VP_WINDOW_DAYS * DAY + 1;
    while (hi < bars.length && bars[hi].t <= closeMs) hi++;
    while (lo < hi && bars[lo].t < winStart) lo++;
    const win = bars.slice(lo, hi);
    const idx = d + prep.off[i];
    const vp = E.computeVolumeProfile(sym.close[idx], closeMs, win);
    codes += code(vp.zone);
    if (vp.warmedUp && vp.bars < minBars) minBars = vp.bars;
    if (d === prep.n - 1) last = vp;
  }
  const counts = { '0': 0, '1': 0, '2': 0, '3': 0 };
  for (const ch of codes) counts[ch]++;
  out.symbols[sym.s] = {
    bars: bars.length,
    minBarsInWindow: minBars,
    counts: counts,
    codes: codes,
    last: last ? { day: prep.last, close: last.multiplier, vah: last.vah, val: last.val, poc: last.poc, zone: last.zone } : null
  };
  console.log(sym.s, 'zones', counts, 'min bars in a window', minBars, 'last', last && last.zone);
}

writeFileSync(join(here, 'crypto-vp.json'), JSON.stringify(out));
const bytes = readFileSync(join(here, 'crypto-vp.json')).length;
console.log('wrote crypto-vp.json', bytes, 'bytes');
