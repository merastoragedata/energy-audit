// Visual components: live energy-flow diagram, interactive area chart, loss ring.
import { esc } from './ui.js';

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
  const L4 = [['404', 'Girawali 1'], ['407', 'Girawali 2'], ['410', 'Lonikand 1'], ['413', 'Lonikand 2']];
  const F2 = [['205', 'Ahilyanagar'], ['206', 'Bhose'], ['209', 'Shirsuphal'], ['210', 'Bhigwan'], ['211', 'Jeur 1'], ['212', 'Jeur 2']];
  const max = Math.max(1, ...L4.map(([b]) => Math.abs(net(b))), ...[1, 2].map(n => mw['H' + n + 'E'] || 0));
  const B4x = 310, ICx = 520, B2x = 720, Lx = 170, Fx = 860;
  const ly = [70, 140, 230, 300], iy = [150, 240], fy = [55, 110, 165, 220, 275, 330];
  let s = '';
  // 400 kV lines: import flows into the bus (teal), export flows out (cyan, current runs backwards)
  L4.forEach(([b, n], i) => {
    const v = net(b), into = v >= 0, by = 80 + i * 60;
    s += link(curve(Lx, ly[i], B4x, by), v, max, into ? C.imp : C.exp, !into, n + (into ? ' import' : ' export'));
    s += `<circle cx="${Lx}" cy="${ly[i]}" r="5" fill="${into ? C.imp : C.exp}" class="halo"/><text x="${Lx - 14}" y="${ly[i] - 3}" text-anchor="end">${esc(n)}</text>
      <text class="v" x="${Lx - 14}" y="${ly[i] + 14}" text-anchor="end">${Math.abs(v).toFixed(0)} MW ${into ? 'in' : 'out'}</text>`;
  });
  // ICTs: 400 kV bus -> ICT -> 220 kV bus
  [1, 2].forEach((n, i) => {
    const hv = (mw['H' + n + 'E'] || 0) - (mw['H' + n + 'I'] || 0), lv = (mw['L' + n + 'I'] || 0) - (mw['L' + n + 'E'] || 0);
    s += link(curve(B4x + 12, iy[i], ICx - 56, iy[i]), hv, max, C.ict, hv < 0, `ICT-${n} HV`);
    s += link(curve(ICx + 56, iy[i], B2x, 120 + i * 90), lv, max, C.ict, lv < 0, `ICT-${n} LV`);
    const pct = opt.ictPct ? opt.ictPct[i] : null;
    s += `<rect x="${ICx - 56}" y="${iy[i] - 24}" width="112" height="48" rx="14" fill="var(--glass-2)" stroke="var(--a2)" stroke-opacity=".6"/>
      <text x="${ICx}" y="${iy[i] - 4}" text-anchor="middle" style="font-weight:600;fill:var(--ink)">ICT-${n}</text>
      <text class="v" x="${ICx}" y="${iy[i] + 13}" text-anchor="middle">${hv.toFixed(0)} MW${pct != null ? ' · ' + pct.toFixed(0) + '%' : ''}</text>`;
  });
  // 220 kV feeders: export out of the bus; a feeder importing runs backwards in amber
  F2.forEach(([b, n], i) => {
    const v = (mw[b + 'E'] || 0) - (mw[b + 'I'] || 0), out = v >= 0;
    s += link(curve(B2x + 12, 80 + i * 44, Fx, fy[i]), v, max, out ? C.exp : C.rev, !out, n);
    s += `<circle cx="${Fx}" cy="${fy[i]}" r="4.5" fill="${out ? C.exp : C.rev}" class="halo"/><text x="${Fx + 14}" y="${fy[i] - 2}">${esc(n)}</text>
      <text class="v" x="${Fx + 14}" y="${fy[i] + 14}">${Math.abs(v).toFixed(0)} MW${out ? '' : ' in'}</text>`;
  });
  // bus bars
  const bus = (x, y1, y2, lab, loss) => `<rect class="bus" x="${x}" y="${y1}" width="12" height="${y2 - y1}" rx="6" fill="url(#busg)"/><rect x="${x - 6}" y="${y1}" width="24" height="${y2 - y1}" rx="12" fill="url(#busg)" opacity=".18" class="halo"/>
    <text class="t" x="${x + 6}" y="${y1 - 14}" text-anchor="middle">${lab}</text>${loss != null ? `<text class="v" x="${x + 6}" y="${y2 + 22}" text-anchor="middle">loss ${loss.toFixed(2)}%</text>` : ''}`;
  s += bus(B4x, 50, 290, '400 kV bus', bal.B4) + bus(B2x, 60, 330, '220 kV bus', bal.B2);
  return `<svg viewBox="0 0 1000 380" role="img" aria-label="Energy flow through the substation"><defs><linearGradient id="busg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--a1)"/><stop offset="1" stop-color="var(--a2)"/></linearGradient></defs>${s}</svg>`;
}

/** Area chart with hover crosshair. series: [{ values, color, label, fmt }], labels: x labels */
export function areaChart(el, { values, labels, color = 'var(--a1)', fmt = v => v.toFixed(2), band, h = 210, unit = '' }) {
  const W = 760, H = h, P = { l: 44, r: 12, t: 14, b: 26 };
  const v = values.map(x => (x == null || !Number.isFinite(x) ? null : x)), ok = v.filter(x => x != null);
  if (ok.length < 2) { el.innerHTML = '<div class="empty">Not enough days yet.</div>'; return; }
  let lo = Math.min(...ok), hi = Math.max(...ok); if (band) { lo = Math.min(lo, band[0]); hi = Math.max(hi, band[1]); }
  const pad = (hi - lo) * .12 || 1; lo -= pad; hi += pad;
  const X = i => P.l + i * (W - P.l - P.r) / (v.length - 1), Y = y => P.t + (1 - (y - lo) / (hi - lo)) * (H - P.t - P.b);
  const pts = v.map((y, i) => y == null ? null : [X(i), Y(y)]);
  // smooth path (Catmull-Rom to Bezier) over present points
  const seg = pts.filter(Boolean); let d = `M${seg[0][0]} ${seg[0][1]}`;
  for (let i = 0; i < seg.length - 1; i++) { const p0 = seg[i - 1] || seg[i], p1 = seg[i], p2 = seg[i + 1], p3 = seg[i + 2] || p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6} ${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6} ${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]} ${p2[1]}`; }
  const area = `${d} L${seg.at(-1)[0]} ${H - P.b} L${seg[0][0]} ${H - P.b} Z`;
  const ticks = 4, grid = [...Array(ticks + 1)].map((_, i) => lo + (hi - lo) * i / ticks);
  const id = 'ag' + Math.random().toString(36).slice(2, 7);
  el.classList.add('chart');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Trend chart"><defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".38"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    ${band ? `<rect x="${P.l}" y="${Y(band[1])}" width="${W - P.l - P.r}" height="${Y(band[0]) - Y(band[1])}" fill="var(--good)" opacity=".07" rx="6"/>` : ''}
    ${grid.map(g => `<line class="gl" x1="${P.l}" x2="${W - P.r}" y1="${Y(g)}" y2="${Y(g)}"/><text class="ax" x="${P.l - 8}" y="${Y(g) + 4}" text-anchor="end">${fmt(g)}</text>`).join('')}
    ${labels.map((l, i) => i % Math.ceil(labels.length / 6) === 0 || i === labels.length - 1 ? `<text class="ax" x="${X(i)}" y="${H - 6}" text-anchor="middle">${esc(l)}</text>` : '').join('')}
    <path class="ar" d="${area}" fill="url(#${id})"/><path class="ln" d="${d}" stroke="${color}" style="--len:3000"/>
    <line class="x" y1="${P.t}" y2="${H - P.b}" x1="0" x2="0"/><circle class="pt" r="5" fill="${color}" stroke="var(--bg)" stroke-width="2" cx="-20" cy="-20"/></svg><div class="tip"></div>`;
  const svg = el.querySelector('svg'), x = el.querySelector('.x'), pt = el.querySelector('.pt'), tip = el.querySelector('.tip');
  el.onpointermove = e => {
    const r = svg.getBoundingClientRect(), sx = (e.clientX - r.left) * W / r.width;
    let i = Math.round((sx - P.l) / ((W - P.l - P.r) / (v.length - 1))); i = clamp(i, 0, v.length - 1);
    if (v[i] == null) return;
    x.setAttribute('x1', X(i)); x.setAttribute('x2', X(i)); pt.setAttribute('cx', X(i)); pt.setAttribute('cy', Y(v[i]));
    tip.innerHTML = `<b class="num">${fmt(v[i])}${unit}</b><br><span class="muted">${esc(labels[i])}</span>`;
    tip.style.left = (X(i) * r.width / W) + 'px'; tip.style.top = (Y(v[i]) * r.height / H) + 'px';
  };
}

/** Large loss ring for the hero. */
export function ringSVG(loss, label) {
  const r = 86, c = 2 * Math.PI * r, f = loss == null ? 0 : clamp(Math.abs(loss) / 2, 0.02, 1);
  const col = loss == null ? 'var(--bad)' : Math.abs(loss) < 1 ? 'url(#rg)' : Math.abs(loss) < 2 ? 'var(--warn)' : 'var(--bad)';
  return `<svg viewBox="0 0 220 220" aria-hidden="true"><defs><linearGradient id="rg" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="var(--a1)"/><stop offset=".6" stop-color="var(--a3)"/><stop offset="1" stop-color="var(--a2)"/></linearGradient>
    <linearGradient id="rg2"><stop offset="0" stop-color="var(--a1)"/><stop offset="1" stop-color="var(--a2)"/></linearGradient></defs>
    <circle class="orbit" cx="110" cy="110" r="104"/><circle class="trk" cx="110" cy="110" r="${r}" stroke-width="14"/>
    <circle class="arc" cx="110" cy="110" r="${r}" stroke="${col}" stroke-width="14" transform="rotate(-90 110 110)" stroke-dasharray="${c}" stroke-dashoffset="${c}" data-to="${c * (1 - f)}"/></svg>
    <div class="c"><b data-count="${loss ?? ''}" data-dp="2">–</b><span>${esc(label)}</span></div>`;
}
export function animateRings(root) { requestAnimationFrame(() => setTimeout(() => root.querySelectorAll('.ring .arc').forEach(a => a.style.strokeDashoffset = a.dataset.to), 60)); }
