// Monthly report: the five report tabs of the Energy Audit workbook, filled from the readings.
// Layout and formatting come from assets/report (made from the workbook, no meter data in it).
// The Excel download is the same workbook layout, with live formulas and the readings written in.

import { placeLabels } from './labels.js';
import { vals as VALS } from './vals.js';
const BASE = new URL('../report/', import.meta.url);
let cache;
export async function loadReport() {
  if (!cache) cache = Promise.all([
    fetch(new URL('layout.json', BASE)).then(r => { if (!r.ok) throw new Error('Report layout missing'); return r.json(); }),
    fetch(new URL('template.xlsx', BASE)).then(r => { if (!r.ok) throw new Error('Report template missing'); return r.arrayBuffer(); })
  ]).then(([layout, tpl]) => ({ layout, tpl })).catch(e => { cache = null; throw e; });
  return cache;
}

// ---------- which reading goes where ----------
const L = (r, c) => `${r},${c}`;
const IN = {                                   // per tab: month cell, columns [cur I, last I, cur E, last E], rows → bay
  'Energy audit Lines': { month: [4, 11], cols: [6, 7, 11, 12], rows: { 8: '404', 9: '407', 10: '410', 11: '413', 15: '205', 16: '206', 17: '209', 18: '210', 19: '211', 20: '212' } },
  'Energy audit-ICT': { month: [5, 11], cols: [6, 7, 11, 12], rows: { 9: 'L1', 10: 'L2', 11: 'H1', 12: 'H2' } },
  'SS & BUS LOSS': { month: [1, 8], cols: [4, 5, 9, 10], rows: { 6: '404', 7: '407', 8: '410', 9: '413', 12: 'H1', 13: 'H2', 15: 'L1', 16: 'L2', 19: '205', 20: '206', 21: '209', 22: '210', 23: '211', 24: '212' } },
  'Energy Balance Lines': { month: [3, 17], link: { from: 'Energy audit Lines', map: [[7, 10, 8, 10], [8, 10, 9, 10], [9, 10, 10, 10], [10, 10, 11, 10], [7, 18, 8, 15], [8, 18, 9, 15], [9, 18, 10, 15], [10, 18, 11, 15]] } },
  'Energy Balance ICT': { month: [4, 17], link: { from: 'Energy audit-ICT', map: [[9, 10, 9, 10], [10, 10, 10, 10], [11, 10, 11, 10], [12, 10, 12, 10], [9, 18, 9, 15], [10, 18, 10, 15], [11, 18, 11, 15], [12, 18, 12, 15]] } }
};
export const MAIN = 'MONTHLY MWh Data';
export const TAB_ORDER = [MAIN, 'Monthly Overview', ...Object.keys(IN)];
export const TAB_LABEL = { [MAIN]: 'Monthly Energy Audit', 'Monthly Overview': 'Monthly Overview' };
const serialD = iso => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5);

const serial = (y, m) => Math.round((Date.UTC(y, m - 1, 1) - Date.UTC(1899, 11, 30)) / 864e5);

// readings of one month → the input cells of every tab, then every formula worked out
export function fillReport(layout, a, y, m, opt = {}) {
  const r = a.month(y, m); if (!r) return null;
  const by = Object.fromEntries(r.rows.map(x => [x.key, x]));
  const curOf = x => x.reg != null && Math.abs(x.start + x.reg - x.end) > 1e-6 ? x.start + x.reg : x.end;   // the reading itself: an assessment never changes it
  const days = new Date(y, m, 0).getDate(); MONTH_DAYS = days; const MU = k => (by[k]?.mwh || 0) / 1000;
  const bayMU = b => /^H\d/.test(b) ? MU(b + 'E') : /^L\d/.test(b) ? MU(b + 'I') : Math.abs(MU(b + 'I') - MU(b + 'E'));
  const slot = key => {
    const [h, t] = key.split('.');
    if (key === 'month') return serial(y, m);
    if (key === 'monthEnd') return serialD(r.end);
    if (key === 'prevEnd') return serialD(r.start);
    if (key === 'preparedBy') return 'PREPARED BY : ' + (opt.preparedBy || '');
    if (key === 'days') return days;
    if (h === 'day') {   // one day of the month: day number, average load (MW), substation loss (fraction)
      const [, n, f] = key.split('.'); if (+n > days) return null;
      const x = a.day(`${y}-${String(m).padStart(2, '0')}-${String(n).padStart(2, '0')}`); if (!x) return null;
      return f === 'd' ? +n : f === 'load' ? (x.full ? x.loadMW : null) : x.bal.SS.loss == null ? null : x.bal.SS.loss / 100;
    }
    if (key === 'load') return r.loadMW;
    if (h === 'meter') return (opt.meters || {})[t] || 'MAKE - ELITE 440 SECURE';
    if (h === 'mu') return bayMU(t);
    if (h === 'mw') return bayMU(t) * 1000 / (24 * days);
    if (h === 'ict') return t === 'loss' ? (r.ict.loss ?? 0) / 100 : r.ict[t];
    if (['ss', 'b4', 'b2'].includes(h)) { const b = r.bal[h.toUpperCase()]; return t === 'loss' ? (b.loss ?? 0) / 100 : b[t]; }
    const x = by[h]; if (!x || x.start == null || x.end == null) return null;   // a reading: 404I.prev / 404I.cur
    return t === 'prev' ? x.start : curOf(x);
  };
  const out = {}, notes = [], formulas = {}, asmOf = x => x && Math.abs(x.asm || 0) > 1e-9 ? +x.asm.toFixed(3) : 0;
  const aset = r.rows.filter(asmOf); if (aset.length) notes.push(`Assessment added to the reading difference: ${aset.map(x => `${x.name} ${asmOf(x)} MWh`).join(', ')}.`);
  for (const sh of layout.sheets) {
    const spec = IN[sh.name], v = {}; if (!spec) continue;
    v[L(...spec.month)] = serial(y, m);
    const fx = formulas[sh.name] = {};
    if (spec.rows) for (const [row, bay] of Object.entries(spec.rows)) {
      ['I', 'E'].forEach((d, j) => {
        const x = by[bay + d]; if (!x || x.start == null || x.end == null) return;
        // a meter rollover: show the closing reading as it counts on, so Current − Last gives the energy
        const cur = curOf(x);
        if (cur !== x.end && sh.name === 'SS & BUS LOSS' && d === 'I') notes.push(`${x.name}: meter rolled over; closing reading shown as ${cur.toFixed(2)} (${x.end.toFixed(2)} + ${a.s.rollover}).`);
        // these tabs have no assessment column: it is added in the MU cell, so every tab gives the same final MU
        const ak = L(+row, spec.cols[j * 2] + 4); if (asmOf(x) && sh.cells[ak]?.[2]) fx[ak] = `${sh.cells[ak][2]}+${asmOf(x)}/1000`;
        v[L(+row, spec.cols[j * 2])] = cur; v[L(+row, spec.cols[j * 2 + 1])] = x.start;
      });
    }
    out[sh.name] = v;
  }
  const vals = {};
  const evalSheet = name => {
    if (vals[name]) return vals[name];
    const sh = layout.sheets.find(s => s.name === name), v = { ...(out[name] || {}) }, done = {};
    const spec = IN[name] || {};
    for (const [k, c] of Object.entries(sh.cells)) if (c[3]) { v[k] = slot(c[3]);
      const q = name === MAIN && /^(\w+[IE])\.cur$/.exec(c[3]), z = q && asmOf(by[q[1]]); if (z) { const [r0, c0] = k.split(',').map(Number); v[L(r0, c0 + 2)] = z; } }   // the workbook's Assessment column
    if (spec.link) { const src = evalSheet(spec.link.from); for (const [r1, c1, r2, c2] of spec.link.map) v[L(r1, c1)] = src[L(r2, c2)] ?? 0; }
    const get = k => {
      if (k in done) return done[k];
      const cell = sh.cells[k];
      if (cell && cell[2]) { done[k] = 0; done[k] = calc(formulas[name]?.[k] || cell[2], get); return done[k]; }
      const x = k in v ? v[k] : cell ? cell[0] : null;
      return done[k] = x;
    };
    for (const k of Object.keys(sh.cells)) get(k);
    for (const k of Object.keys(v)) get(k);
    return vals[name] = done;
  };
  for (const n of TAB_ORDER) evalSheet(n);
  return { r, vals, formulas, notes, label: monthName(y, m), y, m };
}
export const monthName = (y, m) => new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long' }) + ' - ' + y;

// tiny formula engine for the workbook's own formulas: + - * / ( ) SUM, cells and ranges
const colN = s => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colA = n => { let s = ''; while (n) { const q = (n - 1) % 26; s = String.fromCharCode(65 + q) + s; n = (n - 1 - q) / 26; } return s; };
function calc(f, get) {
  const t = f.match(/"[^"]*"|[A-Z]+\d+(?::[A-Z]+\d+)?|\d+(?:\.\d+)?|SUM|IF|[-+*/(),]/g) || []; let i = 0;
  const ref = s => { const m = s.match(/([A-Z]+)(\d+)/); return [+m[2], colN(m[1])]; };
  const num = x => typeof x === 'number' && isFinite(x) ? x : 0;
  const N = x => x == null ? 0 : x;
  const atom = () => {
    const k = t[i++];
    if (k === '(') { const x = expr(); i++; return x; }
    if (k && k[0] === '"') return null;
    if (k === 'IF') { i++; const c = expr(); i++; const a = expr(); let b = null; if (t[i] === ',') { i++; b = expr(); } i++; return c ? a : b; }
    if (k === '-') return -atom();
    if (k === '+') return atom();
    if (k === 'SUM') { i++; let s = 0; for (;;) { const a = t[i]; if (a === ')') { i++; break; } if (a === ',') { i++; continue; }
      if (/^[A-Z]+\d+:[A-Z]+\d+$/.test(a)) { i++; const [p, q] = a.split(':').map(ref); for (let r = p[0]; r <= q[0]; r++) for (let c = p[1]; c <= q[1]; c++) s += num(get(L(r, c))); } else s += expr(); }
      return s; }
    if (/^[A-Z]+\d+$/.test(k)) return num(get(L(...ref(k))));
    return parseFloat(k) || 0;
  };
  const term = () => { let x = atom(); while (t[i] === '*' || t[i] === '/') { const o = t[i++], y = atom(); x = o === '*' ? N(x) * N(y) : N(y) ? N(x) / N(y) : NaN; } return x; };
  const expr = () => { let x = term(); while (t[i] === '+' || t[i] === '-') { const o = t[i++], y = term(); x = o === '+' ? N(x) + N(y) : N(x) - N(y); } return x; };
  return expr();
}

let MONTH_DAYS = 30;
// ---------- number formats ----------
export function fmtCell(v, nf) {
  if (v == null || v === '') return '';
  if (typeof v !== 'number') return String(v);
  if (!isFinite(v)) return '#DIV/0!';
  if (/d.*mmm.*yyyy/.test(nf)) { const d = new Date(Date.UTC(1899, 11, 30) + v * 864e5); return `${d.getUTCDate()}-${d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}-${d.getUTCFullYear()}`; }
  if (nf === 'mmmm - yyyy') { const d = new Date(Date.UTC(1899, 11, 30) + v * 864e5); return d.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }) + ' - ' + d.getUTCFullYear(); }
  const pct = nf.endsWith('%'), dec = (nf.match(/\.(0+)/) || [, ''])[1].length;
  if (/^#,##0(\.0+)?$/.test(nf)) return v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  if (/^0+(\.0+)?%?$/.test(nf)) { const s = (pct ? v * 100 : v).toFixed(dec); return (nf.startsWith('00') && !pct ? s.padStart(nf.length, '0') : s) + (pct ? '%' : ''); }
  if (Number.isInteger(v)) return String(v);
  return String(+v.toPrecision(Math.abs(v) >= 1 ? 11 : 9));
}
// a data bar: the full cell is the bay's capacity (MW, or the month's energy at full capacity in MU);
// a rule without a capacity scales to the largest value in its cells. Returned as [percent, colour].
function barFill(sh, r, c, v, vals) {
  for (const rule of sh.cf) {
    if (!rule.bar || !inRef(rule.ref, r, c) || typeof v !== 'number' || !isFinite(v)) continue;
    let mx;
    if (rule.cap) mx = rule.unit === 'MU' ? rule.cap * 24 * MONTH_DAYS / 1000 : rule.cap;
    else {
      if (!rule._max || rule._vals !== vals) { let m = 0; for (const k of Object.keys(sh.cells)) { const [rr, cc] = k.split(',').map(Number); if (inRef(rule.ref, rr, cc)) { const x = vals ? vals[k] : null; if (typeof x === 'number' && isFinite(x)) m = Math.max(m, Math.abs(x)); } } rule._max = m || 1; rule._vals = vals; }
      mx = rule._max;
    }
    const pc = Math.max(0, Math.min(100, 100 * Math.abs(v) / mx)); if (pc < 0.5) return null;
    return [pc, rule.bar];
  }
  return null;
}

// ---------- charts in a sheet: drawn as SVG from the sheet's cells (the Excel file has the same charts) ----------
const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function nice(lo, hi, n = 4) {
  if (!(hi > lo)) hi = lo + 1;
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= raw) || raw;
  const a = Math.floor(lo / st) * st, b = Math.ceil(hi / st) * st, t = []; for (let x = a; x <= b + st / 2; x += st) t.push(+x.toFixed(10));
  return { a, b, t };
}
export function chartSVG(ch, get, W, H, o = {}) {
  const showV = o.values ?? true, F = `font-family:${(o.font || REPORT_FONT).replace(/"/g, "'")}`, ink = '#0F172A', sub = '#334155', grid = '#CBD5E1';
  const num = k => { const v = get(k); return typeof v === 'number' && isFinite(v) ? v : null; };
  const lab = c => typeof c === 'string' && /^\d+,\d+$/.test(c) ? (get(c) ?? '') : c;
  let g = '';
  const text = (x, y, t, o = {}) => `<text x="${x}" y="${y}" font-size="${o.sz || 11}" fill="${o.c || sub}" text-anchor="${o.a || 'start'}"${o.b ? ' font-weight="600"' : ''}>${esc(t)}</text>`;
  const legend = (items, x, y) => { let s = ''; for (const [t, c, line] of items) { s += line ? `<line x1="${x}" y1="${y - 4}" x2="${x + 14}" y2="${y - 4}" stroke="${c}" stroke-width="2.5"/><circle cx="${x + 7}" cy="${y - 4}" r="3" fill="#fff" stroke="${c}" stroke-width="2"/>` : `<rect x="${x}" y="${y - 10}" width="12" height="12" rx="2" fill="${c}"/>`; s += text(x + 18, y, t, { sz: 11, c: ink }); x += 26 + t.length * 6.2; } return s; };
  if (ch.type === 'combo') {
    const cats = ch.cats.map(lab), bars = ch.series.find(x => x.kind === 'bar'), line = o.loss === false ? null : ch.series.find(x => x.kind === 'line');
    const bv = bars.keys.map(num), lv = line ? line.keys.map(num) : [], idx = cats.map((c, i) => i).filter(i => cats[i] !== '' && cats[i] != null);
    const pl = 48, pr = line ? 52 : 14, pt = 30, pb = 26, w = W - pl - pr, hh = H - pt - pb;
    const bvals = idx.map(i => bv[i]).filter(x => x != null), lvals = idx.map(i => lv[i]).filter(x => x != null);
    const ya = nice(0, Math.max(1, ...bvals) * (showV ? 1.18 : 1.08)), lp = lvals.map(x => x * 100).sort((p, q) => p - q), q = f => lp.length ? lp[Math.min(lp.length - 1, Math.floor(f * lp.length))] : 0;
    // a stray day (a reading error) should not flatten the month: the axis follows the bulk of the days, outliers sit on the edge as triangles
    const lo = Math.min(0, q(0.1) - 0.5), hi = Math.max(1, q(0.9) + 0.5), yb = nice(lo, hi);
    const Y = v => pt + hh - (v - ya.a) / (ya.b - ya.a) * hh, Y2 = v => pt + hh - (v - yb.a) / (yb.b - yb.a) * hh;
    const n = Math.max(idx.length, 1), bw = w / n;
    for (const t of ya.t) g += `<line x1="${pl}" x2="${pl + w}" y1="${Y(t)}" y2="${Y(t)}" stroke="${grid}" stroke-dasharray="2 3"/>` + text(pl - 6, Y(t) + 4, String(t), { a: 'end', sz: 10 });
    if (line) for (const t of yb.t) g += text(pl + w + 6, Y2(t) + 4, t + '%', { sz: 10 });
    idx.forEach((i, j) => { const x = pl + j * bw; if (bv[i] != null) g += `<rect x="${(x + bw * 0.18).toFixed(1)}" y="${Y(bv[i]).toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${(Y(ya.a) - Y(bv[i])).toFixed(1)}" rx="1.5" fill="${bars.color}"/>`;
      if (n <= 16 || j % 2 === 0) g += text(x + bw / 2, pt + hh + 16, cats[i], { a: 'middle', sz: 10 }); });
    if (line && yb.a < 0) g += `<line x1="${pl}" x2="${pl + w}" y1="${Y2(0)}" y2="${Y2(0)}" stroke="${sub}" stroke-width="0.8"/>`;
    // values above the bars, level, on two alternating heights when the bars are close
    // values on the bars only (the MW), placed so no two touch; crowded ones are skipped
    if (showV) { const xs = idx.map((i, j) => pl + j * bw + bw / 2); g += placeLabels(idx.map(i => bv[i]), j => xs[j], Y, v => String(Math.round(v)), { top: 2, bottom: pt + hh, cw: 5.4, h: 9.5, gapUp: 3, gapDn: 12, style: `font-size:9.5px;font-weight:600;fill:${ink}` }); }
    if (line) {
      const pts = idx.map((i, j) => lv[i] == null ? null : [pl + j * bw + bw / 2, Y2(Math.max(yb.a, Math.min(yb.b, lv[i] * 100))), lv[i] * 100 > yb.b ? 1 : lv[i] * 100 < yb.a ? -1 : 0]).filter(Boolean);
      g += `<polyline fill="none" stroke="${line.color}" stroke-width="2" stroke-linejoin="round" points="${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}"/>`;
      for (const [x, y, o] of pts) g += o ? `<path d="M${x - 4},${y + (o > 0 ? 6 : -6)}L${x + 4},${y + (o > 0 ? 6 : -6)}L${x},${y}Z" fill="${line.color}"/>` : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="#fff" stroke="${line.color}" stroke-width="1.6"/>`;
    }
    g += legend(line ? [[bars.name, bars.color], [line.name, line.color, 1]] : [[bars.name, bars.color]], pl, 18);
  } else if (ch.type === 'cbar') {
    const cats = ch.cats.map(lab), S = ch.series.map(x => ({ ...x, v: x.keys.map(num) }));
    const pl = 48, pr = 12, pt = 34, pb = 28, w = W - pl - pr, hh = H - pt - pb;
    const ya = nice(0, Math.max(1, ...S.flatMap(x => x.v.filter(v => v != null))) * 1.12);
    const Y = v => pt + hh - (v - ya.a) / (ya.b - ya.a) * hh, gw = w / cats.length, bw = gw * 0.7 / S.length;
    for (const t of ya.t) g += `<line x1="${pl}" x2="${pl + w}" y1="${Y(t)}" y2="${Y(t)}" stroke="${grid}" stroke-dasharray="2 3"/>` + text(pl - 6, Y(t) + 4, String(t), { a: 'end', sz: 10 });
    cats.forEach((c, i) => {
      S.forEach((se, j) => { const v = se.v[i]; if (v == null) return; const x = pl + i * gw + gw * 0.15 + j * bw;
        g += `<rect x="${x.toFixed(1)}" y="${Y(v).toFixed(1)}" width="${(bw - 3).toFixed(1)}" height="${(Y(0) - Y(v)).toFixed(1)}" rx="2" fill="${se.color}"/>` + (showV ? text(x + (bw - 3) / 2, Y(v) - 4, v.toFixed(1), { a: 'middle', sz: 9.5, c: ink, b: 1 }) : ''); });
      g += text(pl + i * gw + gw / 2, pt + hh + 17, c, { a: 'middle', sz: 10.5, c: ink });
    });
    g += legend(S.map(x => [x.name, x.color]), pl, 18);
  } else if (ch.type === 'donut') {
    const cats = ch.cats.map(lab), se = ch.series[0], v = se.keys.map(num).map(x => Math.max(0, x || 0)), tot = v.reduce((a, b) => a + b, 0) || 1;
    const R = Math.min(H * 0.38, W * 0.2), cx = R + 18, cy = H / 2 + 4, r0 = R * 0.58;
    let a = -Math.PI / 2;
    v.forEach((x, i) => { const b = a + 2 * Math.PI * x / tot, big = b - a > Math.PI ? 1 : 0, P = (rr, t) => `${(cx + rr * Math.cos(t)).toFixed(2)},${(cy + rr * Math.sin(t)).toFixed(2)}`;
      if (x > 0) g += `<path d="M${P(R, a)}A${R},${R} 0 ${big} 1 ${P(R, b - 1e-4)}L${P(r0, b - 1e-4)}A${r0},${r0} 0 ${big} 0 ${P(r0, a)}Z" fill="${se.colors[i]}" stroke="#fff" stroke-width="1.5"/>`; a = b; });
    g += text(cx, cy - 2, tot.toFixed(1), { a: 'middle', sz: 15, c: ink, b: 1 }) + text(cx, cy + 14, 'MU', { a: 'middle', sz: 10 });
    const lx = cx + R + 22, step = Math.min(22, (H - 20) / cats.length);
    cats.forEach((c, i) => { const y = H / 2 - (cats.length - 1) * step / 2 + i * step + 4;
      g += `<rect x="${lx}" y="${y - 9}" width="10" height="10" rx="2" fill="${se.colors[i]}"/>` + text(lx + 16, y, String(c).replace(/^220 KV KARJAT – /, ''), { sz: 10.5, c: ink })
        + text(W - 10, y, `${(100 * v[i] / tot).toFixed(1)}%`, { a: 'end', sz: 10.5, c: ink, b: 1 }); });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block;${F}">${g}</svg>`;
}

function cfFill(sh, r, c, v) {
  for (const rule of sh.cf) {
    if (rule.bar || !inRef(rule.ref, r, c) || typeof v !== 'number' || !isFinite(v)) continue;
    const [lo, hi] = rule.f, inside = v >= lo && v <= hi;
    if ((rule.op === 'between' && inside) || (rule.op === 'notBetween' && !inside)) return rule.bg;
  }
  return null;
}
const inRef = (ref, r, c) => ref.split(' ').some(p => { const [a, b = a] = p.split(':'); const x = a.match(/([A-Z]+)(\d+)/), y = b.match(/([A-Z]+)(\d+)/); return r >= +x[2] && r <= +y[2] && c >= colN(x[1]) && c <= colN(y[1]); });

// ---------- on screen and print: the sheet as a table, same widths, borders, fills ----------
// the report fonts, as the Belwandi audit: Arial for text (Arimo, the same metrics) and Oswald for headings.
// Served with the portal, so screen, PDF and print look the same everywhere.
export const REPORT_FONT = `'Arimo Rep',Arial,Helvetica,sans-serif`;
export const HEAD_FONT = `'Oswald Rep','Oswald',Impact,sans-serif`;
const bw = (st, color) => { const x = BW[st] || BW.thin; return color ? x.replace(/#[0-9a-f]+$/i, color) : x; };
const fontOf = (s, osw) => osw || s.f === 'Oswald' ? `${s.i ? 'italic ' : ''}${s.b ? 600 : 500} ${s.sz || 10}pt ${HEAD_FONT}` : `${s.i ? 'italic ' : ''}${s.b ? 700 : 400} ${s.sz || 10}pt ${REPORT_FONT}`;
const BW = { thin: '1px solid #000', medium: '1px solid #000', thick: '1px solid #000', hair: '1px solid #888', dotted: '1px dotted #000', dashed: '1px dashed #000', double: '1px solid #000' };
// view options for the main sheet: hide the spare bays and / or the meter-info column
// spare bays and meter info start hidden (a new key, so an older "shown" choice does not bring them back)
export const VIEW = (() => { try { return { spare: false, meter: false, ssloss: false, ...JSON.parse(localStorage.getItem('kea.rep.view2') || '{}') }; } catch { return { spare: false, meter: false, ssloss: false }; } })();
export const saveView = () => localStorage.setItem('kea.rep.view2', JSON.stringify(VIEW));
export function hiddenOf(sh, view = VIEW) {
  const hr = sh.rows.map(x => !!x.hide), hc = sh.cols.map(x => !!x.hide);
  if (sh.opts && !view.spare) sh.opts.spare.forEach(r => { hr[r - 1] = true; });
  if (sh.opts && !view.meter) sh.opts.meter.forEach(c => { hc[c - 1] = true; });
  return { hr, hc };
}
export function sheetHTML(layout, name, vals, view = VIEW) {
  const sh = layout.sheets.find(s => s.name === name), st = layout.styles, { hr, hc } = hiddenOf(sh, view);
  const vr = hr.map((x, i) => !x ? i + 1 : 0).filter(Boolean), vc = hc.map((x, i) => !x ? i + 1 : 0).filter(Boolean);
  // a region's outline sits on its last row / column; when those are hidden, the last visible one carries it
  // the bay-name column takes the width of the hidden meter-info column, so names stay on one line
  const cwid = sh.cols.map(x => x.w); if (sh.opts && !view.meter) sh.opts.meter.forEach(c => { cwid[1] += cwid[c - 1]; });
  const runR = r => { let e = r; while (e < hr.length && hr[e]) e++; return e; }, runC = c => { let e = c; while (e < hc.length && hc[e]) e++; return e; };
  const cover = new Set(), span = {};
  for (const [r1, c1, r2, c2] of sh.merges) {
    let rs = 0, cs = 0; for (let r = r1; r <= r2; r++) if (vr.includes(r)) rs++; for (let c = c1; c <= c2; c++) if (vc.includes(c)) cs++;
    // a merge that starts in a hidden row or column is drawn from its first visible cell, with the first cell's value and style
    const ar = vr.find(r => r >= r1 && r <= r2), ac = vc.find(c => c >= c1 && c <= c2);
    if (ar == null || ac == null) continue;
    span[L(ar, ac)] = [rs, cs, r2, c2, L(r1, c1)];
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (r !== ar || c !== ac) cover.add(L(r, c));
  }
  const width = vc.reduce((s, c) => s + cwid[c - 1], 0);
  const isMain = name === MAIN, isOv = name === 'Monthly Overview'; let zebra = 0, inBody = false, done = false; const fits = {};
  let h = `<table class="xl${isMain ? ' xl-main' : ''}" style="width:${width}px"><colgroup>${vc.map(c => `<col style="width:${cwid[c - 1]}px">`).join('')}</colgroup><tbody>`;
  for (const r of vr) {
    // a row of one fill (a title band) is painted on the row too, so no hairline shows between its cells when scaled
    const rb = [...new Set(vc.filter(c => !cover.has(L(r, c))).map(c => (st[(sh.cells[L(r, c)] || [0, 0])[1]] || {}).bg || ''))];
    // the main sheet: section bands (400 kV bays, ICTs, 220 kV bays) ruled off, bay rows in soft alternate shading
    let cls = '';
    if (isMain && !done) {
      const t0 = String((sh.cells[L(r, vc[0])] || [''])[0] ?? '');
      if (/SUBSTATION AS A UNIT|TOTAL/i.test(t0)) done = true;
      else if (rb.length === 1 && rb[0] && /BAYS|SIDE|ICTs/i.test(t0)) { cls = 'band'; inBody = true; zebra = 0; }
      else if (inBody && t0.trim()) cls = zebra++ % 2 ? 'zb' : 'za';
    }
    h += `<tr${cls ? ` class="${cls}"` : ''} style="height:${sh.rows[r - 1].h}px${rb.length === 1 && rb[0] ? `;background:${rb[0]}` : ''}">`;
    for (const c of vc) {
      const k = L(r, c); if (cover.has(k)) continue;
      const sp = span[k], src = sp ? sp[4] : k;
      const cell = sh.cells[src] || [null, 0], s = st[cell[1]] || {};
      const v = vals && src in vals ? vals[src] : cell[0];
      // a merged block takes its outer borders from its edge cells
      const edge = sp ? (rr, cc) => st[(sh.cells[L(rr, cc)] || [0, 0])[1]] || {} : null;
      const cellSt = (rr, cc) => st[(sh.cells[L(rr, cc)] || [0, 0])[1]] || {};
      const lastR = runR(sp ? sp[2] : r), lastC = runC(sp ? sp[3] : c);
      const bt = s.bt, bl = s.bl, eb = lastR !== (sp ? sp[2] : r) && cellSt(lastR, c).bb ? cellSt(lastR, c) : sp ? edge(sp[2], c) : s,
        er = lastC !== (sp ? sp[3] : c) && cellSt(r, lastC).br ? cellSt(r, lastC) : sp ? edge(r, sp[3]) : s;
      const bb = eb.bb || s.bb, br = er.br || s.br, bbc = eb.bb ? eb.bbc : s.bbc, brc = er.br ? er.brc : s.brc;
      const bg = cfFill(sh, r, c, v) || s.bg, bar = barFill(sh, r, c, v, vals);
      const ind = s.in ? `padding-${s.h === 'right' ? 'right' : 'left'}:${3 + s.in * 9}px` : '';
      const css = [`font:${fontOf(s, isOv)};font-variant-numeric:tabular-nums`, ind, bar ? 'position:relative' : '',
        s.c && s.c !== '#000000' ? `color:${s.c}` : '', s.u ? 'text-decoration:underline' : '', bg && bg !== '#FFFFFF' ? `background:${bg}` : '',
        bt ? `border-top:${bw(bt, s.btc)}` : '', bb ? `border-bottom:${bw(bb, bbc)}` : '', bl ? `border-left:${bw(bl, s.blc)}` : '', br ? `border-right:${bw(br, brc)}` : '',
        `text-align:${s.h === 'centerContinuous' ? 'center' : s.h || (typeof v === 'number' ? 'right' : 'left')}`,
        `vertical-align:${s.v === 'top' ? 'top' : s.v === 'center' ? 'middle' : 'bottom'}`, s.w ? 'white-space:normal' : ''].filter(Boolean).join(';');
      const ch = (sh.charts || []).find(x => x.at[0] === r && x.at[1] === c);
      if (ch) {
        let cw = 0, chh = 0; for (const cc of vc) if (cc >= ch.at[1] && cc <= ch.at[3]) cw += cwid[cc - 1]; for (const rr of vr) if (rr >= ch.at[0] && rr <= ch.at[2]) chh += sh.rows[rr - 1].h;
        h += `<td${sp ? `${sp[0] > 1 ? ` rowspan="${sp[0]}"` : ''}${sp[1] > 1 ? ` colspan="${sp[1]}"` : ''}` : ''} style="${css};padding:0">${chartSVG(ch, k => vals && k in vals ? vals[k] : (sh.cells[k] || [])[0], cw, chh, { font: isOv ? HEAD_FONT : undefined, values: VALS.on, loss: false })}</td>`;
        continue;
      }
      const txt = isOv && typeof v === 'string' ? v.replace(/\s+and substation loss/i, '') : fmtCell(v, s.nf || 'General');
      // nothing clips: numbers and the longest word of wrapped text shrink to fit their cell (Excel's "shrink to fit")
      let fit = '';
      if (txt) { let cw = 0; for (const cc of vc) if (cc >= c && cc <= (sp ? sp[3] : c)) cw += cwid[cc - 1];
        const px = (s.sz || 10) * 4 / 3, need = (typeof v === 'number' || !s.w ? txt : txt.split(/\s+/).reduce((a, b) => b.length > a.length ? b : a, '')).length * px * (s.b ? 0.6 : 0.56) + 6;
        if (typeof v !== 'number' && !s.w) { fit = ''; } else
        if (need > cw) { const pt = Math.max(6, (s.sz || 10) * cw / need); fit = `;font-size:${pt.toFixed(1)}pt`; fits[src] = pt; } }
      const body = txt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/ {2,}/g, m => '&nbsp;'.repeat(m.length));
      // a data bar is a plain box behind the number (no gradient: gradients print as black blocks on some phones)
      h += `<td${sp ? `${sp[0] > 1 ? ` rowspan="${sp[0]}"` : ''}${sp[1] > 1 ? ` colspan="${sp[1]}"` : ''}` : ''} style="${css}${fit}">${bar ? `<i class="dbar" style="position:absolute;left:1px;top:3px;bottom:3px;width:calc(${bar[0].toFixed(1)}% - 2px);background:${bar[1]};border-radius:2px"></i><span style="position:relative">${body}</span>` : body}</td>`;
    }
    h += '</tr>';
  }
  return { html: h + '</tbody></table>', width, height: vr.reduce((s, r) => s + sh.rows[r - 1].h, 0), fits };
}

// ---------- the Excel file ----------
const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
export async function unzip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf); let e = buf.byteLength - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const files = [];
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), raw = u8.subarray(start, start + csize);
    const data = method === 0 ? raw : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    files.push({ name, data });
  }
  return files;
}
export function zip(files) {
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 0, true); h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    cen.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + f.data.length;
  }
  const cs = cen.reduce((s, x) => s + x.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
export async function reportXLSX(rep, filled, view = VIEW) {
  const { layout, tpl } = rep, files = await unzip(tpl.slice(0)), dec = new TextDecoder(), enc = new TextEncoder();
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  // a copy of a cell style with a smaller font, made once per style and size
  const stf = files.find(x => x.name === 'xl/styles.xml'), sdoc = stf ? new DOMParser().parseFromString(dec.decode(stf.data), 'application/xml') : null, made = {};
  const fontsEl = sdoc?.getElementsByTagNameNS(NS, 'fonts')[0], xfsEl = sdoc?.getElementsByTagNameNS(NS, 'cellXfs')[0];
  const shrinkXf = (xi, pt) => {
    if (!sdoc) return xi; const sz = Math.max(6, Math.floor(pt * 0.94 * 2) / 2), key = xi + '|' + sz; if (made[key] != null) return made[key];
    const xfs = [...xfsEl.getElementsByTagNameNS(NS, 'xf')], xf = xfs[xi]; if (!xf) return xi;
    const fonts = [...fontsEl.getElementsByTagNameNS(NS, 'font')], font = fonts[+(xf.getAttribute('fontId') || 0)].cloneNode(true);
    let szEl = font.getElementsByTagNameNS(NS, 'sz')[0]; if (!szEl) { szEl = sdoc.createElementNS(NS, 'sz'); font.insertBefore(szEl, font.firstChild); }
    szEl.setAttribute('val', String(sz)); fontsEl.appendChild(font); fontsEl.setAttribute('count', String(fonts.length + 1));
    const nx = xf.cloneNode(true); nx.setAttribute('fontId', String(fonts.length)); nx.setAttribute('applyFont', '1'); xfsEl.appendChild(nx); xfsEl.setAttribute('count', String(xfs.length + 1));
    return made[key] = xfs.length;
  };
  for (const [i, sh] of layout.sheets.entries()) {
    const f = files.find(x => x.name === `xl/worksheets/sheet${i + 1}.xml`); if (!f) continue;
    const doc = new DOMParser().parseFromString(dec.decode(f.data), 'application/xml'), data = doc.getElementsByTagNameNS(NS, 'sheetData')[0];
    const rows = {}; for (const r of data.getElementsByTagNameNS(NS, 'row')) rows[r.getAttribute('r')] = r;
    const vals = filled.vals[sh.name];
    for (const [k, v] of Object.entries(vals)) {
      const cell = sh.cells[k]; if (cell && cell[0] === v && !cell[2]) continue;   // unchanged text or constant
      const str = typeof v === 'string';
      if (!str && (typeof v !== 'number' || !isFinite(v))) continue;
      const [r, c] = k.split(',').map(Number), ref = colA(c) + r;
      let row = rows[r];
      if (!row) { row = doc.createElementNS(NS, 'row'); row.setAttribute('r', r); const after = [...data.children].find(x => +x.getAttribute('r') > r); data.insertBefore(row, after || null); rows[r] = row; }
      let el = [...row.children].find(x => x.getAttribute('r') === ref);
      if (!el) { el = doc.createElementNS(NS, 'c'); el.setAttribute('r', ref); const after = [...row.children].find(x => colN(x.getAttribute('r').replace(/\d+/g, '')) > c); row.insertBefore(el, after || null); }
      const fEl = el.getElementsByTagNameNS(NS, 'f')[0], fx = filled.formulas?.[sh.name]?.[k];
      if (fEl && fx) { fEl.textContent = fx; ['t', 'si', 'ref'].forEach(n => fEl.removeAttribute(n)); }
      [...el.childNodes].forEach(n => { if (n !== fEl) el.removeChild(n); });
      el.removeAttribute('t');
      if (str) { el.setAttribute('t', 'inlineStr'); const is = doc.createElementNS(NS, 'is'), tt = doc.createElementNS(NS, 't'); tt.textContent = v; is.appendChild(tt); el.appendChild(is); }
      else { const vEl = doc.createElementNS(NS, 'v'); vEl.textContent = String(Math.round(v * 1e6) / 1e6); el.appendChild(vEl); }
    }
    // the view's hidden spare rows and meter column are hidden in the file too
    const { hr, hc } = hiddenOf(sh, view);
    hr.forEach((h, i) => { if (!h || sh.rows[i].hide) return; let row = rows[i + 1]; if (!row) { row = doc.createElementNS(NS, 'row'); row.setAttribute('r', i + 1); const after = [...data.children].find(x => +x.getAttribute('r') > i + 1); data.insertBefore(row, after || null); rows[i + 1] = row; } row.setAttribute('hidden', '1'); });
    // column widths exactly as the page draws them (px → Excel character widths)
    const colsEl = doc.getElementsByTagNameNS(NS, 'cols')[0];
    const cwid = sh.cols.map(x => x.w); if (sh.opts && !view.meter) sh.opts.meter.forEach(c => { cwid[1] += cwid[c - 1]; });
    if (colsEl) {
      const old = [...colsEl.getElementsByTagNameNS(NS, 'col')], styleOf = c => old.find(x => +x.getAttribute('min') <= c && +x.getAttribute('max') >= c)?.getAttribute('style');
      const fresh = cwid.map((w, k) => { const ce = doc.createElementNS(NS, 'col'); ce.setAttribute('min', k + 1); ce.setAttribute('max', k + 1); ce.setAttribute('width', Math.max(0, (w - 5) / 7).toFixed(2)); ce.setAttribute('customWidth', '1');
        const sty = styleOf(k + 1); if (sty) ce.setAttribute('style', sty); if (hc[k] || sh.cols[k].hide) ce.setAttribute('hidden', '1'); return ce; });
      const tail = old.filter(x => +x.getAttribute('max') > cwid.length).map(x => { const ce = x.cloneNode(true); if (+ce.getAttribute('min') <= cwid.length) ce.setAttribute('min', cwid.length + 1); return ce; });
      while (colsEl.firstChild) colsEl.removeChild(colsEl.firstChild); [...fresh, ...tail].forEach(ce => colsEl.appendChild(ce));
    }
    // text the page shrinks to fit its cell is shrunk the same in the file, so nothing spills or wraps differently
    for (const [k, pt] of Object.entries(sheetHTML(layout, sh.name, vals, view).fits)) {
      const [r, c] = k.split(',').map(Number), ref = colA(c) + r, row = rows[r]; if (!row) continue;
      const el = [...row.children].find(x => x.getAttribute('r') === ref); if (el) el.setAttribute('s', shrinkXf(+(el.getAttribute('s') || 0), pt));
    }
    f.data = enc.encode(new XMLSerializer().serializeToString(doc));
  }
  if (sdoc) { const st0 = files.find(x => x.name === 'xl/styles.xml'); st0.data = enc.encode(new XMLSerializer().serializeToString(sdoc)); }
  // plain borders and fonts every computer has: thin lines only, Oswald → Arial Narrow, Arimo → Arial
  const st = files.find(x => x.name === 'xl/styles.xml');
  if (st) st.data = enc.encode(dec.decode(st.data).replace(/style="(medium|thick|double|mediumDashed|slantDashDot|mediumDashDot|mediumDashDotDot)"/g, 'style="thin"')
    .replace(/<name val="Oswald[^"]*"\/>/g, '<name val="Arial Narrow"/>').replace(/<name val="Arimo[^"]*"\/>/g, '<name val="Arial"/>').replace(/<family val="\d+"\/>(?=\s*<\/font>)/g, ''));
  // the overview chart shows load only: drop the substation loss line, its % axis and the words in the title
  for (const fl of files) {
    if (/^xl\/charts\/chart\d+\.xml$/.test(fl.name)) { let t = dec.decode(fl.data); if (t.includes('<lineChart>')) { const ax = (t.match(/<lineChart>[\s\S]*?<\/lineChart>/)[0].match(/<axId val="(\d+)"\/>/g) || []).map(a => a.match(/\d+/)[0]);
      t = t.replace(/<lineChart>[\s\S]*?<\/lineChart>/, ''); t = t.replace(/<valAx>[\s\S]*?<\/valAx>/g, m => { const id = (m.match(/<axId val="(\d+)"/) || [])[1]; const bar = (t.match(/<barChart>[\s\S]*?<\/barChart>/) || [''])[0]; return ax.includes(id) && !bar.includes(`<axId val="${id}"/>`) ? '' : m; }); fl.data = enc.encode(t); } }
    else if (/^xl\/worksheets\/sheet\d+\.xml$/.test(fl.name)) { const t = dec.decode(fl.data); if (/ and substation loss/i.test(t)) fl.data = enc.encode(t.replace(/ and substation loss/gi, '')); }
  }
  return zip(files);
}

// ---------- PDF: one A4 landscape page per tab, written as a file (no print dialog, no browser header or footer) ----------
/** more: extra HTML pages after the tabs. */
export async function sheetsPDF(layout, names, vals, title, view = VIEW, more = []) {
  const { domToPDF } = await import('./pdf.js');
  try { await Promise.all(['400', '700'].map(w => document.fonts.load(`${w} 10pt 'Arimo Rep'`)).concat(['500', '600'].map(w => document.fonts.load(`${w} 10pt 'Oswald Rep'`)))); } catch { }
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:0;top:0;transform:translateX(-200vw);pointer-events:none';
  host.innerHTML = `<style>table.xl{border-collapse:collapse;table-layout:fixed;color:#000;background:#fff;font-variant-ligatures:none}table.xl td{padding:0 3px;overflow:hidden;white-space:nowrap;line-height:1.15}</style>`;
  document.body.appendChild(host);
  try {
    const els = names.map(n => { const box = document.createElement('div'); box.style.cssText = 'display:inline-block;background:#fff;padding:2px'; box.innerHTML = sheetHTML(layout, n, vals[n], view).html; host.appendChild(box); return box; });
    for (const h of more) { const box = document.createElement('div'); box.style.cssText = 'display:inline-block;background:#fff'; box.innerHTML = h; host.appendChild(box); els.push(box); }
    return await domToPDF(els, { size: [841.89, 595.28], margin: 16, title });
  } finally { host.remove(); }
}
