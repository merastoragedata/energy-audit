// A PDF file written in the browser, without the print dialog: no browser header or footer
// (no link, no date), one page per sheet, every page exactly as laid out on screen.
// It reads the rendered page: each box's fill and borders, each word where the browser placed it,
// and every SVG shape. Text is set in the same fonts (Arimo for Arial, Oswald for headings), embedded.
const FONTS = {
  'Arimo-400': 'Arimo_400Regular.ttf', 'Arimo-600': 'Arimo_600SemiBold.ttf', 'Arimo-700': 'Arimo_700Bold.ttf',
  'Oswald-500': 'Oswald_500Medium.ttf', 'Oswald-600': 'Oswald_600SemiBold.ttf', 'Oswald-700': 'Oswald_700Bold.ttf',
};
const METRIC = { Arimo: [0.905, 0.212], Oswald: [1.193, 0.289] };   // ascent, descent (em)
let lib = null;
async function loadLib() {
  if (lib) return lib;
  const PL = await import('../vendor/pdf-lib.esm.min.js');
  if (!window.fontkit) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = new URL('../vendor/fontkit.umd.min.js', import.meta.url); s.onload = ok; s.onerror = no; document.head.append(s); });
  const bytes = {};
  await Promise.all(Object.entries(FONTS).map(async ([k, f]) => { bytes[k] = await (await fetch(new URL(`../fonts/${f}`, import.meta.url))).arrayBuffer(); }));
  return (lib = { PL, bytes });
}

function color(str, PL) {
  if (!str || str === 'none' || str === 'transparent') return null;
  const m = str.match(/rgba?\(([^)]+)\)/); if (!m) { if (str[0] === '#') { const h = str.length === 4 ? str.slice(1).split('').map(x => x + x).join('') : str.slice(1, 7); return { c: PL.rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255), a: 1 }; } return null; }
  const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number), a = p.length > 3 ? p[3] : 1;
  if (a <= 0.01) return null;
  return { c: PL.rgb(p[0] / 255, p[1] / 255, p[2] / 255), a };
}
const famOf = cs => /oswald/i.test(cs.fontFamily) ? 'Oswald' : 'Arimo';
function fontKey(cs) {
  const fam = famOf(cs), w = +cs.fontWeight || (cs.fontWeight === 'bold' ? 700 : 400);
  if (fam === 'Oswald') return w >= 650 ? 'Oswald-700' : w >= 550 ? 'Oswald-600' : 'Oswald-500';
  return w >= 650 ? 'Arimo-700' : w >= 550 ? 'Arimo-600' : 'Arimo-400';
}
const xform = (t, cs) => cs.textTransform === 'uppercase' ? t.toUpperCase() : cs.textTransform === 'lowercase' ? t.toLowerCase() : t;

/**
 * pages: DOM elements, already laid out (they may sit off screen). Each becomes one page,
 * scaled to fit inside the paper less the margin, centred. size: [w, h] in points.
 */
export async function domToPDF(pages, { size = [841.89, 595.28], margin = 18, title = 'Report', fit = 'contain' } = {}) {
  const { PL, bytes } = await loadLib();
  const doc = await PL.PDFDocument.create();
  doc.registerFontkit(window.fontkit);
  doc.setTitle(title); doc.setCreator('Energy audit portal'); doc.setProducer('Energy audit portal');
  const fonts = {};
  const font = async k => fonts[k] || (fonts[k] = await doc.embedFont(bytes[k], { subset: false, features: { liga: false, clig: false, dlig: false } }));
  for (const el of pages) {
    const R = el.getBoundingClientRect(), pw = size[0], ph = size[1];
    const z = fit === 'width' ? (pw - 2 * margin) / R.width : Math.min((pw - 2 * margin) / R.width, (ph - 2 * margin) / R.height);
    const ox = (pw - R.width * z) / 2, oy = fit === 'width' ? margin : (ph - R.height * z) / 2;
    const page = doc.addPage([pw, ph]);
    const X = x => ox + (x - R.left) * z, Y = y => ph - (oy + (y - R.top) * z);   // screen px → PDF points
    const jobs = [];
    walk(el, R, X, Y, z, page, PL, jobs);
    for (const j of jobs) await j(font);
  }
  return new Blob([await doc.save()], { type: 'application/pdf' });
}

function walk(root, R, X, Y, z, page, PL, jobs) {
  const vs = root.offsetWidth ? R.width / root.offsetWidth : 1;   // a scaled preview: CSS sizes × this = screen px
  const rect = (x, y, w, h, fill, opt = {}) => { if (w <= 0 || h <= 0) return; page.drawRectangle({ x: X(x), y: Y(y + h), width: w * z, height: h * z, color: fill.c, opacity: fill.a, ...opt }); };
  const line = (x1, y1, x2, y2, c, w, dash) => page.drawLine({ start: { x: X(x1), y: Y(y1) }, end: { x: X(x2), y: Y(y2) }, thickness: Math.max(0.25, w * z), color: c.c, opacity: c.a, dashArray: dash, lineCap: dash ? PL.LineCapStyle.Round : undefined });
  const visit = node => {
    if (node.nodeType === 3) { text(node); return; }
    if (node.nodeType !== 1) return;
    const cs = getComputedStyle(node);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    if (node.tagName.toLowerCase() === 'svg') { svg(node); return; }
    if (['style', 'script'].includes(node.tagName.toLowerCase())) return;
    const b = node.getBoundingClientRect();
    if (b.width > 0 && b.height > 0) {
      const bg = color(cs.backgroundColor, PL);
      if (bg) {
        const rad = (parseFloat(cs.borderTopLeftRadius) || 0) * vs;
        if (rad > 0.5) page.drawSvgPath(rrect(b.width * z, b.height * z, rad * z), { x: X(b.left), y: Y(b.top), color: bg.c, opacity: bg.a, borderWidth: 0 });
        else rect(b.left, b.top, b.width, b.height, bg);
      }
      // borders: each side as a line in the middle of its width
      for (const [side, x1, y1, x2, y2] of [['Top', b.left, b.top, b.right, b.top], ['Bottom', b.left, b.bottom, b.right, b.bottom], ['Left', b.left, b.top, b.left, b.bottom], ['Right', b.right, b.top, b.right, b.bottom]]) {
        const w = parseFloat(cs[`border${side}Width`]) * vs, st = cs[`border${side}Style`], c = color(cs[`border${side}Color`], PL);
        if (!w || !c || st === 'none' || st === 'hidden') continue;
        const h = w / 2, dash = st === 'dotted' ? [0.01, Math.max(1.2, w * 2) * z] : st === 'dashed' ? [3 * w * z, 2 * w * z] : undefined;
        const lw = st === 'dotted' ? Math.max(w, 1) : w;
        if (side === 'Top') line(x1, y1 + h, x2, y2 + h, c, lw, dash); else if (side === 'Bottom') line(x1, y1 - h, x2, y2 - h, c, lw, dash);
        else if (side === 'Left') line(x1 + h, y1, x2 + h, y2, c, lw, dash); else line(x1 - h, y1, x2 - h, y2, c, lw, dash);
      }
    }
    for (const ch of node.childNodes) visit(ch);
  };
  // each word where the browser put it, so wrapping and alignment match the screen exactly
  const text = tn => {
    const s = tn.nodeValue; if (!s || !s.trim()) return;
    const el = tn.parentElement, cs = getComputedStyle(el); if (cs.visibility === 'hidden') return;
    const col = color(cs.color, PL); if (!col) return;
    const fs = parseFloat(cs.fontSize) * vs, fam = famOf(cs), [asc, desc] = METRIC[fam], key = fontKey(cs);
    const rg = document.createRange(), re = /\S+/g; let m;
    while ((m = re.exec(s))) {
      rg.setStart(tn, m.index); rg.setEnd(tn, m.index + m[0].length);
      const raw = [...rg.getClientRects()].filter(r => r.width > 0); if (!raw.length) continue;
      // pieces of one word on the same line (a ligature, a kerning pair) are one box; only a real line break splits it
      const rs = []; for (const r of raw) { const l = rs.find(q => Math.abs((q.top + q.height / 2) - (r.top + r.height / 2)) < Math.max(q.height, r.height) * .45); if (l) { const L = Math.min(l.left, r.left), Rr = Math.max(l.right, r.right); l.left = L; l.right = Rr; l.width = Rr - L; } else rs.push({ left: r.left, right: r.right, top: r.top, width: r.width, height: r.height }); }
      // a word broken over two lines has two boxes: place each part by its share of the letters
      const word = xform(m[0], cs);
      if (rs.length === 1) put(word, rs[0]); else { let i = 0; const tot = [...rs].reduce((a, r) => a + r.width, 0); for (const r of rs) { const n = Math.round(word.length * r.width / tot); put(word.slice(i, i + n), r); i += n; } }
    }
    function put(w, r) {
      if (!w) return;
      const base = r.top + (r.height - (asc + desc) * fs) / 2 + asc * fs;
      const ls = (parseFloat(cs.letterSpacing) || 0) * vs;
      jobs.push(async font => {
        const f = await font(key); let size = fs * z, cs2 = ls * z; const n = [...w].length;
        const tw = f.widthOfTextAtSize(w, size) + cs2 * (n - 1);
        if (tw > r.width * z * 1.06) { const k = r.width * z / tw; size *= k; cs2 *= k; }
        // CSS letter-spacing becomes PDF character spacing (Tc), set only around this word
        if (cs2) page.pushOperators(PL.pushGraphicsState(), PL.setCharacterSpacing(cs2));
        page.drawText(w, { x: X(r.left), y: Y(base), size, font: f, color: col.c, opacity: col.a });
        if (cs2) page.pushOperators(PL.popGraphicsState());
      });
    }
  };
  // SVG: rect, line, circle, path, polyline, polygon, text — mapped through the element's screen matrix
  const svg = root => {
    const sx = (m, x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
    const each = el => {
      for (const n of el.children) {
        const tag = n.tagName.toLowerCase();
        if (tag === 'g' || tag === 'a') { each(n); continue; }
        if (!['rect', 'line', 'circle', 'path', 'polyline', 'polygon', 'text', 'ellipse'].includes(tag)) continue;
        const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const m = n.getScreenCTM(); if (!m) continue;
        const k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) * z;   // user units → points
        const op = +cs.opacity || 1, fill = color(cs.fill, PL), stroke = color(cs.stroke, PL), sw = parseFloat(cs.strokeWidth) || 1;
        const fo = +cs.fillOpacity, so = +cs.strokeOpacity;
        const F = fill && { color: fill.c, opacity: fill.a * op * (isNaN(fo) ? 1 : fo) }, Sx = stroke && { borderColor: stroke.c, borderOpacity: stroke.a * op * (isNaN(so) ? 1 : so), borderWidth: sw * k };
        const da = cs.strokeDasharray && cs.strokeDasharray !== 'none' ? cs.strokeDasharray.split(/[\s,]+/).map(parseFloat).filter(v => !isNaN(v)).map(v => v * k) : undefined;
        const o = sx(m, 0, 0);
        const at = { x: X(o[0]), y: Y(o[1]), scale: k };
        if (tag === 'text') {
          const t = xform(n.textContent || '', cs); if (!t.trim() || !fill) continue;
          const bb = n.getBoundingClientRect(), fs = parseFloat(cs.fontSize) * Math.sqrt(Math.abs(m.a * m.d)), key = fontKey(cs), fam = famOf(cs), [asc, desc] = METRIC[fam];
          const base = bb.top + (bb.height - (asc + desc) * fs) / 2 + asc * fs;
          jobs.push(async font => { const f = await font(key); page.drawText(t, { x: X(bb.left), y: Y(base), size: fs * z, font: f, color: fill.c, opacity: F.opacity }); });
          continue;
        }
        let d = '';
        const num = a => parseFloat(n.getAttribute(a)) || 0;
        if (tag === 'rect') { const w = num('width'), h = num('height'), x = num('x'), y = num('y'), rx = Math.min(num('rx') || num('ry'), w / 2, h / 2); if (w <= 0 || h <= 0) continue; d = rx > 0 ? `M${x + rx} ${y}H${x + w - rx}Q${x + w} ${y} ${x + w} ${y + rx}V${y + h - rx}Q${x + w} ${y + h} ${x + w - rx} ${y + h}H${x + rx}Q${x} ${y + h} ${x} ${y + h - rx}V${y + rx}Q${x} ${y} ${x + rx} ${y}Z` : `M${x} ${y}H${x + w}V${y + h}H${x}Z`; }
        else if (tag === 'line') d = `M${num('x1')} ${num('y1')}L${num('x2')} ${num('y2')}`;
        else if (tag === 'circle' || tag === 'ellipse') { const cx = num('cx'), cy = num('cy'), rx = tag === 'circle' ? num('r') : num('rx'), ry = tag === 'circle' ? num('r') : num('ry'); d = `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`; }
        else if (tag === 'path') d = n.getAttribute('d') || '';
        else { const pts = (n.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number); for (let i = 0; i + 1 < pts.length; i += 2) d += `${i ? 'L' : 'M'}${pts[i]} ${pts[i + 1]}`; if (tag === 'polygon') d += 'Z'; }
        if (!d) continue;
        const closed = tag !== 'line' && tag !== 'polyline' && !(tag === 'path' && !/z\s*$/i.test(d) && !F);
        page.drawSvgPath(d, { ...at, ...(F && closed ? F : {}), ...(Sx ? Sx : { borderWidth: 0 }), borderDashArray: da, borderLineCap: PL.LineCapStyle.Round });
      }
    };
    each(root);
  };
  visit(root);
}
const rrect = (w, h, r) => { r = Math.min(r, w / 2, h / 2); return `M${r} 0H${w - r}Q${w} 0 ${w} ${r}V${h - r}Q${w} ${h} ${w - r} ${h}H${r}Q0 ${h} 0 ${h - r}V${r}Q0 0 ${r} 0Z`; };

export function saveFile(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
