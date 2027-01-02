// Downloads: the daily energy audit, and a monthly report for each feeder, bus and transformer.
// Each is shown here as paper, prints to PDF (A4, with its graphs) and saves as an Excel file.
// Graphs are plain SVG with fixed print colours, so the PDF looks the same on every device.
import { stationDays } from './station.js';
import { placeLabels, mainSeries } from './labels.js';
import { fmt, fmtDate, addDays, LIM } from './engine.js';
import { CH, AUDIT_BAYS, BALANCES, AUX } from './channels.js';
import { $, $$, esc, icon, toast } from './ui.js';
import { S } from './state.js';
import { top } from './app.js';
import { ENT, metric, monthDays, lifetime } from './card.js';
import { zip } from './report.js';
import { saveFile } from './pdf.js';
import { flowHTML, flowXLSX, trendSVG } from './flowdoc.js';
import { MAXEL } from './channels.js';
import { monthX, avgMW, avgPct, trend } from './flowdata.js';
import { hasMin, asMin } from './maxmin.js';
import { minTxt, hiTxt } from './mpr.js';
import { rowAt, rowsOf, loadPct, mvaOf, rating, months as mlMonths, reportPages as mlPages, mlStyle, atDT, atTxt } from './maxload.js';
import { lv, lvToggle, bindLv, inSpan, spanLabel, spanToggle } from './lv.js';
import { vals } from './vals.js';
import { onDay, inMonth } from './assess.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymLabel = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const ok = v => v != null && Number.isFinite(v);
const f = (v, dp = 2) => ok(v) ? v.toFixed(dp) : '–';
const fc = (v, dp = 0) => ok(v) ? v.toFixed(dp) : '–';
const avg = a => { const v = a.filter(ok); return v.length ? v.reduce((p, q) => p + q, 0) / v.length : null; };
const wd = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'long' });
const C = { ink: '#0F172A', ink2: '#334155', mute: '#64748B', grid: '#E2E8F0', blue: '#2563EB', blueL: '#DBEAFE', vio: '#7C3AED', vioL: '#EDE9FE', teal: '#0D9488', amb: '#D97706', good: '#15803D', goodL: '#DCFCE7', bad: '#C2410C', badL: '#FFEDD5' };
const lossCls = v => !ok(v) ? '' : Math.abs(v) < LIM.lo ? 'g' : Math.abs(v) >= LIM.hi ? 'r' : '';

// ---------- static SVG graphs ----------
function nice(lo, hi, n = 5) {
  if (!ok(lo) || !ok(hi)) { lo = 0; hi = 1; }
  if (lo === hi) { lo -= 1; hi += 1; }
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw) || raw;
  const a = Math.floor(lo / st) * st, b = Math.ceil(hi / st) * st, t = [];
  for (let v = a; v <= b + st / 2; v += st) t.push(+v.toFixed(10));
  return { lo: a, hi: b, t };
}
const pct = (v, lo, hi) => (v - lo) / (hi - lo || 1);
const tx = (x, y, s, o = '') => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" ${o}>${esc(String(s))}</text>`;
// a smooth curve through the points (Catmull-Rom as cubic Béziers, the same shape as the portal's charts)
function curve(p) {
  if (p.length < 3) return 'M' + p.map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' L');
  let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], e = p[i + 2] || c, t = 0.18;
    d += ` C${(b[0] + (c[0] - a[0]) * t).toFixed(1)} ${(b[1] + (c[1] - a[1]) * t).toFixed(1)} ${(c[0] - (e[0] - b[0]) * t).toFixed(1)} ${(c[1] - (e[1] - b[1]) * t).toFixed(1)} ${c[0].toFixed(1)} ${c[1].toFixed(1)}`;
  }
  return d;
}
// runs of points without gaps: [x, y, index, value]
const runsOf = (vals, X, Y) => { const out = []; let cur = []; vals.forEach((v, i) => { if (ok(v)) cur.push([X(i), Y(v), i, v]); else if (cur.length) { out.push(cur); cur = []; } }); if (cur.length) out.push(cur); return out; };
/** One series as a smooth curve: a light area down to base, the line, and a dot at each value (dotOf colours a dot). */
function curveSeries(vals, { X, Y, base, color, dotOf, area = true, width = 2, dash }) {
  let s = '';
  for (const r of runsOf(vals, X, Y)) {
    const d = curve(r);
    if (area && r.length > 1) s += `<path d="${d} L${r.at(-1)[0].toFixed(1)} ${base.toFixed(1)} L${r[0][0].toFixed(1)} ${base.toFixed(1)} Z" fill="${color}" fill-opacity="0.10" stroke="none"/>`;
    if (r.length > 1) s += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
    r.forEach(q => { s += `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="2.7" fill="${dotOf ? dotOf(q[3], q[2]) || color : color}" stroke="#fff" stroke-width="1"/>`; });
  }
  return s;
}
/**
 * The value at each point, when every label fits beside its neighbours. sets: [{ vals, Y, fmt, color }].
 * Where two series meet at a point the upper value goes above it and the lower below it.
 */
function pointLabels(sets, n, X, xw, top, bottom, size = 8.5) {
  if (!vals.on) return '';
  const z = mainSeries(sets.filter(q => q.vals.some(ok)))[0]; if (!z) return '';
  return placeLabels(z.vals, X, z.Y, v => String(z.fmt(v)), { top, bottom, cw: size * 0.6, h: size, gapUp: 4, gapDn: size + 3, cls: 'pv', style: `fill:${sets.length > 1 && z.color ? z.color : C.ink};font-size:${size}px` });
}
/** The main series on the left axis as a smooth curve (asBars: true keeps bars), a second series on the right axis. */
function combo({ labels, bars, line, w = 700, h = 230, barColor = C.blue, barColorOf, lineColor = C.amb, bu = 'MW', lu = 'loss %', ref, lineRange, every, asBars, values = true, bfmt, lfmt }) {
  const L = 46, R = line ? 46 : 12, T = 24, B = 26, iw = w - L - R, ih = h - T - B, n = labels.length;
  const bv = bars.filter(ok), A = nice(Math.min(0, ...bv), Math.max(...bv, 1));
  let lv = (line || []).filter(ok);
  if (lineRange) lv = lv.concat(lineRange);
  const Bx = line ? nice(Math.min(...lv, 0), Math.max(...lv, 0.5), 4) : null;
  const xw = iw / n, y = v => T + ih * (1 - pct(v, A.lo, A.hi)), yr = v => T + ih * (1 - pct(Math.max(Bx.lo, Math.min(Bx.hi, v)), Bx.lo, Bx.hi));
  const X = i => L + i * xw + xw / 2, y0 = y(Math.max(0, A.lo));
  every = every || Math.max(1, Math.ceil(n / 16));
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" class="g">`;
  A.t.forEach(t => { s += `<line x1="${L}" x2="${L + iw}" y1="${y(t)}" y2="${y(t)}" stroke="${C.grid}" stroke-width="1"/>` + tx(L - 6, y(t) + 4, fc(t, A.hi - A.lo < 5 ? 1 : 0), 'text-anchor="end" class="tk"'); });
  if (Bx) Bx.t.forEach(t => { s += tx(L + iw + 6, yr(t) + 4, t.toFixed(Bx.hi - Bx.lo < 2 ? 2 : 1), 'class="tk"'); });
  s += tx(L - 6, 10, bu, 'text-anchor="end" class="ax"') + (Bx ? tx(L + iw + 6, 10, lu, 'class="ax"') : '');
  (ref || []).forEach(r => { s += `<line x1="${L}" x2="${L + iw}" y1="${y(r.v)}" y2="${y(r.v)}" stroke="${C.ink2}" stroke-dasharray="4 3" stroke-width="1"/>` + tx(L + iw - 4, y(r.v) - 4, r.label, 'text-anchor="end" class="rf"'); });
  if (asBars) bars.forEach((v, i) => { if (!ok(v)) return; const y1 = y(v); s += `<rect x="${(L + i * xw + xw * 0.16).toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${(xw * 0.68).toFixed(1)}" height="${Math.max(0.8, Math.abs(y1 - y0)).toFixed(1)}" rx="2" fill="${barColorOf ? barColorOf(v, i) : barColor}"/>`; });
  else s += curveSeries(bars, { X, Y: y, base: y0, color: barColor, dotOf: barColorOf });
  if (line) s += curveSeries(line, { X, Y: yr, base: T + ih, color: lineColor, area: false });
  const span = A.hi - A.lo, bf = bfmt || (v => fc(v, span < 5 ? 2 : span < 30 ? 1 : 0)), lf = lfmt || (v => v.toFixed(2));
  if (values) s += pointLabels([{ vals: bars, Y: y, fmt: bf, color: C.ink }, ...(line ? [{ vals: line, Y: yr, fmt: lf, color: lineColor }] : [])], n, X, xw, T, T + ih);
  labels.forEach((l, i) => { if (i % every === 0 || (i === n - 1 && (n - 1) % every >= every / 2)) s += tx(X(i), h - 8, l, 'text-anchor="middle" class="tk"'); });
  return s + `<line x1="${L}" x2="${L + iw}" y1="${y0}" y2="${y0}" stroke="${C.mute}" stroke-width="1"/></svg>`;
}
/** Signed horizontal bars: one row per item. */
function hbars(items, { w = 700, unit = 'MW', cap } = {}) {
  const rh = 19, L = Math.min(270, Math.max(150, 12 + 6.3 * Math.max(0, ...items.map(i => String(i.label).length)))), R = 60, T = 18, iw = w - L - R, h = T + items.length * rh + 6;
  const vs = items.map(i => i.v).filter(ok), A = nice(Math.min(0, ...vs), Math.max(0, ...vs), 4), x = v => L + iw * pct(v, A.lo, A.hi);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" class="g">`;
  A.t.forEach(t => { s += `<line x1="${x(t)}" x2="${x(t)}" y1="${T - 4}" y2="${h - 4}" stroke="${C.grid}"/>` + tx(x(t), T - 7, fc(t), 'text-anchor="middle" class="tk"'); });
  items.forEach((it, i) => {
    const yy = T + i * rh, x0 = x(0), x1 = ok(it.v) ? x(it.v) : x0;
    s += tx(L - 8, yy + 15, it.label, 'text-anchor="end" class="lb"') + `<rect x="${Math.min(x0, x1).toFixed(1)}" y="${yy + 4}" width="${Math.max(0.8, Math.abs(x1 - x0)).toFixed(1)}" height="${rh - 8}" rx="3" fill="${it.color}"/>`
      + (vals.on ? tx(Math.max(x0, x1) + 6, yy + 15, ok(it.v) ? fc(it.v, 0) : '–', 'class="vl"') : '');
  });
  return s + `<line x1="${x(0)}" x2="${x(0)}" y1="${T - 4}" y2="${h - 4}" stroke="${C.mute}"/></svg>` + `<div class="cap">${cap ?? `${unit}: right of the line = into the substation, left = out of it`}</div>`;
}
/** Donut with a legend. */
function donut(items, { size = 128, centre = '', sub = '' } = {}) {
  const tot = items.reduce((a, i) => a + Math.max(0, i.v || 0), 0) || 1, r = size / 2 - 12, cx = size / 2, cy = size / 2;
  let a0 = -Math.PI / 2, s = `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">`;
  items.forEach(it => {
    const fr = Math.max(0, it.v || 0) / tot, a1 = a0 + fr * Math.PI * 2; if (fr <= 0) return;
    const big = fr > 0.5 ? 1 : 0, p = (a) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
    s += fr >= 0.999 ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${it.color}" stroke-width="20"/>` : `<path d="M${p(a0)} A${r} ${r} 0 ${big} 1 ${p(a1)}" fill="none" stroke="${it.color}" stroke-width="20"/>`;
    a0 = a1;
  });
  s += tx(cx, cy + 2, centre, 'text-anchor="middle" class="dc"') + tx(cx, cy + 18, sub, 'text-anchor="middle" class="tk"') + '</svg>';
  return `<div class="dn">${s}<ul>${items.map(it => `<li><i style="background:${it.color}"></i><span>${esc(it.label)}</span><b>${(100 * Math.max(0, it.v || 0) / tot).toFixed(1)} %</b></li>`).join('')}</ul></div>`;
}
/** Monthly averages with the range of daily averages. */
function rangeLine({ labels, lo, hi, mid, w = 700, h = 200, color = C.blue, unit = 'MW', sel }) {
  const L = 46, R = 12, T = 24, B = 26, iw = w - L - R, ih = h - T - B, n = labels.length;
  const all = [...lo, ...hi, ...mid].filter(ok), A = nice(Math.min(...all), Math.max(...all), 4);
  const xw = iw / Math.max(1, n), X = i => L + i * xw + xw / 2, y = v => T + ih * (1 - pct(v, A.lo, A.hi));
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" class="g">`;
  A.t.forEach(t => { s += `<line x1="${L}" x2="${L + iw}" y1="${y(t)}" y2="${y(t)}" stroke="${C.grid}"/>` + tx(L - 6, y(t) + 4, fc(t), 'text-anchor="end" class="tk"'); });
  s += tx(L - 6, 10, unit, 'text-anchor="end" class="ax"');
  if (sel != null && sel >= 0) s += `<rect x="${L + sel * xw}" y="${T}" width="${xw}" height="${ih}" fill="${C.blueL}" opacity=".6"/>`;
  if (n > 1) s += `<path d="${lo.map((v, i) => `${i ? 'L' : 'M'}${X(i)} ${y(v)}`).join('')}${hi.map((v, i) => `L${X(n - 1 - i)} ${y(hi[n - 1 - i])}`).join('')}Z" fill="${color}" opacity=".14"/>`;
  s += `<path d="${mid.map((v, i) => `${i ? 'L' : 'M'}${X(i)} ${y(v)}`).join('')}" fill="none" stroke="${color}" stroke-width="2.2"/>`;
  mid.forEach((v, i) => { s += `<circle cx="${X(i)}" cy="${y(v)}" r="3" fill="#fff" stroke="${color}" stroke-width="1.8"/>`; });
  s += pointLabels([{ vals: mid, Y: y, fmt: v => fc(v, 0), color: C.ink }], n, X, xw, T, T + ih);
  const ev = Math.max(1, Math.ceil(n / 12));
  labels.forEach((l, i) => { if (i % ev === 0 || i === n - 1) s += tx(X(i), h - 8, l, 'text-anchor="middle" class="tk"'); });
  return s + '</svg>';
}

// ---------- document frame ----------
const DOC_CSS = `.dd i.at{font-style:italic;font-weight:400;color:#475569;white-space:nowrap}

.dd{font-family:'Arimo Rep',Arial,sans-serif;font-variant-ligatures:none;font-feature-settings:'liga' 0,'clig' 0;color:${C.ink};font-size:12px;line-height:1.4;font-variant-numeric:tabular-nums}
.dd.snap .pg{box-shadow:none;margin:0}
.dd .pg{width:794px;min-height:1123px;box-sizing:border-box;padding:34px 38px 30px;background:#fff;position:relative;margin:0 auto 18px;box-shadow:0 2px 18px rgba(15,23,42,.12)}
.dd .hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid ${C.blue};padding-bottom:10px;margin-bottom:14px}
.dd .hd .ey{font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;color:${C.blue};font-weight:700}
.dd .hd h1{font-family:'Oswald Rep',sans-serif;font-size:26px;margin:2px 0 0;font-weight:600;color:${C.ink}}.dd .hd .st{font-size:12.5px;color:${C.ink2};font-weight:600}
.dd .hd .rt{text-align:right;font-size:12px;color:${C.ink2}}.dd .hd .rt b{display:block;font-family:'Oswald Rep',sans-serif;font-weight:500;font-size:19px;color:${C.ink}}
.dd h2{font-family:'Oswald Rep',sans-serif;font-size:14.5px;margin:13px 0 7px;font-weight:500;letter-spacing:.01em;color:${C.ink};display:flex;align-items:center;gap:8px}
.dd h2::before{content:"";width:4px;height:15px;border-radius:2px;background:${C.blue}}
.dd .say{background:#F8FAFC;border:1px solid ${C.grid};border-radius:8px;padding:9px 12px;color:${C.ink2};font-size:12.5px}
.dd .kp{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.dd .kp.k6{grid-template-columns:repeat(6,1fr)}.dd .kp.k5{grid-template-columns:repeat(5,1fr)}.dd .kp.k3{grid-template-columns:repeat(3,1fr)}.dd .kp.k2{grid-template-columns:repeat(2,1fr)}
.dd .kp div{border:1px solid ${C.grid};border-radius:8px;padding:8px 10px;background:#fff}
.dd .kp span{display:block;font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:${C.ink2};font-weight:600}
.dd .kp b{font-size:18px;font-weight:700}.dd .kp small{font-size:10.5px;color:${C.ink2};margin-left:2px}.dd .kp em{display:block;font-style:normal;font-size:10.5px;color:${C.ink2}}
.dd .kp div.g{background:${C.goodL};border-color:#86EFAC}.dd .kp div.g b{color:${C.good}}.dd .kp div.r{background:${C.badL};border-color:#FDBA74}.dd .kp div.r b{color:${C.bad}}
.dd table{width:100%;border-collapse:collapse;font-size:11.5px}
.dd th{background:#EFF6FF;color:${C.ink};font-weight:700;font-size:10.5px;text-transform:uppercase;letter-spacing:.03em;padding:6px 6px;border-bottom:1.5px solid ${C.blue};text-align:center;vertical-align:middle}
.dd td{padding:5px 6px;border-bottom:1px dotted #CBD5E1;vertical-align:middle;text-align:center}
.dd table{border:1px solid #CBD5E1}.dd th,.dd td{border-left:1px solid #CBD5E1;border-right:1px solid #CBD5E1}.dd th{border-left-color:#BFDBFE;border-right-color:#BFDBFE}.dd td:not(.l){white-space:nowrap}.dd th small{white-space:nowrap}
.dd td.l,.dd th.l{text-align:left}.dd tr.tot td{font-weight:700;border-top:1.5px solid ${C.ink2};background:#F8FAFC}
.dd tbody tr:nth-child(even) td{background:#FAFBFD}
.dd td.g{background:${C.goodL}!important;color:${C.good};font-weight:700}.dd td.r{background:${C.badL}!important;color:${C.bad};font-weight:700}
.dd td small{display:block;color:${C.mute};font-size:9.5px}
.dd th.imp{background:${C.blueL}}.dd th.exp{background:${C.vioL};border-bottom-color:${C.vio}}
.dd .two{display:grid;grid-template-columns:1fr 1fr;gap:14px}.dd .box{border:1px solid ${C.grid};border-radius:8px;padding:8px 10px}
.dd .g text{font-family:inherit}.dd .g .tk{font-size:10px;fill:${C.ink2}}.dd .g .ax{font-size:9.5px;fill:${C.mute};font-weight:600}
.dd .g .lb{font-size:11px;fill:${C.ink};font-weight:600}.dd .g .vl{font-size:10.5px;fill:${C.ink2};font-weight:600}.dd .g .pv{font-size:8.5px;font-weight:700}.dd .g .rf{font-size:10px;fill:${C.ink2}}
.dd .cap{font-size:10px;color:${C.mute};margin-top:2px}.dd .dlg{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:10.5px;color:${C.ink2};margin:0 0 4px;line-height:1.3}.dd .dlg span{white-space:nowrap}.dd .dlg i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.dd .dn{display:flex;gap:12px;align-items:center}.dd .dn ul{list-style:none;margin:0;padding:0;font-size:11px;display:grid;gap:3px;flex:1}
.dd .dn li{display:grid;grid-template-columns:10px 1fr auto;gap:6px;align-items:center}.dd .dn li i{width:10px;height:10px;border-radius:2px}.dd .g .dc,.dd .dn .dc{font-size:15px;font-weight:700;fill:${C.ink}}
.dd ul.rm{margin:0;padding-left:16px;color:${C.ink2};display:grid;gap:3px}
.dd .ft{position:absolute;left:38px;right:38px;bottom:14px;display:flex;justify-content:space-between;font-size:9.5px;color:${C.mute};border-top:1px solid ${C.grid};padding-top:5px}`;
const header = (eyebrow, title, right, rsub) => `<div class="hd"><div><div class="ey">${esc(eyebrow)}</div><h1>${esc(title)}</h1><div class="st">400/220 kV Receiving Station, Karjat · MSETCL</div></div><div class="rt"><b>${esc(right)}</b>${esc(rsub)}</div></div>`;
const foot = (what, n, of) => `<div class="ft"><span>${esc(what)}</span><span>Page ${n} of ${of}</span></div>`;

// the pages as a PDF file: drawn from the paper on screen, no print dialog, no header or footer
async function pdfOf(name) {
  const { rasterPDF } = await import('./pdf.js'), p = document.getElementById('dlpaper'), box = p?.closest('.dlprev');
  try { await Promise.all(["400 10pt 'Arimo Rep'", "700 10pt 'Arimo Rep'", "500 10pt 'Oswald Rep'", "600 10pt 'Oswald Rep'"].map(f => document.fonts.load(f))); } catch { }
  // the preview may be scaled down to fit a phone: draw the pages at their real A4 size
  return rasterPDF([...p.querySelectorAll('.pg')], { size: [595.28, 841.89], title: name,
    before: () => { p.classList.add('snap'); p.style.transform = ''; if (box) box.style.height = ''; }, after: () => { p.classList.remove('snap'); fitPaper(); } });
}

// ---------- a minimal Excel writer ----------
const xe = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colA = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
// styles: 0 plain · 1 title · 2 header · 3 number 0.000 · 4 number 0.00 · 5 number 0 · 6 bold · 7 good loss 0.00 · 8 bad loss 0.00 · 9 number 0.00 (2 dp reading)
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="0.000"/><numFmt numFmtId="165" formatCode="0.00"/><numFmt numFmtId="166" formatCode="0"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="15"/><color rgb="FF0F172A"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF15803D"/><name val="Calibri"/></font></fonts>
<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDBEAFE"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFE4E6"/></patternFill></fill></fills>
<borders count="2"><border/><border><bottom style="thin"><color rgb="FFCBD5E1"/></bottom></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="10">
<xf/><xf fontId="1" applyFont="1"/><xf fontId="2" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="165" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="166" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf fontId="2" applyFont="1"/><xf numFmtId="165" fontId="3" fillId="3" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="165" fillId="4" applyNumberFormat="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="4" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf></cellXfs></styleSheet>`;
/** sheets: [{ name, widths: [..], rows: [[cell, ...]] }], cell = value | { v, s } */
function xlsx(sheets) {
  // Excel sheet names: at most 31 characters, none of \ / ? * [ ] :, and no two alike
  const seen = new Set();
  sheets = sheets.map(sh => { let nm = String(sh.name).replace(/[\\/?*[\]:]/g, '-').trim().slice(0, 31).trim(), k = 2;
    while (seen.has(nm.toLowerCase())) { const t = ` (${k++})`; nm = nm.slice(0, 31 - t.length).trim() + t; }
    seen.add(nm.toLowerCase()); return { ...sh, name: nm }; });
  const enc = new TextEncoder(), files = [];
  const sx = (r, c, cell) => {
    if (cell == null || cell === '') return '';
    const o = typeof cell === 'object' ? cell : { v: cell }, ref = colA(c) + (r + 1), st = o.s ? ` s="${o.s}"` : '';
    if (o.v == null || o.v === '') return o.s ? `<c r="${ref}"${st}/>` : '';
    return typeof o.v === 'number' && isFinite(o.v) ? `<c r="${ref}"${st}><v>${o.v}</v></c>` : `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${xe(o.v)}</t></is></c>`;
  };
  sheets.forEach((sh, i) => {
    const cols = sh.widths ? `<cols>${sh.widths.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const data = sh.rows.map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => sx(r, c, cell)).join('')}</row>`).join('');
    files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>${cols}<sheetData>${data}</sheetData><pageSetup orientation="portrait" paperSize="9" fitToWidth="1" fitToHeight="0"/></worksheet>`) });
  });
  files.unshift(
    { name: '[Content_Types].xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`) },
    { name: '_rels/.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`) },
    { name: 'xl/workbook.xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xe(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
    { name: 'xl/styles.xml', data: enc.encode(STYLES) });
  return zip(files);
}
const saveBlob = saveFile;
const lossS = v => !ok(v) ? 4 : Math.abs(v) < LIM.lo ? 7 : Math.abs(v) >= LIM.hi ? 8 : 4;

// ---------- the daily energy audit ----------
function dailyData(d) {
  const a = S.audit, x = a.day(d); if (!x) return null;
  const n = a.norms(), l7 = a.loading7(d), p = x.prev, hrs = 24 * x.gap;
  const bays = AUDIT_BAYS.map(b => {
    const I = b.bay + 'I', E = b.bay + 'E';
    return { b, pI: a.val(p, I), cI: a.val(d, I), mI: x.inc[I], aI: x.asm[I], aE: x.asm[E], pE: a.val(p, E), cE: a.val(d, E), mE: x.inc[E],
      net: ok(x.inc[I]) && ok(x.inc[E]) ? (x.inc[I] - x.inc[E]) * 1000 / hrs / 1000 : null,
      n7: ok(l7.mw[I]) && ok(l7.mw[E]) ? l7.mw[I] - l7.mw[E] : null, intr: a.intrOf(d, b.bay) };
  });
  const trendD = a.dates.filter(z => z <= d).slice(-30), trend = trendD.map(z => a.day(z));
  const auxP = a.val(p, 'AUX'), auxC = a.val(d, 'AUX');
  return { a, x, n, l7, p, bays, trendD, trend, aux: { p: auxP, c: auxC, k: ok(auxP) && ok(auxC) ? auxC - auxP : null }, ent: a.entry(d), ins: [...onDay(S.assess, d).map(z => ({ level: 'info', text: `Assessment: ${CH[z.k].name} ${f(z.mwh, 2)} MWh${z.from === z.to ? '' : `, ${fmtDate(z.from)} to ${fmtDate(z.to)}`} (${z.reason}).` })), ...a.insights(d)], asmd: Object.values(x.asm).some(Boolean) };
}
function balRows(D) {
  const { x, n } = D, b = x.bal;
  return [['Whole substation', b.SS.I, b.SS.E, b.SS.lossMU, b.SS.loss, n.avgLoss.SS], ['400 kV bus', b.B4.I, b.B4.E, b.B4.lossMU, b.B4.loss, n.avgLoss.B4], ['220 kV bus', b.B2.I, b.B2.E, b.B2.lossMU, b.B2.loss, n.avgLoss.B2],
    ['ICTs together', x.ict.E, x.ict.I, x.ict.lossMU, x.ict.loss, null],
    ...[0, 1].map(i => [`ICT-${i + 1} (HV → LV)`, x.ictN[i].hv / 1000, x.ictN[i].lv / 1000, (x.ictN[i].hv - x.ictN[i].lv) / 1000, x.ictN[i].loss, null])];
}
function dailyHTML(d) {
  const D = dailyData(d); if (!D) return null;
  const { x, bays, trend, trendD, aux, ent, ins } = D, ss = x.bal.SS;
  const kc = v => lossCls(v);
  const kp = (l, v, u, e = '', c = '') => `<div class="${c}"><span>${l}</span><b>${v}</b><small>${u}</small>${e ? `<em>${e}</em>` : ''}</div>`;
  const imp = bays.filter(r => r.b.kind === 'line' && ok(r.mI)), f220 = bays.filter(r => r.b.kind === 'feeder' && ok(r.mE));
  const colorOf = r => r.b.kind === 'line' ? C.blue : r.b.kind === 'feeder' ? C.vio : r.b.kind.startsWith('ict') ? C.teal : C.mute;
  const pal = [C.blue, C.vio, C.teal, C.amb, '#0EA5E9', '#DB2777', '#65A30D', C.mute];
  const page1 = `<section class="pg">${header('Daily energy audit', fmtDate(d), wd(d), `Readings at ${fmtDate(d)} against ${fmtDate(x.prev)}`)}
    <div class="kp k6">${kp('Import', f(ss.I, 3), 'MU')}${kp('Export', f(ss.E, 3), 'MU')}${kp('Substation loss', f(ss.loss), '%', `${f(ss.lossMU, 3)} MU`, kc(ss.loss))}
      ${kp('Average load', fc(x.full ? x.loadMW : null), 'MW', D.l7.loadMW ? `7-day ${fc(D.l7.loadMW)} MW` : '')}${kp('ICT-1 loading', f(x.ictPct[0], 0), '%', `${fc(x.ictMW[0])} MW`)}${kp('ICT-2 loading', f(x.ictPct[1], 0), '%', `${fc(x.ictMW[1])} MW`)}</div>
    <h2>Energy balance</h2>
    <table><thead><tr><th class="l">Balance</th><th>Energy in<small style="display:block;font-weight:400">MU</small></th><th>Energy out<small style="display:block;font-weight:400">MU</small></th><th>Loss<small style="display:block;font-weight:400">MU</small></th><th>Loss<small style="display:block;font-weight:400">%</small></th><th>Usual<small style="display:block;font-weight:400">%</small></th></tr></thead>
    <tbody>${balRows(D).map(r => `<tr><td class="l"><b>${r[0]}</b></td><td>${f(r[1], 3)}</td><td>${f(r[2], 3)}</td><td>${f(r[3], 3)}</td><td class="${kc(r[4])}">${f(r[4])}</td><td>${f(r[5])}</td></tr>`).join('')}</tbody></table>
    <h2>Average load by bay (MW)</h2><div class="box">${hbars(bays.filter(r => r.b.kind !== 'coupler').map(r => ({ label: r.b.name, v: r.net, color: colorOf(r) })))}
      <div class="dlg"><span><i style="background:${C.blue}"></i>400 kV lines</span><span><i style="background:${C.teal}"></i>ICTs</span><span><i style="background:${C.vio}"></i>220 kV feeders</span></div></div>
    <div class="two" style="margin-top:12px"><div class="box"><h2 style="margin-top:2px">Where the energy came from</h2>${donut(imp.map((r, i) => ({ label: r.b.name, v: r.mI, color: pal[i % pal.length] })), { centre: f(imp.reduce((t, r) => t + r.mI, 0) / 1000, 2), sub: 'MU import' })}</div>
      <div class="box"><h2 style="margin-top:2px">Where the 220 kV energy went</h2>${donut(f220.map((r, i) => ({ label: r.b.name, v: r.mE, color: pal[i % pal.length] })), { centre: f(f220.reduce((t, r) => t + r.mE, 0) / 1000, 2), sub: 'MU to feeders' })}</div></div>
    ${foot(`Daily energy audit ${fmtDate(d)}`, 1, 2)}</section>`;
  const tl = trendD.map(z => z.slice(8));
  const intr = AUDIT_BAYS.map(b => ({ b, i: D.a.intrOf(d, b.bay) })).filter(z => z.i);
  const page2 = `<section class="pg">${header('Daily energy audit', fmtDate(d), 'Meter readings', `form row ${ent?.first.row ?? '–'}${ent?.first.by ? ' · ' + ent.first.by : ''}`)}
    <h2>Meter readings and energy (MWh)</h2>
    <table><thead><tr><th class="l" rowspan="2">Bay</th><th class="imp" colspan="3">Import</th><th class="exp" colspan="3">Export</th><th rowspan="2">Net MW<small style="display:block;font-weight:400">7-day</small></th></tr>
      <tr><th class="imp">Previous</th><th class="imp">Today</th><th class="imp">MWh</th><th class="exp">Previous</th><th class="exp">Today</th><th class="exp">MWh</th></tr></thead>
    <tbody>${bays.map(r => `<tr><td class="l"><b>${esc(r.b.name)}</b>${r.intr ? `<small>${esc(r.intr.type)}${r.intr.hours ? ' · ' + r.intr.hours + ' h' : ''}</small>` : ''}</td><td>${fc(r.pI, 2)}</td><td>${fc(r.cI, 2)}</td><td><b>${fc(r.mI, 2)}</b>${r.aI ? `<small>assessed ${fc(r.aI, 2)}</small>` : ''}</td><td>${fc(r.pE, 2)}</td><td>${fc(r.cE, 2)}</td><td><b>${fc(r.mE, 2)}</b>${r.aE ? `<small>assessed ${fc(r.aE, 2)}</small>` : ''}</td><td><b>${fc(r.net)}</b><small>${fc(r.n7)}</small></td></tr>`).join('')}
      <tr class="tot"><td class="l">${esc(AUX.name)} (kWh)</td><td colspan="3"></td><td>${fc(aux.p)}</td><td>${fc(aux.c)}</td><td>${fc(aux.k)}</td><td>kWh</td></tr></tbody></table>
    <h2>Last 30 days · average load</h2><div class="box"><div class="dlg"><span><i style="background:${C.blue}"></i>Average load, MW</span><span><i style="background:${C.vio}"></i>This day</span></div>
      ${combo({ labels: tl, bars: trend.map(t => t?.full ? t.loadMW : null), line: null, ref: (() => { const v = trend.map(t => t?.full ? t.loadMW : null).filter(ok); return v.length ? [{ v: v.reduce((p, q) => p + q, 0) / v.length, label: `30-day avg ${fc(v.reduce((p, q) => p + q, 0) / v.length)} MW` }] : []; })(), w: 700, h: 200, barColorOf: (v, i) => trendD[i] === d ? C.vio : C.blue, lineRange: [-0.5, 1.5] })}</div>
    <div class="two" style="margin-top:12px"><div class="box"><h2 style="margin-top:2px">Interruptions</h2>${intr.length ? `<table><tbody>${intr.map(z => `<tr><td class="l"><b>${esc(z.b.name)}</b></td><td class="l">${esc(z.i.type)}</td><td>${esc(z.i.hours || '')} h</td></tr>`).join('')}</tbody></table>` : '<div class="cap" style="font-size:11.5px">No interruption recorded on this day.</div>'}</div>
      <div class="box"><h2 style="margin-top:2px">Remarks</h2><ul class="rm">${ins.slice(0, 6).map(i => `<li>${esc(i.text)}</li>`).join('') || '<li>Nothing to note.</li>'}</ul></div></div>
    ${foot(`Daily energy audit ${fmtDate(d)}`, 2, 2)}</section>`;
  return page1 + page2;
}
function dailyXLSX(d) {
  const D = dailyData(d); if (!D) return null;
  const H = s => ({ v: s, s: 2 }), n3 = v => ({ v: ok(v) ? +v.toFixed(3) : '', s: 3 }), n2 = v => ({ v: ok(v) ? +v.toFixed(2) : '', s: 9 }), n0 = v => ({ v: ok(v) ? Math.round(v) : '', s: 5 });
  const rows = [[{ v: `Daily energy audit · ${fmtDate(d)} (${wd(d)})`, s: 1 }], ['400/220 kV Receiving Station, Karjat'], [],
    [{ v: 'Energy balance', s: 6 }], [H('Balance'), H('Energy in (MU)'), H('Energy out (MU)'), H('Loss (MU)'), H('Loss (%)'), H('Usual (%)')],
    ...balRows(D).map(r => [r[0], n3(r[1]), n3(r[2]), n3(r[3]), { v: ok(r[4]) ? +r[4].toFixed(2) : '', s: lossS(r[4]) }, { v: ok(r[5]) ? +r[5].toFixed(2) : '', s: 4 }]),
    [], ['Average load (MW)', n0(D.x.full ? D.x.loadMW : null)], ['ICT-1 loading (%)', n0(D.x.ictPct[0])], ['ICT-2 loading (%)', n0(D.x.ictPct[1])], [],
    [{ v: 'Meter readings', s: 6 }], [H('Bay'), H('Import previous'), H('Import today'), H('Import MWh'), H('Export previous'), H('Export today'), H('Export MWh'), H('Net MW'), H('Net MW 7-day'), H('Interruption'), ...(D.asmd ? [H('Import assessed (MWh)'), H('Export assessed (MWh)')] : [])],
    ...D.bays.map(r => [r.b.name, n2(r.pI), n2(r.cI), n2(r.mI), n2(r.pE), n2(r.cE), n2(r.mE), n0(r.net), n0(r.n7), r.intr ? `${r.intr.type}${r.intr.hours ? ' · ' + r.intr.hours + ' h' : ''}` : '', ...(D.asmd ? [n2(r.aI || null), n2(r.aE || null)] : [])]),
    [`${AUX.name} (kWh)`, '', '', '', n0(D.aux.p), n0(D.aux.c), n0(D.aux.k)], [], [{ v: 'Remarks', s: 6 }], ...D.ins.slice(0, 8).map(i => [i.text])];
  const tr = [[H('Date'), H('Average load (MW)'), H('Import (MU)'), H('Export (MU)'), H('Substation loss (%)'), H('400 kV loss (%)'), H('220 kV loss (%)'), H('ICT loss (%)')],
    ...D.trend.map((t, i) => t ? [fmtDate(D.trendD[i]), n0(t.full ? t.loadMW : null), n3(t.bal.SS.I), n3(t.bal.SS.E), { v: ok(t.bal.SS.loss) ? +t.bal.SS.loss.toFixed(2) : '', s: lossS(t.bal.SS.loss) }, { v: ok(t.bal.B4.loss) ? +t.bal.B4.loss.toFixed(2) : '', s: lossS(t.bal.B4.loss) }, { v: ok(t.bal.B2.loss) ? +t.bal.B2.loss.toFixed(2) : '', s: lossS(t.bal.B2.loss) }, { v: ok(t.ict.loss) ? +t.ict.loss.toFixed(2) : '', s: lossS(t.ict.loss) }] : [fmtDate(D.trendD[i])])];
  return xlsx([{ name: 'Daily audit', widths: [28, 16, 16, 14, 16, 16, 14, 11, 13, 24, 20, 20], rows }, { name: 'Last 30 days', widths: [14, 18, 14, 14, 18, 16, 16, 14], rows: tr }]);
}

// ---------- the monthly report of one feeder, bus or transformer ----------
function elemData(e, ym) {
  const md = monthDays(ym), rows = md.map(o => ({ ...o, m: metric(e, o.x) })), got = rows.filter(r => r.m);
  const lt = lifetime(e), isBay = e.kind === 'bay';
  const I = got.reduce((t, r) => t + r.m.inMU, 0), O = got.reduce((t, r) => t + r.m.outMU, 0);
  const loss = isBay ? null : I > 0 ? 100 * (I - O) / I : null, mw = avg(got.map(r => r.m.mw));
  const pk = got.reduce((p, r) => !p || r.m.mw > p.m.mw ? r : p, null), lo = got.reduce((p, r) => !p || r.m.mw < p.m.mw ? r : p, null);
  const usual = e.kind === 'bal' ? S.audit.norms().avgLoss[e.bal] : null;
  return { md, rows, got, lt, isBay, I, O, loss, mw, pk, lo, usual, outs: isBay ? got.filter(r => r.m.intr) : [] };
}
function elemHTML(e, ym) {
  const D = elemData(e, ym), { rows, got, lt, isBay, I, O, loss, mw, pk, lo, usual } = D;
  const kp = (l, v, u, ex = '', c = '') => `<div class="${c}"><span>${l}</span><b>${v}</b><small>${u}</small>${ex ? `<em>${ex}</em>` : ''}</div>`;
  const col = e.kind === 'ict' ? C.teal : e.id === 'b2' || ['205', '206', '209', '210', '211', '212'].includes(e.id) ? C.vio : C.blue;
  const say = [`${ymLabel(ym)}: ${got.length} of ${D.md.length} days entered.`, `Average load ${fc(mw)} MW.`, pk ? `Highest ${fc(pk.m.mw)} MW on ${fmtDate(pk.d)}, lowest ${fc(lo.m.mw)} MW on ${fmtDate(lo.d)}.` : '',
    !isBay && ok(loss) ? `Loss for the month ${f(loss)} % (${f(I - O, 3)} MU)${usual != null ? `; usual ${f(usual)} %` : ''}.` : '',
    isBay ? `${f(I, 3)} MU imported and ${f(O, 3)} MU exported: net ${I >= O ? 'into' : 'out of'} the substation.${D.outs.length ? ` Interruptions on ${D.outs.length} day${D.outs.length > 1 ? 's' : ''}.` : ''}` : ''].filter(Boolean).join(' ');
  const asmL = isBay ? inMonth(S.assess, ym).filter(z => z.k.slice(0, -1) === e.id) : [], asmT = asmL.length ? ` Assessment included: ${asmL.map(z => `${/I$/.test(z.k) ? 'import' : 'export'} ${f(z.mwh, 2)} MWh (${z.reason})`).join('; ')}.` : '';
  const labs = rows.map(r => String(+r.d.slice(8))), mv = rows.map(r => r.m ? (isBay ? r.m.smw : r.m.mw) : null);
  const dur = got.map(r => r.m.mw).sort((p, q) => q - p);
  const ll = lt.map(r => `${MON[+r.ym.slice(5) - 1]} ${r.ym.slice(2, 4)}`), sel = lt.findIndex(r => r.ym === ym);
  const page1 = `<section class="pg">${header(`${e.grp} · monthly energy report`, e.name, ymLabel(ym), e.sub)}
    <div class="say">${esc(say + asmT)}</div>
    <div class="kp k6" style="margin-top:10px">${kp(esc(e.inL), f(I, 3), 'MU')}${kp(esc(e.outL), f(O, 3), 'MU')}
      ${isBay ? kp('Net', f(Math.abs(I - O), 3), 'MU', I >= O ? 'into the substation' : 'out of the substation') : kp('Loss', f(loss), '%', `${f(I - O, 3)} MU`, lossCls(loss))}
      ${kp('Average load', fc(mw), 'MW', (() => { const pv = D.lt.find(r => r.ym === prevYm(ym)); const pa = pv && (isBay ? Math.abs(pv.avg) : pv.avg); return ok(pa) && pa > 1 && ok(mw) ? `${mw >= pa ? '▲' : '▼'} ${f(Math.abs(100 * (mw - pa) / pa), 1)} % on ${ymLabel(prevYm(ym))}` : ''; })())}${kp('Highest day', pk ? fc(pk.m.mw) : '–', 'MW', pk ? fmtDate(pk.d) : '')}${kp(e.kind === 'ict' ? 'Loading' : 'Lowest day', e.kind === 'ict' ? f(avg(got.map(r => r.m.pct)), 0) : lo ? fc(lo.m.mw) : '–', e.kind === 'ict' ? '% of 501 MVA' : 'MW', e.kind === 'ict' ? '' : lo ? fmtDate(lo.d) : '')}</div>
    <h2>Day by day · ${ymLabel(ym)}</h2><div class="box"><div class="dlg"><span><i style="background:${col}"></i>${isBay ? 'Average MW (above 0 import, below 0 export)' : 'Average MW'}</span></div>
      ${combo({ labels: labs, bars: mv, line: null, barColor: col, barColorOf: isBay ? v => v >= 0 ? C.blue : C.vio : null, ref: ok(mw) ? [{ v: isBay ? avg(mv) : mw, label: `month avg ${fc(isBay ? avg(mv) : mw)} MW` }] : [], h: 230, every: 2, lineRange: [-0.5, 1.5] })}</div>
    <div class="two" style="margin-top:12px"><div class="box"><h2 style="margin-top:2px">Load duration · ${ymLabel(ym)}</h2>${combo({ labels: dur.map((_, i) => String(i + 1)), bars: dur, barColor: col, h: 170, w: 340 })}<div class="cap">Days sorted from the highest average load to the lowest.</div></div>
      <div class="box"><h2 style="margin-top:2px">Month at a glance</h2><table><tbody>
        <tr><td class="l">Days entered</td><td>${got.length} / ${D.md.length}</td></tr><tr><td class="l">${esc(e.inL)}</td><td>${f(I, 3)} MU</td></tr><tr><td class="l">${esc(e.outL)}</td><td>${f(O, 3)} MU</td></tr>
        ${isBay ? `<tr><td class="l">Days with interruption</td><td>${D.outs.length}</td></tr>` : `<tr><td class="l">Loss</td><td class="${lossCls(loss)}">${f(loss)} %</td></tr><tr><td class="l">Days at ${LIM.lo} % or more</td><td>${got.filter(r => ok(r.m.loss) && Math.abs(r.m.loss) >= LIM.lo).length}</td></tr>`}
        <tr><td class="l">Average · highest · lowest</td><td>${fc(mw)} · ${pk ? fc(pk.m.mw) : '–'} · ${lo ? fc(lo.m.mw) : '–'} MW</td></tr></tbody></table></div></div>
    <h2>By day of the week · ${ymLabel(ym)}</h2><div class="box">${(() => { const W = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], v = W.map((_, k) => avg(got.filter(r => (new Date(r.d + 'T00:00').getDay() + 6) % 7 === k).map(r => r.m.mw)));
      return combo({ labels: W, bars: v, barColor: col, h: 140, ref: ok(mw) ? [{ v: mw, label: `month avg ${fc(mw)} MW` }] : [] }); })()}<div class="cap">Average load on each day of the week: a lighter Sunday is normal for industrial feeders.</div></div>
    ${foot(`${e.name} · ${ymLabel(ym)}`, 1, 3)}</section>`;
  const page2 = `<section class="pg">${header(`${e.grp} · monthly energy report`, e.name, ymLabel(ym), 'Daily table, newest first')}
    <table><thead><tr><th class="l">Date</th><th>${esc(e.inL)}<small style="display:block;font-weight:400">MU</small></th><th>${esc(e.outL)}<small style="display:block;font-weight:400">MU</small></th><th>Average<small style="display:block;font-weight:400">MW</small></th><th>${isBay ? 'Net' : 'Loss'}<small style="display:block;font-weight:400">${isBay ? 'MU' : '%'}</small></th>${isBay ? '<th class="l">Interruption</th>' : ''}</tr></thead>
    <tbody><tr class="tot"><td class="l">Month · ${got.length} days</td><td>${f(I, 3)}</td><td>${f(O, 3)}</td><td>${fc(mw)}</td><td class="${isBay ? '' : lossCls(loss)}">${isBay ? f(I - O, 3) : f(loss)}</td>${isBay ? '<td></td>' : ''}</tr>
    ${rows.filter(r => r.d <= S.audit.dates.at(-1)).reverse().map(r => r.m ? `<tr><td class="l">${fmtDate(r.d)}</td><td>${f(r.m.inMU, 3)}</td><td>${f(r.m.outMU, 3)}</td><td>${fc(r.m.mw)}</td><td class="${isBay ? '' : lossCls(r.m.loss)}">${isBay ? f(r.m.net, 3) : f(r.m.loss)}</td>${isBay ? `<td class="l">${r.m.intr ? esc(r.m.intr.type) : ''}</td>` : ''}</tr>` : `<tr><td class="l">${fmtDate(r.d)}</td><td colspan="${isBay ? 5 : 4}" style="color:${C.bad}">not entered</td></tr>`).join('')}</tbody></table>
    ${foot(`${e.name} · ${ymLabel(ym)}`, 2, 3)}</section>`;
  const page3 = `<section class="pg">${header(`${e.grp} · monthly energy report`, e.name, 'Since the first reading', `${ymLabel(lt[0]?.ym || ym)} to ${ymLabel(lt.at(-1)?.ym || ym)}`)}
    <h2>Monthly average load, with the range of daily averages</h2><div class="box">${lt.length ? rangeLine({ labels: ll, lo: lt.map(r => r.lo), hi: lt.map(r => r.hi), mid: lt.map(r => r.avg), color: col, sel }) : ''}<div class="cap">The shaded month is ${ymLabel(ym)}.</div></div>
    ${isBay ? `<h2>Net energy each month (MU)</h2><div class="box"><div class="dlg"><span><i style="background:${C.blue}"></i>Net import (above 0)</span><span><i style="background:${C.vio}"></i>Net export (below 0)</span></div>${combo({ labels: ll, bars: lt.map(r => r.I - r.O), barColorOf: v => v >= 0 ? C.blue : C.vio, bu: 'MU', h: 200 })}</div>`
      : `<h2>Energy per day, each month (MU)</h2><div class="box">${combo({ labels: ll, bars: lt.map(r => r.n ? r.I / r.n : null), barColor: col, bu: 'MU/day', h: 180, bfmt: v => v.toFixed(2) })}<div class="cap">Energy received per day entered: growth or fall in throughput, month on month.</div></div>`}
    <h2>Month by month</h2><table><thead><tr><th class="l">Month</th><th>Days</th><th>${esc(e.inL)}<small style="display:block;font-weight:400">MU</small></th><th>${esc(e.outL)}<small style="display:block;font-weight:400">MU</small></th><th>Average<small style="display:block;font-weight:400">MW</small></th><th>Range<small style="display:block;font-weight:400">MW</small></th>${isBay ? '' : '<th>Loss<small style="display:block;font-weight:400">%</small></th>'}</tr></thead>
    <tbody>${lt.slice().reverse().map(r => `<tr${r.ym === ym ? ' style="font-weight:700"' : ''}><td class="l">${ymLabel(r.ym)}</td><td>${r.n}</td><td>${f(r.I, 3)}</td><td>${f(r.O, 3)}</td><td>${fc(r.avg)}</td><td>${fc(r.lo)} – ${fc(r.hi)}</td>${isBay ? '' : `<td class="${lossCls(r.loss)}">${f(r.loss)}</td>`}</tr>`).join('')}</tbody></table>
    ${foot(`${e.name} · ${ymLabel(ym)}`, 3, 3)}</section>`;
  return page1 + page2 + page3 + loadPage(e, ym, D);
}
const prevYm = ym => { const t = new Date(+ym.slice(0, 4), +ym.slice(5) - 2, 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`; };
// an ICT or a line: its loading on the rating, the month's maximum from the register, and 12 months of both
function loadPage(e0, ym, D) {
  const e = MAXEL.find(x => x.id === e0.id); if (!e) return '';
  const V = lv(), R = rating(e), r = rowAt(e.id, ym), m = monthX(ym), mw = avgMW(e, m), ap = avgPct(e, mw), rp = r ? loadPct(e, r) : null;
  const rows = rowsOf(e.id), all = inSpan(rows, ym).reduce((b, q) => !b || (q.A ?? -1) > (b.A ?? -1) ? q : b, null), tr = trend(e, ym);
  const kp = (l, v, u, ex = '', c = '') => `<div class="${c}"><span>${l}</span><b>${v}</b><small>${u}</small>${ex ? `<em>${ex}</em>` : ''}</div>`;
  const days = D.got.map(x => ({ d: x.d, p: avgPct(e, avgMW(e, x.x)) })).filter(x => ok(x.p)), dHi = days.reduce((b, x) => !b || x.p > b.p ? x : b, null);
  const ks = [kp('Rating', R.v, R.u, e.kind === 'ict' ? '' : `${e.kv} kV`)];
  if (V.avg) ks.push(kp('Average loading', f(ap, 0), '%', `${fc(mw)} MW over the month`), kp('Busiest day', dHi ? f(dHi.p, 0) : '–', '%', dHi ? fmtDate(dHi.d) : ''));
  if (V.max) ks.push(kp('Maximum', r ? fc(r.A) : '–', 'A', r ? `${fc(r.MW)} MW · ${f(rp, 0)} %` : 'not in the register'));
  if (V.avg && V.max) ks.push(kp('Load factor', r && ok(mw) && r.MW > 0 ? f(100 * mw / r.MW, 0) : '–', '%', 'average ÷ maximum MW'));
  if (V.max) ks.push(kp(`Highest · ${spanLabel()}`, all ? fc(all.A) : '–', 'A', all ? `${f(loadPct(e, all), 0)} % <i>${esc(atTxt(all))}</i>` : ''));
  const sub = s2 => `<small style="display:block;font-weight:400">${s2}</small>`;
  const cols = [['l', 'Month', t => ymLabel(t.ym)]];
  if (V.avg) cols.push(['', 'Average' + sub('MW'), t => fc(t.mw)], ['', 'Average' + sub('% rating'), t => f(t.avg, 0)]);
  if (V.max) cols.push(['', 'Maximum' + sub('A'), (t, q) => q ? fc(q.A) : '–'], ['', 'Maximum' + sub('MW'), (t, q) => q ? fc(q.MW) : '–'],
    ['', 'Maximum' + sub('% rating'), t => t.max > 80 ? `<span style="color:${C.amb};font-weight:700">${f(t.max, 0)}</span>` : f(t.max, 0)], ['nw', 'When', (t, q) => q ? atDT(q, false) : '–']);
  if (V.max && tr.some(t => hasMin(rowAt(e.id, t.ym)))) cols.push(['', 'Minimum' + sub('MW'), (t, q) => q && ok(q.mnMW) ? f(q.mnMW, 0) : '–']);
  if (V.avg && V.max) cols.push(['', 'Load factor', (t, q) => q && ok(t.mw) && q.MW > 0 ? f(100 * t.mw / q.MW, 0) + ' %' : '–']);
  const lg = [V.max ? `<span><i style="background:${C.blue}"></i>Maximum, % of rating</span><span><i style="background:${C.amb}"></i>above 80 %</span>` : '', V.avg ? `<span><i style="background:${C.teal}"></i>Average, % of rating</span>` : ''].join('');
  return `<section class="pg">${header(`${e0.grp} · monthly energy report`, e0.name, ymLabel(ym), V.avg && V.max ? 'Loading on the rating and the maximum' : V.avg ? 'Average loading on the rating' : 'Maximum loading on the rating')}
    <div class="kp k${ks.length}">${ks.join('')}</div>
    ${V.max && hasMin(r) ? `<div class="say">Minimum of the month: <b>${minTxt(r)}</b> ${esc(atTxt(asMin(r), false))}. Highest MVAr: <b>${hiTxt(r)}</b>${r.hiDate ? ' on ' + fmtDate(r.hiDate) : ''}.${r.ct ? ` CT ratio ${esc(r.ct)}.` : ''}</div>` : ''}
    ${V.avg ? `<h2>Each day's average loading · ${ymLabel(ym)}</h2><div class="box">${combo({ labels: D.rows.map(x => String(+x.d.slice(8))), bars: D.rows.map(x => x.x ? avgPct(e, avgMW(e, x.x)) : null), barColor: C.teal, barColorOf: v => v > 80 ? C.amb : C.teal, bu: '% rating', h: 170, every: 2, bfmt: v => v.toFixed(0), ref: ok(rp) && V.max ? [{ v: rp, label: `month maximum ${f(rp, 0)} %` }] : [] })}
      <div class="cap">A day's average comes from its energy${V.max ? '; the maximum is the highest amps of the month from the register, so it sits above every day' : ''}.</div></div>` : ''}
    <h2>The last 12 months</h2><div class="box">${trendSVG(tr, { w: 700, h: 200, ...V })}<div class="dlg">${lg}</div></div>
    <table><thead><tr>${cols.map(c => `<th${c[0] === 'l' ? ' class="l"' : ''}>${c[1]}</th>`).join('')}</tr></thead>
    <tbody>${tr.slice().reverse().map(t => { const q = rowAt(e.id, t.ym); return `<tr${t.ym === ym ? ' style="font-weight:700"' : ''}>${cols.map(c => `<td${c[0] ? ` class="${c[0]}"` : ''}>${c[2](t, q)}</td>`).join('')}</tr>`; }).join('')}</tbody></table>
    ${foot(`${e0.name} · ${ymLabel(ym)}`, 4, 4)}</section>`;
}
function elemSheets(e, ym, named) {
  const D = elemData(e, ym), H = s => ({ v: s, s: 2 }), n3 = v => ({ v: ok(v) ? +v.toFixed(3) : '', s: 3 }), n0 = v => ({ v: ok(v) ? Math.round(v) : '', s: 5 }), L = v => ({ v: ok(v) ? +v.toFixed(2) : '', s: lossS(v) });
  const day = [[{ v: `${e.name} · ${ymLabel(ym)}`, s: 1 }], [e.sub], [],
    [H('Date'), H(`${e.inL} (MU)`), H(`${e.outL} (MU)`), H('Average (MW)'), H(D.isBay ? 'Net (MU)' : 'Loss (%)'), H(D.isBay ? 'Interruption' : '')],
    ...D.rows.map(r => r.m ? [fmtDate(r.d), n3(r.m.inMU), n3(r.m.outMU), n0(r.m.mw), D.isBay ? n3(r.m.net) : L(r.m.loss), D.isBay && r.m.intr ? r.m.intr.type : ''] : [fmtDate(r.d), 'not entered']),
    [{ v: 'Month', s: 6 }, n3(D.I), n3(D.O), n0(D.mw), D.isBay ? n3(D.I - D.O) : L(D.loss)]];
  const life = [[H('Month'), H('Days'), H(`${e.inL} (MU)`), H(`${e.outL} (MU)`), H('Average (MW)'), H('Lowest day (MW)'), H('Highest day (MW)'), H(D.isBay ? '' : 'Loss (%)')],
    ...D.lt.map(r => [ymLabel(r.ym), r.n, n3(r.I), n3(r.O), n0(r.avg), n0(r.lo), n0(r.hi), D.isBay ? '' : L(r.loss)])];
  return [{ name: named ? e.name : ymLabel(ym), widths: [16, 18, 18, 14, 14, 22], rows: day }, { name: named ? `${e.name} months` : 'All months', widths: [14, 8, 18, 18, 14, 16, 16, 12], rows: life }];
}
const elemXLSX = (e, ym) => xlsx(elemSheets(e, ym));

// ---------- several elements in one report: a summary page, then each element's own pages ----------
const GROUPS = [
  { id: 'all-ict', name: 'All ICTs', ids: ['ict1', 'ict2'] },
  { id: 'all-400', name: 'All 400 kV side', sub: '400 kV bus and lines', ids: ['b4', '404', '407', '410', '413'] },
  { id: 'all-220', name: 'All 220 kV side', sub: '220 kV bus and feeders', ids: ['b2', '205', '206', '209', '210', '211', '212'] },
  { id: 'all', name: 'All elements', sub: 'Substation, buses, ICTs and every bay' },
];
const grpEls = g => (g.ids || ENT.map(x => x.id)).map(id => ENT.find(x => x.id === id)).filter(Boolean);
function groupRows(g, ym) {
  return grpEls(g).map(e => { const D = elemData(e, ym); return { e, D, net: D.I - D.O, smw: D.isBay ? avg(D.got.map(r => r.m.smw)) : D.mw }; });
}
function groupHTML(g, ym) {
  const R = groupRows(g, ym), any = R.some(r => r.D.got.length);
  if (!any) return '';
  const bays = R.filter(r => r.D.isBay), lossy = R.filter(r => !r.D.isBay && ok(r.D.loss));
  const say = [`${ymLabel(ym)}: ${R.length} elements, ${R[0].D.got.length} of ${R[0].D.md.length} days entered.`,
    bays.length ? `Bays: ${f(bays.reduce((t, r) => t + r.D.I, 0), 3)} MU imported and ${f(bays.reduce((t, r) => t + r.D.O, 0), 3)} MU exported.` : ''].filter(Boolean).join(' ');
  const colOf = e => e.kind === 'ict' ? C.teal : e.kind === 'bal' ? C.mute : ['205', '206', '209', '210', '211', '212'].includes(e.id) ? C.vio : C.blue;
  const page = `<section class="pg">${header('Monthly energy report · summary', g.name, ymLabel(ym), g.sub || `${R.length} elements`)}
    <div class="say">${say}</div>
    <h2>Each element in ${ymLabel(ym)}</h2>
    <table><thead><tr><th class="l">Element</th><th>Days</th><th>In<small style="display:block;font-weight:400">MU</small></th><th>Out<small style="display:block;font-weight:400">MU</small></th><th>Average<small style="display:block;font-weight:400">MW</small></th><th>Highest day<small style="display:block;font-weight:400">MW</small></th><th>Lowest day<small style="display:block;font-weight:400">MW</small></th><th>Loss / net<small style="display:block;font-weight:400">% · MU</small></th></tr></thead>
    <tbody>${R.map(({ e, D, net }) => `<tr><td class="l"><b>${esc(e.name)}</b></td><td>${D.got.length}</td><td>${f(D.I, 3)}</td><td>${f(D.O, 3)}</td><td>${fc(D.mw)}</td><td>${D.pk ? fc(D.pk.m.mw) : '–'}</td><td>${D.lo ? fc(D.lo.m.mw) : '–'}</td>
      ${D.isBay ? `<td>${net >= 0 ? '+' : '−'}${f(Math.abs(net), 3)} MU</td>` : `<td class="${lossCls(D.loss)}">${f(D.loss)} %</td>`}</tr>`).join('')}</tbody></table>
    <h2>Average load</h2><div class="box">${hbars(R.map(({ e, smw }) => ({ label: e.name, v: smw, color: colOf(e) })), { cap: bays.length ? 'MW. Bays: right of the line = into the substation, left = out of it.' : 'MW' })}</div>
    ${(() => { const pr = R.filter(({ D }) => D.pk && ok(D.mw) && D.pk.m.mw > 0); return pr.length > 1 ? `<h2>Load factor for the month</h2><div class="box">${hbars(pr.map(({ e, D }) => ({ label: e.name, v: 100 * Math.abs(D.mw) / Math.abs(D.pk.m.mw), color: colOf(e) })), { unit: '%', cap: 'Average load as a share of the busiest day: high = steady loading, low = peaky' })}</div>` : ''; })()}
    ${foot(`${g.name} · ${ymLabel(ym)}`, 1, 1)}</section>`;
  return page + R.map(({ e }) => elemHTML(e, ym)).join('');
}
function groupXLSX(g, ym) {
  const R = groupRows(g, ym), H = s => ({ v: s, s: 2 }), n3 = v => ({ v: ok(v) ? +v.toFixed(3) : '', s: 3 }), n0 = v => ({ v: ok(v) ? Math.round(v) : '', s: 5 }), L = v => ({ v: ok(v) ? +v.toFixed(2) : '', s: lossS(v) });
  const sum = [[{ v: `${g.name} · ${ymLabel(ym)}`, s: 1 }], [g.sub || ''], [],
    [H('Element'), H('Days'), H('In (MU)'), H('Out (MU)'), H('Average (MW)'), H('Highest day (MW)'), H('Lowest day (MW)'), H('Loss (%)'), H('Net (MU)')],
    ...R.map(({ e, D, net }) => [e.name, D.got.length, n3(D.I), n3(D.O), n0(D.mw), n0(D.pk?.m.mw), n0(D.lo?.m.mw), D.isBay ? '' : L(D.loss), D.isBay ? n3(net) : ''])];
  return xlsx([{ name: 'Summary', widths: [24, 8, 14, 14, 14, 16, 16, 10, 12], rows: sum }, ...R.flatMap(({ e }) => elemSheets(e, ym, true))]);
}

// ---------- the substation's own consumption (MSEDCL station-supply meter), one month ----------
// Same days and same rule as the Station load page: a reading that does not fit is shown but left out of the totals.
function stationMonths() {
  const by = new Map();
  for (const o of stationDays()) { const m = o.d.slice(0, 7); if (!by.has(m)) by.set(m, []); by.get(m).push(o); }
  return [...by].map(([ym, days]) => { const g = days.filter(o => !o.lv), n = g.reduce((t, o) => t + o.gap, 0), kwh = g.reduce((t, o) => t + o.kwh, 0), sd = g.filter(o => ok(o.ss));
    const mu = sd.reduce((t, o) => t + o.ss, 0), top1 = g.reduce((b, o) => !b || o.day > b.day ? o : b, null), low = g.reduce((b, o) => !b || o.day < b.day ? o : b, null);
    return { ym, days, g, n, kwh, day: n ? kwh / n : null, kw: n ? kwh / n / 24 : null, share: mu > 0 ? sd.reduce((t, o) => t + o.kwh, 0) / mu : null, hi: top1, lo: low }; }).sort((x, y) => x.ym < y.ym ? -1 : 1);
}
function stationHTML(ym) {
  const all = stationMonths(), i = all.findIndex(m => m.ym === ym), M = all[i]; if (!M || !M.g.length) return '';
  const pv = all.find(m => m.ym === prevYm(ym) && m.g.length), ly = all.find(m => m.ym === `${+ym.slice(0, 4) - 1}${ym.slice(4)}` && m.g.length), left = M.days.length - M.g.length;
  const kp = (l, v, u, ex = '') => `<div><span>${l}</span><b>${v}</b><small>${u}</small>${ex ? `<em>${ex}</em>` : ''}</div>`;
  const ch = (now, was) => ok(now) && ok(was) && was > 0 ? `${now >= was ? '▲' : '▼'} ${f(Math.abs(100 * (now - was) / was), 1)} %` : '';
  const sub = t => `<small style="display:block;font-weight:400">${t}</small>`;
  const lastD = M.days.at(-1).d, nDays = new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate();
  const labs = Array.from({ length: nDays }, (_, k) => String(k + 1)), at = new Map(M.days.map(o => [+o.d.slice(8), o]));
  const bars = labs.map(k => { const o = at.get(+k); return o && !o.lv ? o.day : null; });
  const W = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], wk = W.map((_, k) => avg(M.g.filter(o => o.gap === 1 && (new Date(o.d + 'T00:00').getDay() + 6) % 7 === k).map(o => o.day)));
  const dur = M.g.map(o => o.kw).sort((p, q) => q - p), yr = all.slice(Math.max(0, i - 23), i + 1).filter(m => m.g.length);
  const say = [`${ymLabel(ym)}: the substation used ${fc(M.kwh)} kWh over ${M.n} day${M.n === 1 ? '' : 's'}, ${fc(M.day)} kWh a day or ${f(M.kw, 1)} kW on average.`,
    `Highest ${fc(M.hi.day)} kWh on ${fmtDate(M.hi.d)}, lowest ${fc(M.lo.day)} kWh on ${fmtDate(M.lo.d)}.`,
    left ? `${left} reading${left === 1 ? '' : 's'} did not fit and ${left === 1 ? 'is' : 'are'} left out of these figures.` : ''].filter(Boolean).join(' ');
  const hd = (t, r) => header('Station consumption · monthly report', t, ymLabel(ym), r);
  const page1 = `<section class="pg">${hd('Substation’s own consumption', 'MSEDCL station-supply meter')}
    <div class="say">${esc(say)}</div>
    <div class="kp k6" style="margin-top:10px">${kp('Used', fc(M.kwh), 'kWh', `${M.n} days`)}${kp('A day', fc(M.day), 'kWh', pv ? `${ch(M.day, pv.day)} on ${ymLabel(pv.ym)}` : '')}${kp('Average load', f(M.kw, 1), 'kW', ly ? `${ch(M.day, ly.day)} on ${ymLabel(ly.ym)}` : '')}
      ${kp('Highest day', f(M.hi.kw, 1), 'kW', fmtDate(M.hi.d))}${kp('Lowest day', f(M.lo.kw, 1), 'kW', fmtDate(M.lo.d))}${kp('For each MU in', f(M.share, 1), 'kWh', 'MU into the substation')}</div>
    <h2>Each day · kWh used (dashed line: month average ${fc(M.day)})</h2><div class="box">${combo({ labels: labs, bars, line: null, barColor: C.blue, bu: 'kWh', h: 210, every: 2, ref: [{ v: M.day, label: '' }] })}</div>
    <div class="two" style="margin-top:12px"><div class="box"><h2 style="margin-top:2px">Day of the week · kWh</h2>${combo({ labels: W, bars: wk, line: null, barColor: C.teal, bu: 'kWh', h: 170, w: 340 })}</div>
      <div class="box"><h2 style="margin-top:2px">Load duration · kW</h2>${combo({ labels: dur.map((_, k) => String(k + 1)), bars: dur, line: null, barColor: C.vio, bu: 'kW', h: 170, w: 340, bfmt: v => v.toFixed(1) })}</div></div>
    <h2>Month by month · average kW</h2><div class="box">${combo({ labels: yr.map(m => `${MON[+m.ym.slice(5) - 1]} ${m.ym.slice(2, 4)}`), bars: yr.map(m => m.kw), line: null, barColorOf: (v, k) => yr[k].ym === ym ? C.vio : C.blue, bu: 'kW', h: 170, bfmt: v => v.toFixed(1), every: yr.length > 12 ? 2 : 1 })}</div>
    ${foot(`Station consumption · ${ymLabel(ym)}`, 1, 3)}</section>`;
  const page2 = `<section class="pg">${hd('Daily readings', 'Newest first')}
    <table><thead><tr><th class="l">Date</th><th>Previous${sub('kWh')}</th><th>Reading${sub('kWh')}</th><th>Used${sub('kWh')}</th><th>Average${sub('kW')}</th><th>Against usual${sub('%')}</th><th class="l">Note</th></tr></thead>
    <tbody><tr class="tot"><td class="l">Month · ${M.n} days</td><td></td><td></td><td>${fc(M.kwh)}</td><td>${f(M.kw, 1)}</td><td></td><td class="l"></td></tr>
    ${labs.map(k => `${ym}-${k.padStart(2, '0')}`).filter(z => z <= lastD).reverse().map(z => { const o = at.get(+z.slice(8)); if (!o) return `<tr><td class="l">${fmtDate(z)}</td><td colspan="6" style="color:${C.bad}">no reading to compare</td></tr>`;
      return `<tr><td class="l">${fmtDate(z)}</td><td>${fc(S.audit.raw(o.p, 'AUX'))}</td><td>${fc(o.read)}</td><td>${fc(o.kwh)}</td><td>${f(o.kw, 1)}</td><td>${o.norm ? (o.day >= o.norm ? '+' : '−') + f(Math.abs(100 * (o.day - o.norm) / o.norm), 0) : '–'}</td><td class="l">${o.lv ? `<span style="color:${C.bad}">does not fit, left out</span>` : o.gap > 1 ? `covers ${o.gap} days` : ''}</td></tr>`; }).join('')}</tbody></table>
    <div class="cap">Used = reading less the one before${(+S.meters?.AUX?.mf || 1) !== 1 ? ` × ${esc(S.meters.AUX.mf)}` : ''}. Usual = the middle value of the days around it.</div>
    ${foot(`Station consumption · ${ymLabel(ym)}`, 2, 3)}</section>`;
  const page3 = `<section class="pg">${hd('Month by month', 'Newest first, up to 24 months')}
    <table><thead><tr><th class="l">Month</th><th>Days</th><th>Used${sub('kWh')}</th><th>A day${sub('kWh')}</th><th>Average${sub('kW')}</th><th>Highest day${sub('kW')}</th><th>Lowest day${sub('kW')}</th><th>For each MU in${sub('kWh')}</th></tr></thead>
    <tbody>${yr.slice().reverse().map(m => `<tr${m.ym === ym ? ' style="font-weight:700"' : ''}><td class="l">${ymLabel(m.ym)}</td><td>${m.n}</td><td>${fc(m.kwh)}</td><td>${fc(m.day)}</td><td>${f(m.kw, 1)}</td><td>${f(m.hi.kw, 1)}</td><td>${f(m.lo.kw, 1)}</td><td>${f(m.share, 1)}</td></tr>`).join('')}</tbody></table>
    ${foot(`Station consumption · ${ymLabel(ym)}`, 3, 3)}</section>`;
  return page1 + page2 + page3;
}

// ---------- the page ----------
let STYLE_ON = false;
export function downloadsPage(main, arg) {
  const a = S.audit;
  if (!a.dates.length) { main.innerHTML = top('Downloads') + '<div class="card empty">No readings yet.</div>'; return; }
  if (!STYLE_ON) { const st = document.createElement('style'); st.textContent = DOC_CSS; document.head.append(st); STYLE_ON = true; }
  const months = [...new Set(a.dates.map(d => d.slice(0, 7)))].reverse(), last = a.dates.at(-1);
  const [kind0, p1, p2] = String(arg || '').split('/');
  const kind = kind0 === 'element' || kind0 === 'flow' || kind0 === 'max' || kind0 === 'station' ? kind0 : 'daily';
  const d = (kind === 'daily' || kind === 'flow') && a.has(p1) ? p1 : last;
  // the flow report: the last day, and by default the last complete month before it
  const prevYm = (() => { const t = new Date(+last.slice(0, 4), +last.slice(5, 7) - 2, 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`; })();
  const fym = kind === 'flow' && months.includes(p2) ? p2 : months.includes(prevYm) ? prevYm : months[0];
  const mlMs = mlMonths(), mym = kind === 'max' && mlMs.includes(p1) ? p1 : mlMs[0];
  const stMs = kind === 'station' ? stationMonths().filter(m => m.g.length).map(m => m.ym).reverse() : [], sym = stMs.includes(p1) ? p1 : stMs[0];
  const g = GROUPS.find(x => x.id === p1), e = g ? null : ENT.find(x => x.id === p1) || ENT[0], ym = months.includes(p2) ? p2 : months[0], sel = g ? g.id : e.id;
  main.innerHTML = top('Downloads', 'Reports to save as PDF or Excel. PDF pages carry the graphs.') +
  `<nav class="seg dlseg" role="tablist"><a role="tab" href="#/downloads/daily/${d}" aria-selected="${kind === 'daily'}">${icon('cal')} Daily energy audit</a><a role="tab" href="#/downloads/element/${sel}/${ym}" aria-selected="${kind === 'element'}">${icon('cards')} Feeder, bus and ICT monthly report</a><a role="tab" href="#/downloads/flow/${d}/${fym}" aria-selected="${kind === 'flow'}">${icon('sld')} Energy flow and loading</a><a role="tab" href="#/downloads/max/${mlMs[0] || ''}" aria-selected="${kind === 'max'}">${icon('gauge')} Maximum loading</a><a role="tab" href="#/downloads/station" aria-selected="${kind === 'station'}">${icon('bolt')} Station consumption</a><a href="#/report">${icon('report')} Monthly audit and SLD</a></nav>
   <section class="card dlbar">${kind === 'daily'
    ? `<label class="f">Date<input type="date" id="dld" value="${d}" min="${a.dates[0]}" max="${last}"></label>`
    : kind === 'station' ? (stMs.length ? `<label class="f">Month<select id="dlm">${stMs.map(x => `<option value="${x}" ${x === sym ? 'selected' : ''}>${ymLabel(x)}</option>`).join('')}</select></label>` : '')
    : kind === 'max' ? (mlMs.length ? `<label class="f">Month<select id="dlm">${mlMs.map(x => `<option value="${x}" ${x === mym ? 'selected' : ''}>${ymLabel(x)}</option>`).join('')}</select></label>` : '')
    : kind === 'flow' ? `<label class="f">Day<input type="date" id="dld" value="${d}" min="${a.dates[0]}" max="${last}"></label>
       <label class="f">Month<select id="dlm">${months.map(x => `<option value="${x}" ${x === fym ? 'selected' : ''}>${ymLabel(x)}</option>`).join('')}</select></label>`
    : `<label class="f">Element<select id="dle"><optgroup label="Several together">${GROUPS.map(x => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)}${x.sub ? ` (${esc(x.sub)})` : ''}</option>`).join('')}</optgroup>${[...new Set(ENT.map(x => x.grp))].map(g => `<optgroup label="${esc(g)}">${ENT.filter(x => x.grp === g).map(x => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
       <label class="f">Month<select id="dlm">${months.map(x => `<option value="${x}" ${x === ym ? 'selected' : ''}>${ymLabel(x)}</option>`).join('')}</select></label>`}
     ${kind !== 'daily' && kind !== 'station' ? `<div class="f lvf"><span>Loading shown</span>${lvToggle('Loading shown in the report')}</div><div class="f lvf"><span>Highest over</span>${spanToggle()}</div>` : ''}<span class="sp"></span><button class="btn pri" id="dlpdf">${icon('print')}<span>PDF</span></button><button class="btn" id="dlx">${icon('report')}<span>Excel</span></button></section>
   <div class="dlwrap"><div class="dlprev"><div class="dd" id="dlpaper"></div></div><aside class="card dlside" id="dlside"></aside></div>`;
  if (kind === 'max') mlStyle();
  const html = kind === 'station' ? (sym ? stationHTML(sym) : '') : kind === 'max' ? (mym ? mlPages(mym) : '') : kind === 'daily' ? dailyHTML(d) : kind === 'flow' ? flowHTML(d, fym) : g ? groupHTML(g, ym) : elemHTML(e, ym);
  $('#dlpaper').innerHTML = html || `<div class="card empty">${kind === 'daily' ? 'The previous day must be entered first.' : kind === 'station' ? 'No station-supply readings yet. Enter the MSEDCL meter with the daily readings.' : kind === 'max' ? 'No maximum loading recorded yet. Import or enter it on the Maximum loading page.' : 'Nothing entered for this month.'}</div>`;
  // number the pages through the whole document (a group report joins several elements' pages)
  const fts = $$('#dlpaper .pg .ft span:last-child'); fts.forEach((s, i) => { s.textContent = `Page ${i + 1} of ${fts.length}`; });
  // beside the paper on a wide screen: what the file holds, each page a link
  const pgs = $$('#dlpaper .pg');
  $('#dlside').innerHTML = `<div class="eyebrow">In this file</div><h3 style="margin:4px 0 2px">${pgs.length} page${pgs.length === 1 ? '' : 's'}, A4 portrait</h3>
    <p class="small muted" style="margin:0 0 10px">PDF pages carry the graphs. The Excel file has the same figures${g ? ', a summary sheet and two sheets for each element' : ''}.</p>
    <ol class="dltoc">${pgs.map((pg, i) => `<li><a href="#" data-pg="${i}"><b>${esc(pg.querySelector('h1')?.textContent || '')}</b><span>${esc(pg.querySelector('.hd .rt')?.textContent || pg.querySelector('.ey')?.textContent || '')}</span></a></li>`).join('')}</ol>`;
  $('#dlside').onclick = ev => { const l = ev.target.closest('[data-pg]'); if (!l) return; ev.preventDefault(); pgs[+l.dataset.pg]?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const name = kind === 'station' ? `Station-consumption-${sym}` : kind === 'max' ? `Maximum-loading-${mym}` : kind === 'daily' ? `Daily-energy-audit-${d}` : kind === 'flow' ? `Energy-flow-and-loading-${d}-${fym}` : `${(g || e).name.replace(/[^A-Za-z0-9]+/g, '-')}-${ym}`;
  $('#dlpdf').onclick = async () => {
    if (!html) return; const b = $('#dlpdf'), lab = b.innerHTML; b.disabled = true; b.innerHTML = '<span>Making PDF…</span>';
    try { saveFile(await pdfOf(name), name + '.pdf'); toast('PDF saved.', 'good'); } catch (err) { toast('Could not make the PDF: ' + err.message, 'bad', 6000); }
    finally { b.disabled = false; b.innerHTML = lab; }
  };
  $('#dlx').onclick = async () => { if (!html) return; const b = $('#dlx'), lab = b.innerHTML; b.disabled = true; b.innerHTML = '<span>Making Excel…</span>';
    try { saveBlob(await xlOf(), name + '.xlsx'); toast('Excel file saved: one sheet for each page, as shown.', 'good'); } catch (err) { toast('Could not make the Excel file: ' + err.message, 'bad', 6000); } finally { b.disabled = false; b.innerHTML = lab; } };
  if (kind === 'station') { const m = $('#dlm'); if (m) m.onchange = ev => { location.hash = '#/downloads/station/' + ev.target.value; }; }
  else if (kind === 'max') { const m = $('#dlm'); if (m) m.onchange = ev => { location.hash = '#/downloads/max/' + ev.target.value; }; }
  else if (kind === 'flow') { const go = () => { const v = $('#dld').value; location.hash = `#/downloads/flow/${a.has(v) ? v : a.dates.filter(x => x <= v).pop() || last}/${$('#dlm').value}`; }; $('#dld').onchange = go; $('#dlm').onchange = go; }
  else if (kind === 'daily') { $('#dld').onchange = ev => { const v = ev.target.value; location.hash = `#/downloads/daily/${a.has(v) ? v : a.dates.filter(x => x <= v).pop() || last}`; }; }
  else { const go = () => { location.hash = `#/downloads/element/${$('#dle').value}/${$('#dlm').value}`; }; $('#dle').onchange = go; $('#dlm').onchange = go; }
  bindLv(main); DL = [main, arg];
  fitPaper();
}
let DL = null;
document.addEventListener('kea:lv', () => { if (DL && location.hash.startsWith('#/downloads') && document.body.contains(DL[0].querySelector('#dlpaper'))) { const y = scrollY; downloadsPage(...DL); scrollTo(0, y); } });
// on a phone the A4 page is scaled to the screen width; pinch to zoom
function fitPaper() {
  const box = $('.dlprev'), p = $('#dlpaper'); if (!box || !p) return;
  const w = box.clientWidth, fit = Math.min(1, (w - 8) / 794), full = box.classList.contains('full'), z = full ? 1 : fit;
  p.style.transform = z < 1 ? `scale(${z})` : ''; p.style.transformOrigin = 'top left';
  box.style.height = z < 1 ? `${p.scrollHeight * z + 10}px` : '';
  // on a phone the page is shrunk to fit; one tap shows it at full size, to read by scrolling sideways
  let zb = box.previousElementSibling?.classList.contains('dlzoom') ? box.previousElementSibling : null;
  if (fit < 0.9) {
    if (!zb) { zb = document.createElement('button'); zb.type = 'button'; zb.className = 'btn sm dlzoom'; box.before(zb); zb.onclick = () => { box.classList.toggle('full'); fitPaper(); zb.scrollIntoView({ block: 'nearest' }); }; }
    zb.setAttribute('aria-pressed', full); zb.innerHTML = full ? 'Fit the page to the screen' : 'Show at full size to read · scroll sideways';
  } else { zb?.remove(); box.classList.remove('full'); }
}
addEventListener('resize', () => { if (location.hash.startsWith('#/downloads') || location.hash.startsWith('#/maxload/report')) fitPaper(); });

// Excel from the same pages as the preview and the PDF (drawn at full size, like the PDF)
async function xlOf() {
  const { pagesXLSX } = await import('./xlpages.js'), p = document.getElementById('dlpaper'), box = p?.closest('.dlprev');
  p.classList.add('snap'); p.style.transform = ''; if (box) box.style.height = '';
  try { return await pagesXLSX([...p.querySelectorAll('.pg')]); } finally { p.classList.remove('snap'); fitPaper(); }
}
// shared with the maximum-loading report
export { C, nice, pct, tx, combo, curve, curveSeries, pointLabels, DOC_CSS, header, foot, xlsx, fitPaper, pdfOf, xlOf };
export function docStyle() { if (!STYLE_ON) { const st = document.createElement('style'); st.textContent = DOC_CSS; document.head.append(st); STYLE_ON = true; } }
