// Value labels on charts that never overlap. One series is labelled (MW where there is one): with several
// series the numbers of the others crowd the plot, and the tooltip and legend still give them.
// Labels are placed greedily: the highest, the lowest, the last and the first values first, then the turning
// points, then the rest; a label that would touch one already placed (or leave the plot) is skipped.

const okN = v => v != null && Number.isFinite(v);

/** The one series to label: flagged main, else named MW (not MVAr), else the first. */
export function mainSeries(list, nameOf = s => s.name || '') {
  if (list.length < 2) return list;
  return [list.find(s => s.main) || list.find(s => /\bMW\b/.test(nameOf(s)) && !/MVAr/i.test(nameOf(s))) || list[0]];
}

/**
 * vals: numbers (null for gaps); X(i), Y(v) give the point; fmt(v) the text.
 * o: { top, bottom, left, right, cw (px per character), h (text height), gapUp, gapDn, cls, style,
 *      onlyUp (bars: a label inside a bar is hard to read), avoid: [{ x0, x1, y0, y1 }] already drawn text }
 * Returns SVG <text> elements.
 */
export function placeLabels(vals, X, Y, fmt, o) {
  const n = vals.length, idx = [];
  for (let i = 0; i < n; i++) if (okN(vals[i])) idx.push(i);
  if (!idx.length) return '';
  const v = i => vals[i];
  let hi = idx[0], lo = idx[0]; idx.forEach(i => { if (v(i) > v(hi)) hi = i; if (v(i) < v(lo)) lo = i; });
  const turn = i => { const a = idx[idx.indexOf(i) - 1], b = idx[idx.indexOf(i) + 1]; return a != null && b != null && (v(i) - v(a)) * (v(b) - v(i)) < 0; };
  const pri = i => i === hi || i === lo ? 5 : i === idx.at(-1) ? 4 : i === idx[0] ? 3 : turn(i) ? 2 : 1;
  const order = idx.slice().sort((a, b) => pri(b) - pri(a) || a - b);
  const placed = [], boxes = [...(o.avoid || [])], pad = 3, h = o.h || 12, up = o.gapUp ?? 7, dn = o.gapDn ?? h + 3;
  const hit = b => b.x0 < (o.left ?? -1e9) || b.x1 > (o.right ?? 1e9) || b.y0 < o.top || b.y1 > o.bottom ||
    boxes.some(c => b.x0 < c.x1 + pad && b.x1 > c.x0 - pad && b.y0 < c.y1 + pad && b.y1 > c.y0 - pad);
  for (const i of order) {
    const t = String(fmt(v(i))), w = t.length * (o.cw || 7), x = X(i), y = Y(v(i));
    // above first; below where the curve falls to the next point (more room there)
    const nx = idx[idx.indexOf(i) + 1], belowFirst = nx != null && v(nx) > v(i) && i !== hi;
    for (const ty of o.onlyUp ? (y - up - h < o.top ? [y + dn] : [y - up]) : belowFirst ? [y + dn, y - up] : [y - up, y + dn]) {
      const b = { x0: x - w / 2, x1: x + w / 2, y0: ty - h * 0.85, y1: ty + h * 0.2 };
      if (hit(b)) continue;
      boxes.push(b); placed.push({ i, x, ty, t }); break;
    }
  }
  return placed.sort((a, b) => a.i - b.i).map(p => `<text${o.cls ? ` class="${o.cls}"` : ''} x="${p.x.toFixed(1)}" y="${p.ty.toFixed(1)}" text-anchor="middle"${o.style ? ` style="${o.style}"` : ''}>${String(p.t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</text>`).join('');
}
