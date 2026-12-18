// Live energy-flow diagram (home page and sign-in).
import { esc } from './ui.js';
import { bayFull, split2 } from './channels.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const curve = (x1, y1, x2, y2) => { const m = (x1 + x2) / 2; return `M${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2} ${y2}`; };

// One link: a faint base path plus a moving current whose width and speed follow MW.
function link(d, mw, max, color, rev, label) {
  const w = clamp(2 + 16 * Math.abs(mw || 0) / (max || 1), 1.5, 18), dur = clamp(7 - 6 * Math.abs(mw || 0) / (max || 1), 1.4, 7);
  const idle = !mw || Math.abs(mw) < 0.5;
  return `<g class="node"><title>${esc(label)}: ${Math.abs(mw || 0).toFixed(1)} MW</title><path class="lk" d="${d}" stroke="${color}" stroke-width="${w}"/>
    ${idle ? '' : `<path class="cur ${rev ? 'rev' : ''}" d="${d}" stroke="${color}" color="${color}" stroke-width="${Math.max(2, w * .55)}" style="animation-duration:${dur.toFixed(2)}s"/>`}</g>`;
}

/**
 * Energy flow through the substation for one day.
 * mw: { key: average MW } for channel keys (404I, 404E, ... H1E, L1I, 205E ...)
 * bal: optional { B4: loss%, B2: loss% }
 */
export function flowSVG(mw, bal = {}, opt = {}) {
  const C = { imp: 'var(--a1)', exp: 'var(--a3)', ict: 'var(--a2)', rev: 'var(--amber)' };
  const net = (b, out) => (mw[b + (out ? 'E' : 'I')] || 0) - (mw[b + (out ? 'I' : 'E')] || 0);
  const L4 = ['404', '407', '410', '413'].map(b => [b, bayFull(b)]);
  const F2 = ['205', '206', '209', '210', '211', '212'].map(b => [b, bayFull(b)]);
  const ml = (x, y, n, a) => { const l = split2(n); return `<text x="${x}" y="${y - (l.length - 1) * 14}"${a ? ` text-anchor="${a}"` : ''}>${l.map((t, i) => `<tspan x="${x}" dy="${i ? 14 : 0}">${esc(t)}</tspan>`).join('')}</text>`; };
  const max = Math.max(1, ...L4.map(([b]) => Math.abs(net(b))), ...[1, 2].map(n => mw['H' + n + 'E'] || 0));
  const B4x = 310, ICx = 520, B2x = 720, Lx = 170, Fx = 860;
  const ly = [70, 140, 230, 300], iy = [150, 240], fy = [55, 110, 165, 220, 275, 330];
  let s = '';
  const A = (id, label, inner) => opt.href ? `<a class="fl-a" href="${opt.href(id)}" aria-label="${esc(label)}: open report card"><title>${esc(label)}: open report card</title>${inner}</a>` : inner;
  // 400 kV lines: import flows into the bus (teal), export flows out (cyan, current runs backwards)
  L4.forEach(([b, n], i) => {
    const v = net(b), into = v >= 0, by = 80 + i * 60;
    s += A(b, n, link(curve(Lx, ly[i], B4x, by), v, max, into ? C.imp : C.exp, !into, n + (into ? ' import' : ' export')) +
      `<rect class="hit" x="${Lx - 150}" y="${ly[i] - 34}" width="160" height="56" rx="10"/><circle cx="${Lx}" cy="${ly[i]}" r="5" fill="${into ? C.imp : C.exp}" class="halo"/>${ml(Lx - 14, ly[i] - 3, n, 'end')}
      <text class="v" x="${Lx - 14}" y="${ly[i] + 14}" text-anchor="end">${Math.abs(v).toFixed(0)} MW ${into ? 'in' : 'out'}</text>`);
  });
  // ICTs: 400 kV bus -> ICT -> 220 kV bus
  [1, 2].forEach((n, i) => {
    const hv = (mw['H' + n + 'E'] || 0) - (mw['H' + n + 'I'] || 0), lv = (mw['L' + n + 'I'] || 0) - (mw['L' + n + 'E'] || 0);
    const pct = opt.ictPct ? opt.ictPct[i] : null;
    s += A('ict' + n, 'ICT-' + n, link(curve(B4x + 12, iy[i], ICx - 56, iy[i]), hv, max, C.ict, hv < 0, `ICT-${n} HV`) +
      link(curve(ICx + 56, iy[i], B2x, 120 + i * 90), lv, max, C.ict, lv < 0, `ICT-${n} LV`) + `<rect x="${ICx - 56}" y="${iy[i] - 24}" width="112" height="48" rx="14" fill="var(--glass-2)" stroke="var(--a2)" stroke-opacity=".6"/>
      <text x="${ICx}" y="${iy[i] - 4}" text-anchor="middle" style="font-weight:600;fill:var(--ink)">ICT-${n}</text><title>501 MVA 400/220 kV ICT-${n}</title>
      <text class="v" x="${ICx}" y="${iy[i] + 13}" text-anchor="middle">${hv.toFixed(0)} MW${pct != null ? ' · ' + pct.toFixed(0) + '%' : ''}</text>`);
  });
  // 220 kV feeders: export out of the bus; a feeder importing runs backwards in amber
  F2.forEach(([b, n], i) => {
    const v = (mw[b + 'E'] || 0) - (mw[b + 'I'] || 0), out = v >= 0;
    s += A(b, n, link(curve(B2x + 12, 80 + i * 44, Fx, fy[i]), v, max, out ? C.exp : C.rev, !out, n) +
      `<rect class="hit" x="${Fx - 10}" y="${fy[i] - 32}" width="146" height="52" rx="10"/><circle cx="${Fx}" cy="${fy[i]}" r="4.5" fill="${out ? C.exp : C.rev}" class="halo"/>${ml(Fx + 14, fy[i] - 2, n)}
      <text class="v" x="${Fx + 14}" y="${fy[i] + 14}">${Math.abs(v).toFixed(0)} MW${out ? '' : ' in'}</text>`);
  });
  // bus bars
  const bus = (x, y1, y2, lab, loss) => `<rect class="hit" x="${x - 40}" y="${y1 - 32}" width="92" height="${y2 - y1 + 64}" rx="12"/><rect class="bus" x="${x}" y="${y1}" width="12" height="${y2 - y1}" rx="6" fill="url(#busg)"/><rect x="${x - 6}" y="${y1}" width="24" height="${y2 - y1}" rx="12" fill="url(#busg)" opacity=".18" class="halo"/>
    <text class="t" x="${x + 6}" y="${y1 - 14}" text-anchor="middle">${lab}</text>${loss != null ? `<text class="v" x="${x + 6}" y="${y2 + 22}" text-anchor="middle">loss ${loss.toFixed(2)}%</text>` : ''}`;
  s += A('b4', '400 kV bus', bus(B4x, 50, 290, '400 kV bus', bal.B4)) + A('b2', '220 kV bus', bus(B2x, 60, 330, '220 kV bus', bal.B2));
  return `<svg viewBox="0 0 1000 380" role="img" aria-label="Energy flow through the substation"><defs><linearGradient id="busg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--a1)"/><stop offset="1" stop-color="var(--a2)"/></linearGradient></defs>${s}</svg>`;
}
