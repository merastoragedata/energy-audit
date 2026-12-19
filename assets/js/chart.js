// Charts drawn for engineers: real pixel size (sharp on phones), a y-axis that fits the data
// (a load that moves in a 1080–1120 MW band shows its daily swing, not a flat line on a 0-based axis),
// outliers clipped and marked instead of squashing everything else, and a linear loss meter.
import { esc } from './ui.js';
import { vals } from './vals.js';
import { lv, lvToggle, bindLv } from './lv.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ok = v => v != null && Number.isFinite(v);
const q = (s, p) => { const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
const AXIS_KEY = 'kea.axis3';
export const axisPref = () => localStorage.getItem(AXIS_KEY) || 'third';

// round tick step: 1, 2, 2.5, 5 × 10^n
function nice(lo, hi, n = 5) {
  const span = hi - lo || Math.abs(hi) || 1, raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw) || 10 * p;
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, t = [];
  for (let v = a; v <= b + step / 2; v += step) t.push(+v.toFixed(10));
  return { lo: a, hi: b, step, ticks: t };
}

/**
 * Domain for one axis.
 * fit: the middle 90 % of the values (5th–95th percentile once there are 12 or more), padded; values outside are clipped and marked.
 * zero: from zero (or the lowest negative value) to the highest value.
 */
/**
 * Thirds: the axis starts at zero and is cut in thirds of the normal value (the median size of the values):
 * ⅓, ⅔, the normal value, then a third more, and on, one third past the highest value. A steady reading
 * therefore draws as a steady line near the normal mark, and a real change shows by how many thirds it moves.
 */
function thirds(v, extra = []) {
  const abs = v.map(Math.abs).filter(x => x > 0).sort((a, b) => a - b), n = abs.length ? q(abs, 0.5) : 1, st = n / 3;
  let hi = v.length >= 12 ? q(v, 0.95) : v.at(-1), lo = v.length >= 12 ? q(v, 0.05) : v[0];
  if (v.at(-1) <= hi + n * 0.5) hi = v.at(-1);
  if (v[0] >= lo - n * 0.5) lo = v[0];
  for (const e of extra) if (ok(e) && e <= hi + st && e >= lo - st) { hi = Math.max(hi, e); lo = Math.min(lo, e); }   // a reference close to the data, not a far band edge
  const hk = Math.max(4, Math.floor(hi / st + 1e-9) + 1), lk = lo < 0 ? -(Math.floor(-lo / st + 1e-9) + 1) : 0;
  let ticks = []; for (let k = lk; k <= hk; k++) ticks.push(+(k * st).toPrecision(12));
  if (ticks.length > 10) ticks = ticks.filter((t, i) => (i + lk) % 3 === 0 || i === ticks.length - 1);
  return { lo: lk * st, hi: hk * st, step: st, ticks, normal: n };
}
function domain(vals, mode, extra = []) {
  const v = vals.filter(ok).sort((a, b) => a - b);
  if (!v.length) return nice(0, 1);
  if (mode === 'third') return thirds(v, extra);
  if (mode === 'zero') return nice(Math.min(0, v[0], ...extra), Math.max(0, v.at(-1), ...extra));
  let lo = v.length >= 12 ? q(v, 0.05) : v[0], hi = v.length >= 12 ? q(v, 0.95) : v.at(-1);
  // keep a real outlier test: only clip a value that is far from the band (more than half the band width away)
  const w = (hi - lo) || Math.abs(hi) * 0.02 || 1;
  if (v[0] >= lo - w * 0.5) lo = v[0];
  if (v.at(-1) <= hi + w * 0.5) hi = v.at(-1);
  for (const e of extra) if (ok(e) && e >= lo - w && e <= hi + w) { lo = Math.min(lo, e); hi = Math.max(hi, e); }
  const pad = (hi - lo) * 0.12 || Math.abs(hi) * 0.02 || 0.5;
  return nice(lo - pad, hi + pad);
}

function smooth(pts) {
  if (!pts.length) return '';
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2, t = 0.18;
    d += ` C${(p1[0] + (p2[0] - p0[0]) * t).toFixed(1)} ${(p1[1] + (p2[1] - p0[1]) * t).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) * t).toFixed(1)} ${(p2[1] - (p3[1] - p1[1]) * t).toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

let uid = 0;
/**
 * chart(el, cfg)
 *   labels: x labels (one per point); tipLabels: optional longer labels for the tooltip
 *   series: [{ name, values, color, type: 'line'|'area'|'bar'|'range', axis: 'l'|'r', fmt, lo, hi (for range) }]
 *   unit / runit: axis units, fmt / rfmt: tick formatters
 *   band: [lo, hi] good band on the left axis; ref: [{ v, label }] reference lines on the left axis
 *   axis: 'third' | 'fit' | 'zero' (default: the user's last choice, thirds at first); toggle: show the Thirds / Zoom switch
 *   h: height in px; pick(i): called when a point is clicked; sel: index to mark
 *   A 'bar' series is drawn as a smooth curve with a dot at each value (colorOf colours the dot);
 *   give it bars: true, or the chart bars: true, to keep real bars.
 *   role: 'avg' | 'max' on a series puts the Average / Maximum switch on the chart (lv.js).
 *   Values are written at each point when there is room; labels: false on a series turns that off.
 */
export function chart(el, cfg) {
  el.classList.add('ch');
  el._cfg = cfg;
  if (!el._ro && 'ResizeObserver' in window) {
    let last = 0;
    el._ro = new ResizeObserver(() => { const w = Math.round(el.clientWidth); if (w && Math.abs(w - last) > 2) { last = w; draw(el); } });
    el._ro.observe(el);
  }
  draw(el);
}

const curve = (c, sr) => sr.type === 'bar' && !(sr.bars || c.bars);
document.addEventListener('kea:lv', () => document.querySelectorAll('.ch').forEach(x => x._cfg && x._cfg.series.some(s => s.role) && draw(x)));

function draw(el) {
  const c0 = el._cfg, roles = c0.series.some(s => s.role), vis = lv();
  const c = roles ? { ...c0, series: c0.series.filter(s => !s.role || vis[s.role]) } : c0;
  const id = el._uid || (el._uid = 'c' + (++uid));
  const W = Math.max(280, Math.round(el.clientWidth || 640)), H = c.h || 240;
  const mob = W < 520, n = c.labels.length;
  const mode = c.axis || axisPref();
  const L = c.series.filter(s => s.axis !== 'r'), R = c.series.filter(s => s.axis === 'r');
  const allL = L.flatMap(s => s.type === 'range' ? [...s.lo, ...s.hi] : s.values);
  const dl = domain(allL, L.some(s => s.type === 'bar') && mode === 'zero' ? 'zero' : mode, [...(c.band || []), ...(c.ref || []).map(r => r.v)]);
  const dr = R.length ? domain(R.flatMap(s => s.values), mode, c.rband || []) : null;
  const fl = c.fmt || (v => +v.toFixed(2) + ''), fr = c.rfmt || fl;
  const tw = s => Math.max(...s.ticks.map(t => String(s === dl ? fl(t) : fr(t)).length)) * 7.4 + 12;
  const P = { l: Math.max(34, tw(dl)), r: dr ? Math.max(34, tw(dr)) : 14, t: c.toggle === false ? 16 : 50, b: 26 };
  const iw = W - P.l - P.r, ih = H - P.t - P.b;
  const bw = iw / Math.max(1, n), X = i => P.l + bw * (i + 0.5);
  const Yl = v => P.t + (1 - (v - dl.lo) / (dl.hi - dl.lo)) * ih, Yr = dr ? v => P.t + (1 - (v - dr.lo) / (dr.hi - dr.lo)) * ih : null;
  const cl = (y) => clamp(y, P.t, P.t + ih);
  let s = `<defs><clipPath id="${id}k"><rect x="${P.l}" y="${P.t}" width="${iw}" height="${ih}"/></clipPath>`;
  c.series.forEach((sr, k) => { s += `<linearGradient id="${id}g${k}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${sr.color}" stop-opacity="${sr.type === 'bar' && !curve(c, sr) ? .95 : .26}"/><stop offset="1" stop-color="${sr.color}" stop-opacity="${sr.type === 'bar' && !curve(c, sr) ? .55 : 0.02}"/></linearGradient>`; });
  s += '</defs>';
  // grid and axes
  for (const t of dl.ticks) if (t >= dl.lo && t <= dl.hi) s += `<line class="gl${Math.abs(t) < 1e-9 ? ' z' : ''}" x1="${P.l}" x2="${W - P.r}" y1="${Yl(t).toFixed(1)}" y2="${Yl(t).toFixed(1)}"/><text class="ax" x="${P.l - 6}" y="${(Yl(t) + 4).toFixed(1)}" text-anchor="end">${esc(fl(t))}</text>`;
  if (dr) for (const t of dr.ticks) if (t >= dr.lo && t <= dr.hi) s += `<text class="ax r" x="${W - P.r + 6}" y="${(Yr(t) + 4).toFixed(1)}">${esc(fr(t))}</text>`;
  if (c.unit) s += `<text class="un" x="${P.l - 6}" y="${P.t - 8}" text-anchor="end">${esc(c.unit)}</text>`;
  if (dr && c.runit) s += `<text class="un" x="${W - P.r + 6}" y="${P.t - 8}">${esc(c.runit)}</text>`;
  const every = Math.ceil(n / Math.max(2, Math.floor(iw / (mob ? 46 : 58))));
  c.labels.forEach((l, i) => { if (i % every === 0 || i === n - 1 && (n - 1) % every > every / 2) s += `<text class="ax" x="${X(i).toFixed(1)}" y="${H - 7}" text-anchor="middle">${esc(l)}</text>`; });
  if (mode === 'fit' && dl.lo > 0 && !L.some(x => x.type === 'bar')) s += `<g class="brk"><path d="M${P.l - 5} ${P.t + ih - 2} l5 -5 l5 5" /></g>`;
  // good band and references
  if (c.band) { const y1 = cl(Yl(c.band[1])), y2 = cl(Yl(c.band[0])); if (y2 > y1) s += `<rect class="band" x="${P.l}" y="${y1}" width="${iw}" height="${y2 - y1}"/>`; }
  for (const r of c.ref || []) if (r.v >= dl.lo && r.v <= dl.hi) s += `<line class="ref" x1="${P.l}" x2="${W - P.r}" y1="${Yl(r.v)}" y2="${Yl(r.v)}"/><text class="rl" x="${W - P.r - 4}" y="${Yl(r.v) - 5}" text-anchor="end">${esc(r.label)}</text>`;
  s += `<g clip-path="url(#${id}k)">`;
  // bars first
  const bars = c.series.filter(x => x.type === 'bar' && !curve(c, x)), nb = bars.length;
  bars.forEach((sr, j) => {
    const Y = sr.axis === 'r' ? Yr : Yl, d = sr.axis === 'r' ? dr : dl, base = Y(clamp(0, d.lo, d.hi)), w = Math.max(2, Math.min(28, bw * 0.72 / nb));
    sr.values.forEach((v, i) => { if (!ok(v)) return; const y = cl(Y(v)), x = X(i) - nb * w / 2 + j * w, top = Math.min(y, base), h = Math.max(1, Math.abs(base - y));
      const col = typeof sr.colorOf === 'function' ? sr.colorOf(v, i) : null;
      s += `<rect class="b${c.sel === i ? ' on' : ''}" x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${(w - 1).toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(3, w / 3)}" fill="${col || `url(#${id}g${c.series.indexOf(sr)})`}" style="--i:${i}"/>`; });
  });
  // ranges (min–max per point), then lines and areas
  for (const sr of c.series.filter(x => x.type === 'range')) {
    const top = [], bot = [];
    sr.hi.forEach((v, i) => { if (ok(v) && ok(sr.lo[i])) { top.push([X(i), Yl(v)]); bot.unshift([X(i), Yl(sr.lo[i])]); } });
    if (top.length > 1) s += `<path class="rg" d="M${top.map(p => p.join(' ')).join(' L')} L${bot.map(p => p.join(' ')).join(' L')} Z" fill="${sr.color}"/>`;
  }
  c.series.forEach((sr, k) => {
    if (sr.type === 'range' || sr.type === 'bar' && !curve(c, sr)) return;
    const Y = sr.axis === 'r' ? Yr : Yl, cv = curve(c, sr), d0 = sr.axis === 'r' ? dr : dl;
    const base = cv ? Y(clamp(0, d0.lo, d0.hi)) : P.t + ih;
    // split at gaps so a missing day is a gap, not a straight line across it
    const runs = []; let cur = [];
    sr.values.forEach((v, i) => { if (ok(v)) cur.push([X(i), Y(v), i, v]); else if (cur.length) { runs.push(cur); cur = []; } });
    if (cur.length) runs.push(cur);
    for (const r of runs) {
      const d = r.length > 2 && sr.smooth !== false && (!sr.dots || cv || sr.curve) ? smooth(r) : 'M' + r.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L');
      if (sr.type === 'area' || cv) s += `<path class="ar" d="${d} L${r.at(-1)[0]} ${base} L${r[0][0]} ${base} Z" fill="url(#${id}g${k})"/>`;
      s += `<path class="ln${sr.dash ? ' dash' : ''}" d="${d}" stroke="${sr.color}" pathLength="1"/>`;
      const dot = cv || sr.dots || r.length === 1 || (sr.colorOf && bw >= 7);
      if (dot) r.forEach(p => { const col = typeof sr.colorOf === 'function' ? sr.colorOf(p[3], p[2]) || sr.color : sr.color;
        s += `<circle class="dt${c.sel === p[2] ? ' on' : ''}" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${c.sel === p[2] ? 4.6 : bw < 9 ? 2.2 : 3.2}" fill="${col}"/>`; });
    }
  });
  s += '</g>';
  s += valueLabels(c, n, bw, X, Yl, Yr, dl, dr, fl, fr, P, ih, mob);
  // clipped outliers: a small arrow at the edge, the real value is in the tooltip
  c.series.forEach(sr => { if (sr.type === 'range') return; const d = sr.axis === 'r' ? dr : dl;
    sr.values.forEach((v, i) => { if (!ok(v)) return; if (v > d.hi) s += `<path class="ol" d="M${X(i) - 5} ${P.t + 9} l5 -8 l5 8 z" fill="${sr.color}"><title>${esc(c.labels[i])}: ${esc((sr.fmt || fl)(v))} (off the scale)</title></path>`;
      if (v < d.lo) s += `<path class="ol" d="M${X(i) - 5} ${P.t + ih - 9} l5 8 l5 -8 z" fill="${sr.color}"><title>${esc(c.labels[i])}: ${esc((sr.fmt || fl)(v))} (off the scale)</title></path>`; }); });
  if (c.sel != null && c.sel >= 0 && c.sel < n) s += `<line class="seli" x1="${X(c.sel)}" x2="${X(c.sel)}" y1="${P.t}" y2="${P.t + ih}"/>`;
  s += `<line class="xh" x1="0" x2="0" y1="${P.t}" y2="${P.t + ih}"/>`;
  const legend = c.series.filter(x => x.name).map(x => `<span><i style="background:${x.color}${x.type === 'range' ? ';opacity:.35;height:8px' : ''}"></i>${esc(x.name)}</span>`).join('');
  const lvt = roles ? lvToggle() : '';
  const tg = c.toggle === false ? lvt : lvt + `<div class="ch-tg" role="group" aria-label="Y axis"><button data-ax="third" aria-pressed="${mode === 'third'}" title="Axis from zero in thirds of the normal value">Thirds</button><button data-ax="fit" aria-pressed="${mode === 'fit'}" title="Zoom in on the data, so the smallest changes show">Zoom</button></div>`;
  const tgw = lvt && c.toggle !== false ? `<div class="ch-tgs">${tg}</div>` : tg;
  el.innerHTML = `<div class="ch-hd">${legend ? `<div class="ch-lg">${legend}</div>` : '<span></span>'}${tgw}</div><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.label || 'Chart')}" tabindex="0">${s}</svg><div class="ch-tip" aria-live="polite"></div>`;
  const svg = el.querySelector('svg'), xh = el.querySelector('.xh'), tip = el.querySelector('.ch-tip');
  bindLv(el);
  el.querySelectorAll('.ch-tg button[data-ax]').forEach(b => b.onclick = () => { localStorage.setItem(AXIS_KEY, b.dataset.ax); c.axis = null;
    document.querySelectorAll('.ch').forEach(x => x._cfg && !x._cfg.axis && draw(x)); });
  let at = -1;
  const show = i => {
    at = i = clamp(i, 0, n - 1);
    xh.setAttribute('x1', X(i)); xh.setAttribute('x2', X(i)); xh.style.opacity = 1;
    const rows = c.series.filter(x => x.name || c.series.length === 1).map(x => { const v = x.type === 'range' ? null : x.values[i];
      return x.type === 'range' ? (ok(x.lo[i]) ? `<div><i style="background:${x.color};opacity:.4"></i>${esc(x.name)} <b class="num">${esc((x.fmt || fl)(x.lo[i]))} – ${esc((x.fmt || fl)(x.hi[i]))}</b></div>` : '')
        : `<div><i style="background:${x.color}"></i>${x.name ? esc(x.name) + ' ' : ''}<b class="num">${ok(v) ? esc((x.fmt || (x.axis === 'r' ? fr : fl))(v)) : '–'}</b></div>`; }).join('');
    tip.innerHTML = `<div class="t">${esc((c.tipLabels || c.labels)[i])}</div>${rows}${c.tipExtra ? c.tipExtra(i) : ''}`;
    const px = X(i) * svg.clientWidth / W;
    tip.style.left = clamp(px, 70, svg.clientWidth - 70) + 'px'; tip.style.opacity = 1;
  };
  const hide = () => { xh.style.opacity = 0; tip.style.opacity = 0; };
  const idx = e => { const r = svg.getBoundingClientRect(); return Math.floor(((e.clientX - r.left) * W / r.width - P.l) / bw); };
  svg.onpointermove = e => show(idx(e));
  svg.onpointerdown = e => show(idx(e));
  svg.onpointerleave = e => { if (e.pointerType === 'mouse') hide(); };
  svg.onclick = e => { const i = idx(e); if (c.pick && i >= 0 && i < n) c.pick(i); };
  svg.onkeydown = e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); show(at < 0 ? n - 1 : at + (e.key === 'ArrowRight' ? 1 : -1)); } if (e.key === 'Enter' && c.pick && at >= 0) c.pick(at); if (e.key === 'Escape') hide(); };
  svg.onblur = hide;
}

// Values at the points, only when every one fits without touching its neighbour.
// The number is the start of the series' own format (units are on the axis). Where two series
// meet at a point, the upper value goes above and the lower below.
function valueLabels(c, n, bw, X, Yl, Yr, dl, dr, fl, fr, P, ih, mob) {
  if (!vals.on) return '';
  const ser = c.series.filter(sr => sr.type !== 'range' && sr.labels !== false && sr.values.some(ok));
  if (!ser.length) return '';
  const lab = sr => v => { const t = String((sr.fmt || (sr.axis === 'r' ? fr : fl))(v)); const m = t.match(/^[−+\-]?\d[\d.,]*/); return m ? m[0] : t; };
  const fmts = ser.map(lab);
  let wmax = 0; ser.forEach((sr, j) => sr.values.forEach(v => { if (ok(v)) wmax = Math.max(wmax, String(fmts[j](v)).length); }));
  let s = '<g class="vls">';
  if (n > 40 || bw < wmax * (mob ? 8.2 : 7.2) + 8) {
    // close points: the values stay level and alternate between two heights, so neighbours do not touch
    const tw = wmax * (mob ? 8.2 : 7.2) + 6, step = Math.max(1, Math.ceil(tw / bw));   // one label per label-width, so even values clamped to one height never touch
    for (let i = 0, q = 0; i < n; i += step, q++) {
      const pts = ser.map((sr, j) => { const v = sr.values[i], d = sr.axis === 'r' ? dr : dl, Y = sr.axis === 'r' ? Yr : Yl;
        return ok(v) && v >= d.lo && v <= d.hi ? { y: Y(v), t: fmts[j](v), col: ser.length > 1 ? sr.color : null } : null; }).filter(Boolean).sort((a, b) => a.y - b.y);
      pts.forEach((p, k) => { let up = k === 0 ? q % 2 === 0 : false, y = up ? p.y - 7 : p.y + 16;
        if (up && y - 9 < P.t) y = p.y + 16; else if (!up && y > P.t + ih - 2) y = p.y - 7; if (k > 0 && y < pts[0].y + 10) return;
        s += `<text class="vl vs" x="${X(i).toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle"${p.col ? ` style="fill:${p.col}"` : ''}>${esc(p.t)}</text>`; });
    }
    return s + '</g>';
  }
  for (let i = 0; i < n; i++) {
    const pts = ser.map((sr, j) => { const v = sr.values[i], d = sr.axis === 'r' ? dr : dl, Y = sr.axis === 'r' ? Yr : Yl;
      return ok(v) && v >= d.lo && v <= d.hi ? { y: Y(v), t: fmts[j](v), col: ser.length > 1 ? sr.color : null } : null; }).filter(Boolean).sort((a, b) => a.y - b.y);
    pts.forEach((p, k) => {
      let below = k > 0;
      if (!below && p.y - 9 < P.t + 4) below = true;
      if (below && k > 0 && p.y - pts[k - 1].y < 18 && k < pts.length - 1) return;
      if (below && p.y + 16 > P.t + ih) { if (k > 0) return; below = false; }
      const y = below ? p.y + 16 : p.y - 8;
      if (k > 0 && !below && y > pts[k - 1].y - 14) return;
      s += `<text class="vl" x="${X(i).toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle"${p.col ? ` style="fill:${p.col}"` : ''}>${esc(p.t)}</text>`;
    });
  }
  return s + '</g>';
}

/**
 * Loss meter: a linear scale, because loss is a small signed number judged against limits,
 * not a share of a whole. Zones: below 0 (meter error), 0–1 % normal, 1–2 % check, above 2 % act.
 * range: optional [p10, p90] of the last 30 days, drawn as a whisker; usual: typical value.
 */
export function lossMeter(v, { usual, range, lo = -1, hi = 3, label = 'loss' } = {}) {
  const X = x => 100 * (clamp(x, lo, hi) - lo) / (hi - lo);
  const zones = [[lo, 0, 'neg'], [0, 1, 'good'], [1, 2, 'warn'], [2, hi, 'bad']];
  const cls = !ok(v) ? 'bad' : v < 0 ? 'neg' : v < 1 ? 'good' : v < 2 ? 'warn' : 'bad';
  const ticks = []; for (let t = lo; t <= hi; t += 0.5) ticks.push(t);
  return `<div class="lm ${cls}" role="meter" aria-valuemin="${lo}" aria-valuemax="${hi}" aria-valuenow="${ok(v) ? v.toFixed(2) : ''}" aria-label="${esc(label)}">
    <div class="lm-track">${zones.map(([a, b, k]) => `<span class="z ${k}" style="left:${X(a)}%;width:${X(b) - X(a)}%"></span>`).join('')}
      ${range && ok(range[0]) ? `<span class="rng" style="left:${X(range[0])}%;width:${Math.max(.6, X(range[1]) - X(range[0]))}%" title="Middle 80 % of the last 30 days"></span>` : ''}
      ${ok(usual) ? `<span class="usual" style="left:${X(usual)}%" title="Usual ${usual.toFixed(2)} %"></span>` : ''}
      ${ok(v) ? `<span class="ndl" style="--x:${X(v)}%"><b>${v.toFixed(2)}</b></span>` : ''}</div>
    <div class="lm-sc">${ticks.map(t => `<span style="left:${X(t)}%" class="${Number.isInteger(t) ? 'maj' : ''}">${Number.isInteger(t) ? (t > 0 ? '+' : '') + t + '%' : ''}</span>`).join('')}</div></div>`;
}

/**
 * Energy balance: what came in against what went out, bay by bay, on one scale.
 * inParts / outParts: [{ name, v (MU), color }]. The gap at the right end of "in" is the loss.
 */
export function balanceBars(inParts, outParts, { unit = 'MU', dp = 3 } = {}) {
  const I = inParts.reduce((a, p) => a + Math.max(0, p.v), 0), O = outParts.reduce((a, p) => a + Math.max(0, p.v), 0), M = Math.max(I, O) || 1;
  const row = (lab, parts, tot) => `<div class="bb-r"><span class="bb-l">${lab}</span><div class="bb-t">${parts.filter(p => p.v > 0).map(p => `<i style="width:${100 * p.v / M}%;background:${p.color}" title="${esc(p.name)}: ${p.v.toFixed(dp)} ${unit}"></i>`).join('')}</div><b class="num">${tot.toFixed(dp)}</b></div>`;
  return `<div class="bb">${row('In', inParts, I)}${row('Out', outParts, O)}<div class="bb-k">${[...inParts, ...outParts].filter((p, i, a) => p.v > 0 && a.findIndex(x => x.name === p.name) === i).map(p => `<span><i style="background:${p.color}"></i>${esc(p.name)}</span>`).join('')}</div></div>`;
}

/** Small trend line for a tile: fitted to its own range, last point marked. */
export function spark(vals, { color = 'var(--a1)', h = 40, band } = {}) {
  const v = vals.map(x => ok(x) ? x : null), s = v.filter(ok);
  if (s.length < 2) return '';
  const W = 200, srt = [...s].sort((a, b) => a - b), dm = thirds(srt), lo = dm.lo, hi = dm.hi, r = hi - lo || 1;
  const Y = x => h - 4 - (clamp(x, lo, hi) - lo) / r * (h - 8), X = i => i * W / (v.length - 1);
  const pts = v.map((x, i) => x == null ? null : [X(i), Y(x)]).filter(Boolean), d = smooth(pts);
  const id = 'sp' + (++uid);
  return `<svg class="spk" viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    ${band ? `<rect x="0" width="${W}" y="${Y(Math.min(hi, band[1]))}" height="${Math.max(0, Y(Math.max(lo, band[0])) - Y(Math.min(hi, band[1])))}" fill="var(--good)" opacity=".08"/>` : ''}
    <path d="${d} L${pts.at(-1)[0]} ${h} L${pts[0][0]} ${h} Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${color}" stroke-width="1.8" vector-effect="non-scaling-stroke"/></svg>`;
}

/** A ring gauge drawn wholly in SVG, so its text always sits inside the circle at any size.
 *  o: { v (number), dp, unit, frac (0–1 of the arc), label, foot, cls (good/warn/bad), mark (0–1 tick), color }.
 *  The arc sweeps in and the number counts up when it first appears (animRings). */
export function ring(o) {
  const R = 84, C = 2 * Math.PI * R, fr = Math.max(0, Math.min(1, o.frac || 0)), has = o.v != null && Number.isFinite(o.v);
  const vs = has ? o.v.toFixed(o.dp ?? 2) : '–', unit = o.unit || '';
  const fit = (s, max, room, k) => Math.min(max, room / Math.max(1, String(s).length * k));
  const fv = fit(vs + unit, 50, 132, 0.6), fl = fit(o.label || '', 15, 128, 0.55);
  const foot = String(o.foot || ''), parts = foot.length > 24 && foot.includes(' · ') ? foot.split(' · ') : [foot];
  const ff = Math.min(...parts.map(p => fit(p, 13, 124, 0.56)));
  const y0 = 100 - (o.label ? 6 : 0) - (foot ? 8 * parts.length : 0) + fv * 0.34;
  return `<svg class="ring2 ${o.cls || ''}" viewBox="0 0 200 200" role="img" aria-label="${esc((o.label || '') + ' ' + vs + ' ' + unit)}">
    <circle cx="100" cy="100" r="${R}" class="tr"/>
    <circle cx="100" cy="100" r="${R}" class="fg" style="--c:${C.toFixed(1)};${o.color ? `stroke:${o.color};` : ''}stroke-dasharray:${C.toFixed(1)};stroke-dashoffset:${(C * (1 - fr)).toFixed(1)}" transform="rotate(-90 100 100)"/>
    ${o.mark != null ? `<line x1="100" y1="6" x2="100" y2="26" class="mk" transform="rotate(${(360 * o.mark).toFixed(1)} 100 100)"/>` : ''}
    <text x="100" y="${y0.toFixed(1)}" text-anchor="middle" class="rv" style="font-size:${fv.toFixed(1)}px"><tspan ${has ? `data-count="${o.v}" data-dp="${o.dp ?? 2}"` : ''}>${vs}</tspan><tspan class="ru" style="font-size:${(fv * 0.42).toFixed(1)}px" dx="2">${esc(unit)}</tspan></text>
    ${o.label ? `<text x="100" y="${(y0 + 8 + fl).toFixed(1)}" text-anchor="middle" class="rl" style="font-size:${fl.toFixed(1)}px">${esc(o.label)}</text>` : ''}
    ${foot ? parts.map((p, i) => `<text x="100" y="${(y0 + 14 + fl + (i + 1) * (ff + 3)).toFixed(1)}" text-anchor="middle" class="rf" style="font-size:${ff.toFixed(1)}px">${esc(p)}</text>`).join('') : ''}
  </svg>`;
}
/** Count the numbers of rings that have just appeared. */
export function animRings(root = document) {
  root.querySelectorAll('.ring2:not([data-on])').forEach(sv => { sv.dataset.on = 1;
    const t = sv.querySelector('[data-count]'); if (!t || matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'off') return;
    const to = +t.dataset.count, dp = +t.dataset.dp, t0 = performance.now();
    const step = n => { const k = Math.min(1, (n - t0) / 1100), e = 1 - Math.pow(1 - k, 3); t.textContent = (to * e).toFixed(dp); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step); });
}
