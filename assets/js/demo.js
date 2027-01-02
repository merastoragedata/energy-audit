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
    // two mornings read at another hour (3 h late, then 2 h early): every meter moves together, the loss does not
    const late = n === days - 30 ? 3 : n === days - 29 ? -2 : 0;
    if (late) CHANNELS.forEach(c => { const i = c.idx, x = inc[c.key]; if (vals[i] != null && x) vals[i] = Math.round((vals[i] + x * late / 24) * 100) / 100; });
    if (n === days - 12) continue;                       // one date not entered
    if (n === days - 20) vals[CHANNELS.find(c => c.key === '212E').idx] = Math.round(vals[CHANNELS.find(c => c.key === '212E').idx] / 10); // missing digit
    if (n === days - 6) { const i = CHANNELS.find(c => c.key === 'L2I').idx; vals[i] = +(vals[i] + 3000).toFixed(2); } // one digit wrong
    aux += 120 + Math.round(r() * 80); vals[AUX.idx] = aux;
    rows.push({ row: rowNo++, ts: date + 'T08:30:00Z', by: 'demo', date, vals });
  }
  return rows;
}

// ---------- demo maximum-loading register (synthetic) ----------
// 30 months: the months the demo readings cover take the energy-audit average as a base; earlier months
// follow a gently rising trend. Three planted mistakes show what the checks find.
import { MAXEL } from './channels.js';
import { Audit } from './engine.js';
export function demoMax(rows) {
  const a = new Audit(rows), rnd = mulberry(77), out = [];
  const avgOf = (e, ym) => { let mwh = 0, h = 0; for (const d of a.dates) { if (!d.startsWith(ym)) continue; const x = a.day(d); if (!x) continue; mwh += e.avg.reduce((s, k) => s + (x.inc[k] || 0), 0); h += 24 * x.gap; } return h ? mwh / h : null; };
  const last = a.dates.at(-1), months = [];
  for (let i = 29; i >= 0; i--) { const d = new Date(+last.slice(0, 4), +last.slice(5, 7) - 1 - i, 1); months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); }
  const base = {};
  for (const e of MAXEL) {
    months.forEach((ym, i) => {
      const au = avgOf(e, ym), b = base[e.id] ?? (base[e.id] = (avgOf(e, months.at(-2)) || (e.kind === 'ict' ? 300 : e.kind === 'l400' ? 450 : 90)));
      const avg = au ?? b * (0.72 + 0.28 * i / 29) * (0.92 + 0.16 * rnd());
      const MW = Math.round(avg * (1.18 + 0.3 * rnd())), kV = Math.round(e.kv === 400 ? 384 + 16 * rnd() : 210 + 10 * rnd());
      const MVAr = +(MW * (0.05 + 0.25 * rnd())).toFixed(2), S = Math.hypot(MW, MVAr), A = Math.round(S * 1000 / (Math.sqrt(3) * kV));
      const day = 1 + Math.floor(rnd() * 27), hh = 6 + Math.floor(rnd() * 13);
      out.push({ el: e.id, ym, A, MW, date: `${ym}-${String(day).padStart(2, '0')}`, time: `${String(hh).padStart(2, '0')}:00`, MVAr, kV, avg: au != null ? +(au * (0.99 + 0.02 * rnd())).toFixed(1) : '', by: 'demo' });
    });
  }
  // parallel twins peak together and share load almost equally, as on the real register
  for (const [x, y, sp] of [['ict1', 'ict2', 0.015], ['404', '407', 0.03], ['410', '413', 0.04], ['211', '212', 0.04]]) for (const ym of months) {
    const a = out.find(r => r.el === x && r.ym === ym), b = out.find(r => r.el === y && r.ym === ym); if (!a || !b) continue;
    const k = 1 - sp * rnd(); Object.assign(b, { MW: Math.round(a.MW * k), MVAr: +(a.MVAr * k).toFixed(2), A: Math.round(a.A * k), kV: a.kV, date: a.date, time: a.time });
  }
  const m1 = months.at(-2), m2 = months.at(-3);
  const f1 = out.find(r => r.el === '209' && r.ym === m1); if (f1) f1.A = +String(f1.A).split('').reverse().join('') || f1.A;        // amps typed back to front
  const f2 = out.find(r => r.el === '410' && r.ym === m2); if (f2 && f2.avg) f2.avg = +(f2.avg * 1.14).toFixed(1);                      // sheet average not matching the audit
  const f3 = out.find(r => r.el === '205' && r.ym === m1); if (f3 && f3.avg) f3.MW = Math.round(f3.avg * 0.8);                           // maximum below the month's average
  demoMin(out, a, months.slice(-14));
  return out;
}
/** Made-up minimum loads for the last months: in the early hours of the lightest day, never above that day's average. */
function demoMin(out, a, months) {
  const rnd = mulberry(91);
  for (const e of MAXEL) for (const ym of months) {
    const r = out.find(x => x.el === e.id && x.ym === ym); if (!r) continue;
    let lo = null; for (const d of a.dates) { if (!d.startsWith(ym)) continue; const x = a.day(d); if (!x || !x.gap) continue; const mw = e.avg.reduce((s, k) => s + (x.inc[k] || 0), 0) / (24 * x.gap); if (mw > 0 && (!lo || mw < lo.mw)) lo = { d, mw }; }
    const two = n => String(n).padStart(2, '0'), day = () => `${ym}-${two(1 + Math.floor(rnd() * 27))}`, base = lo ? Math.min(lo.mw, r.MW) : r.MW * 0.5;
    const mnMW = +(base * (0.5 + 0.3 * rnd())).toFixed(1), mnKV = Math.round(e.kv * (1.0 + 0.03 * rnd())), mnMVAr = +(mnMW * (0.08 + 0.2 * rnd())).toFixed(1);
    Object.assign(r, { mnMW, mnKV, mnMVAr, mnA: Math.round(Math.hypot(mnMW, mnMVAr) * 1000 / (Math.sqrt(3) * mnKV)), mnDate: lo ? lo.d : day(), mnTime: `${two(1 + Math.floor(rnd() * 4))}:00`,
      hiMVAr: +(Math.max(r.MVAr, mnMVAr) * (1.05 + 0.25 * rnd())).toFixed(1), hiDate: lo ? lo.d : day(), ct: e.kv === 400 ? '2000/1' : '1000/1' });
  }
}
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// generic demo meter details and form help (no real serials)
export function demoMeters() {
  return ['404', '407', 'H1', 'L1', '205'].map((b, i) => ({ Key: 'meter.' + b, Value: JSON.stringify({ make: 'Demo ABT meter', serial: 'DEMO-' + String(i + 1).padStart(4, '0'), mf: '1', note: 'Sample details for the demo' }) }));
}
export function demoForm() {
  const items = CHANNELS.map(c => ({ title: c.name, help: `Enter the cumulative ${c.dir === 'I' ? 'import' : 'export'} MWh shown on the meter, with two decimals (for example 12345.67).` }));
  items.push({ title: AUX.name, help: 'Enter the cumulative kWh on the station-supply meter.' });
  return { title: 'Daily meter readings (demo)', description: '', items };
}
