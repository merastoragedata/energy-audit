// Monthly energy audit: average and / or maximum loading on the single line diagram, one A4 landscape page.
import { S } from './state.js';
import { fmtDate } from './engine.js';
import { MAXEL, bayFull } from './channels.js';
import { esc } from './ui.js';
import { C } from './download.js';
import { lv } from './lv.js';
import { atTxt, rowAt, rowsOf, peak, loadPct } from './maxload.js';
import { avgPct } from './flowdata.js';
import { hasMin } from './maxmin.js';

const ok = v => v != null && Number.isFinite(v);
const f = (v, dp = 0) => ok(v) ? v.toFixed(dp) : '–';
const W = 1400, H = 990;
const EL = Object.fromEntries(MAXEL.map(e => [e.id, e]));
const t = (x, y, s, size = 20, o = {}) => `<text x="${x}" y="${y}" text-anchor="${o.a || 'start'}" style="font-family:${o.h ? 'Oswald Rep' : 'Arimo Rep'},Arial,sans-serif;font-size:${size}px;font-weight:${o.w || 400};fill:${o.c || C.ink}">${esc(String(s))}</text>`;

/** The lines of a box: [text, size, weight, colour, height]. */
function loadLines(e, avg, r, V) {
  const big = e.kv === 400 ? 31 : 27;
  const out = [], lab = (s, c) => out.push([s, 20, 700, c, 30]), val = (s, p) => out.push([s, big, 700, p > 80 ? C.amb : C.ink, big + 4]);
  if (V.avg) { const p = avgPct(e, avg); lab('Average', C.teal); val(`${f(avg)} MW · ${f(p)} %`, p); }
  if (V.max) {
    lab('Maximum', C.blue);
    if (!r || !ok(r.A ?? r.MW)) out.push(['not entered', 21, 400, C.ink2, 28]);
    else { const p = loadPct(e, r), w = atTxt(r, false).replace('@ ', ''); val(`${f(r.MW)} MW · ${f(p)} %`, p); out.push([`${f(r.A)} A`, 23, 400, C.ink, 28]); if (w) out.push([w, 19, 400, C.ink2, 26]); }
    if (hasMin(r)) out.push([minLine(r), 21, 700, C.ink, 30]);
  }
  return out;
}
/** The month's minimum in one line, where it was entered. */
const minLine = r => hasMin(r) ? `Min ${ok(r.mnMW) ? f(r.mnMW) + ' MW' : ''}${ok(r.mnA) ? `${ok(r.mnMW) ? ' · ' : ''}${f(r.mnA)} A` : ''}` : '';
/** The same with the all-time maximum added, in smaller type: [text, size, weight, colour, height, label on the same line]. */
function loadLinesAll(e, avg, r, V) {
  const out = [], wide = e.kv === 400;
  const row = (l, c, v, p) => { const o = [v, 23, 700, p > 80 ? C.amb : C.ink, 30]; if (wide) o.push([l, c]); else out.push([l, 18, 700, c, 25]); out.push(o); };
  const mx = (l, c, q) => { if (!q || !ok(q.A ?? q.MW)) return row(l, c, 'not entered'); const p = loadPct(e, q); row(l, c, `${f(q.MW)} MW · ${f(p)} %`, p);
    out.push([[`${f(q.A)} A`, atTxt(q).replace('@ ', '').replace(' hrs', '')].filter(Boolean).join(' · '), 17, 400, C.ink2, 24, wide ? [] : undefined]); };
  if (V.avg) { const p = avgPct(e, avg); row('Average', C.teal, `${f(avg)} MW · ${f(p)} %`, p); }
  if (V.max) mx('Maximum', C.blue, r);
  if (V.max && hasMin(r)) out.push([minLine(r), wide ? 20 : 18, 700, C.ink, 25, wide ? [] : undefined]);
  mx('All-time max', C.vio, peak(rowsOf(e.id)));
  return out;
}
const boxH = (nl, ls) => 10 + nl * 27 + ls.reduce((a, l) => a + l[4], 0) + 12;
function box(x, y, w, names, ls, col, tint) {
  const band = names.length * 27 + 10;
  let s = `<rect x="${x}" y="${y}" width="${w}" height="${boxH(names.length, ls)}" rx="8" fill="#fff" stroke="${col}" stroke-width="1.5"/><rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${band}" rx="7" fill="${tint}"/>`, yy = y + band - 3;
  names.forEach((n, i) => { s += t(x + w / 2, y + 27 + i * 27, n, 22, { a: 'middle', w: 700 }); });
  for (const [v, z, wt, c, h, lab] of ls) { yy += h; s += lab ? (lab[0] ? t(x + 14, yy, lab[0], 19, { w: 700, c: lab[1] }) : '') + t(x + w - 14, yy, v, z, { a: 'end', w: wt, c }) : t(x + w / 2, yy, v, z, { a: 'middle', w: wt, c }); }
  return s;
}
function wire(x, y1, y2, v, down, col) {
  const m = (y1 + y2) / 2, a = down ? 1 : -1;
  return `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="${col}" stroke-width="4"/>` + (Math.abs(v) < 1e-6 ? '' : `<polygon points="${x - 11},${m - 9 * a} ${x + 11},${m - 9 * a} ${x},${m + 11 * a}" fill="${col}"/>`);
}

/** Is the all-time maximum printed too? */
export const sldAll = () => localStorage.getItem('kea.sldall') !== '0';
/** The page as HTML (one 1400 × 990 drawing), or '' when the month is not complete. ym: '2026-11' */
export function sldPrintHTML(ym, V = { ...lv(), all: sldAll() }) {
  const a = S.audit, [y, m] = ym.split('-').map(Number), r = a.month(y, m); if (!r) return '';
  const E = Object.fromEntries(r.rows.map(q => [q.key, q.mwh])), hours = 24 * new Date(y, m, 0).getDate();
  const avg = e => { const v = e.avg.map(c => E[c]); return v.every(ok) ? v.reduce((p, q) => p + q, 0) / hours : null; };
  const raw = id => (V.all ? loadLinesAll : loadLines)(EL[id], avg(EL[id]), rowAt(id, ym), V), tall = ids => Math.max(...ids.map(i => raw(i).reduce((p, l) => p + l[4], 0)));
  const sum = tall(['404', '407', '410', '413']) + tall(['205', '206', '209', '210', '211', '212']) + tall(['ict1', 'ict2']), k = Math.min(1, 560 / sum);   // what the page leaves for the rows of the three boxes
  const lines = id => raw(id).map(([v, z, w, c, h, lab]) => [v, z * k, w, c, h * k, lab]), net = b => (E[b + 'I'] || 0) - (E[b + 'E'] || 0);
  const top = (n, ids) => Math.max(...ids.map(i => boxH(n, lines(i)))), h4 = top(1, ['404', '407', '410', '413']), h2 = top(2, ['205', '206', '209', '210', '211', '212']), hi = top(1, ['ict1', 'ict2']), gap = Math.min(330, Math.max(hi + 34, 940 - 92 - h4 - h2 - 84));
  const Y4 = 92 + Math.max(0, (852 - h4 - h2 - 84 - gap) / 2) + h4 + 42, Y2 = Y4 + gap;
  const month = new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="display:block" role="img" aria-label="Single line diagram, ${esc(month)}">`;
  s += t(20, 38, `Single line diagram · ${[V.avg && 'average', V.max && 'maximum', V.all && 'all-time maximum'].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1')} loading`, 30, { h: 1, w: 600 }) + t(W - 20, 38, month, 30, { h: 1, w: 600, a: 'end', c: C.blue })
    + t(20, 64, '400/220 kV Receiving Station, Karjat · MSETCL', 19, { c: C.ink2 }) + t(W - 20, 64, `${fmtDate(r.start)} to ${fmtDate(r.end)}`, 19, { a: 'end', c: C.ink2 })
    + `<line x1="20" x2="${W - 20}" y1="73" y2="73" stroke="${C.blue}" stroke-width="3"/>`;
  const w4 = 332;
  ['404', '407', '410', '413'].forEach((b, i) => { const x = 20 + i * 342.6, ls = lines(b), h = boxH(1, ls), yb = Y4 - 42 - h, n = net(b), col = n >= 0 ? C.blue : C.vio;
    s += wire(x + w4 / 2, yb + h, Y4, n, n >= 0, col) + box(x, yb, w4, [bayFull(b)], ls, C.blue, C.blueL); });
  const w2 = 222;
  ['205', '206', '209', '210', '211', '212'].forEach((b, i) => { const x = 20 + i * 227.6, n = -net(b), col = n >= 0 ? C.vio : C.amb;
    s += wire(x + w2 / 2, Y2, Y2 + 42, n, n >= 0, col) + box(x, Y2 + 42, w2, bayFull(b).split(/(?<=–)/), lines(b), C.vio, C.vioL); });
  const mid = (Y4 + Y2) / 2;
  for (const [n, X] of [[1, 270], [2, 830]]) {
    const ls = lines('ict' + n), h = boxH(1, ls), k = (E[`H${n}E`] || 0) >= (E[`H${n}I`] || 0) ? 1 : -1;
    s += `<line x1="${X}" x2="${X}" y1="${Y4}" y2="${Y2}" stroke="${C.teal}" stroke-width="4"/><polygon points="${X - 11},${Y4 + 46 - 9 * k} ${X + 11},${Y4 + 46 - 9 * k} ${X},${Y4 + 46 + 11 * k}" fill="${C.teal}"/>
      <circle cx="${X}" cy="${mid - 20}" r="32" fill="#fff" stroke="${C.teal}" stroke-width="3.5"/><circle cx="${X}" cy="${mid + 20}" r="32" fill="#fff" fill-opacity=".6" stroke="${C.teal}" stroke-width="3.5"/>` + box(X + 56, mid - h / 2, 330, [EL['ict' + n].name], ls, C.teal, '#CCFBF1');
  }
  for (const [yy, col, l] of [[Y4, C.blue, '400 kV bus'], [Y2, C.vio, '220 kV bus']]) s += `<rect x="20" y="${yy - 6}" width="${W - 40}" height="12" rx="6" fill="${col}"/>` + t(22, yy + (yy === Y4 ? 32 : -17), l, 22, { w: 700, c: col });
  s += t(20, 974, 'MW · % of rating. Amber: above 80 %.', 19, { c: C.ink2 });
  return `<div class="sldp" style="width:${W}px;height:${H}px;background:#fff">${s}</svg></div>`;
}
