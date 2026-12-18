// Synthetic demonstration data. Not real meter readings: shapes only, so the portal
// can be tried before the data service is connected.
import { CHANNELS, AUX } from './channels.js';
import { iso, addDays } from './engine.js';

function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
export function demoRows(days = 150) {
  const r = rng(7), today = iso(new Date()), start = addDays(today, -days);
  const reg = Object.fromEntries(CHANNELS.map((c, i) => [c.key, 100000 + i * 37111 + Math.round(r() * 5000) + 0.37 * (i % 3)]));
  const rows = []; let rowNo = 2, aux = 347000;
  for (let n = 0; n < days; n++) {
    const date = addDays(start, n);
    const season = 1 + 0.12 * Math.sin(n / 18), lp = season * (0.93 + 0.14 * r());
    const g1 = 12600 * lp, g2 = g1 * (1.003 + 0.002 * (r() - .5));
    const lon1 = 6200 * lp * (0.95 + 0.1 * r()), lon2 = lon1 * 0.987;
    const ictIn = g1 + g2 - lon1 - lon2 - (g1 + g2) * 0.0006;
    const h1 = ictIn / 2 * 1.002, h2 = ictIn - h1;
    const l1 = h1 * 0.9944, l2 = h2 * 0.9955;
    const f220 = (l1 + l2) * (1 - 0.0006);
    const sh = [0.04, 0.12, 0.27, 0.33, 0.12, 0.12].map(x => x * (0.9 + 0.2 * r()));
    const tot = sh.reduce((a, b) => a + b, 0);
    const inc = { '404I': g1, '407I': g2, '410E': lon1, '413E': lon2, H1E: h1, H2E: h2, L1I: l1, L2I: l2,
      '205E': f220 * sh[0] / tot, '206E': f220 * sh[1] / tot, '209E': f220 * sh[2] / tot, '210E': f220 * sh[3] / tot, '211E': f220 * sh[4] / tot, '212E': f220 * sh[5] / tot * 1.0004,
      BCE: 900 + 300 * r(), '205I': 40 * r() };
    for (const c of CHANNELS) reg[c.key] += inc[c.key] || 0;
    const vals = CHANNELS.map(c => c.kind === 'spare' ? null : (Number.isInteger(Math.round(reg[c.key])) && c.volt === 400 && c.kind === 'line' ? Math.round(reg[c.key]) : Math.round(reg[c.key] * 100) / 100));
    if (n === days - 12) continue;                       // one date not entered
    if (n === days - 20) vals[CHANNELS.find(c => c.key === '212E').idx] = Math.round(vals[CHANNELS.find(c => c.key === '212E').idx] / 10); // missing digit
    if (n === days - 6) { const i = CHANNELS.find(c => c.key === 'L2I').idx; vals[i] = +(vals[i] + 3000).toFixed(2); } // one digit wrong
    aux += 120 + Math.round(r() * 80); vals[AUX.idx] = aux;
    rows.push({ row: rowNo++, ts: date + 'T08:30:00Z', by: 'demo', date, vals });
  }
  return rows;
}
