// Monthly report: the five report tabs of the Energy Audit workbook, filled from the readings.
// Layout and formatting come from assets/report (made from the workbook, no meter data in it).
// The Excel download is the same workbook layout, with live formulas and the readings written in.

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
  const curOf = x => x.mwh != null && Math.abs(x.start + x.mwh - x.end) > 1e-6 ? x.start + x.mwh : x.end;
  const days = new Date(y, m, 0).getDate(), MU = k => (by[k]?.mwh || 0) / 1000;
  const bayMU = b => /^H\d/.test(b) ? MU(b + 'E') : /^L\d/.test(b) ? MU(b + 'I') : Math.abs(MU(b + 'I') - MU(b + 'E'));
  const slot = key => {
    const [h, t] = key.split('.');
    if (key === 'month') return serial(y, m);
    if (key === 'monthEnd') return serialD(r.end);
    if (key === 'prevEnd') return serialD(r.start);
    if (key === 'preparedBy') return 'PREPARED BY : ' + (opt.preparedBy || '');
    if (key === 'days') return days;
    if (key === 'load') return r.loadMW;
    if (h === 'meter') return (opt.meters || {})[t] || 'MAKE - ELITE 440 SECURE';
    if (h === 'mu') return bayMU(t);
    if (h === 'mw') return bayMU(t) * 1000 / (24 * days);
    if (h === 'ict') return t === 'loss' ? (r.ict.loss ?? 0) / 100 : r.ict[t];
    if (['ss', 'b4', 'b2'].includes(h)) { const b = r.bal[h.toUpperCase()]; return t === 'loss' ? (b.loss ?? 0) / 100 : b[t]; }
    const x = by[h]; if (!x || x.start == null || x.end == null) return null;   // a reading: 404I.prev / 404I.cur
    return t === 'prev' ? x.start : curOf(x);
  };
  const out = {}, notes = [];
  for (const sh of layout.sheets) {
    const spec = IN[sh.name], v = {}; if (!spec) continue;
    v[L(...spec.month)] = serial(y, m);
    if (spec.rows) for (const [row, bay] of Object.entries(spec.rows)) {
      ['I', 'E'].forEach((d, j) => {
        const x = by[bay + d]; if (!x || x.start == null || x.end == null) return;
        // a meter rollover: show the closing reading as it counts on, so Current − Last gives the energy
        const cur = curOf(x);
        if (cur !== x.end && sh.name === 'SS & BUS LOSS' && d === 'I') notes.push(`${x.name}: meter rolled over; closing reading shown as ${cur.toFixed(2)} (${x.end.toFixed(2)} + ${a.s.rollover}).`);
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
    for (const [k, c] of Object.entries(sh.cells)) if (c[3]) v[k] = slot(c[3]);
    if (spec.link) { const src = evalSheet(spec.link.from); for (const [r1, c1, r2, c2] of spec.link.map) v[L(r1, c1)] = src[L(r2, c2)] ?? 0; }
    const get = k => {
      if (k in done) return done[k];
      const cell = sh.cells[k];
      if (cell && cell[2]) { done[k] = 0; done[k] = calc(cell[2], get); return done[k]; }
      const x = k in v ? v[k] : cell ? cell[0] : null;
      return done[k] = x;
    };
    for (const k of Object.keys(sh.cells)) get(k);
    for (const k of Object.keys(v)) get(k);
    return vals[name] = done;
  };
  for (const n of TAB_ORDER) evalSheet(n);
  return { r, vals, notes, label: monthName(y, m), y, m };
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
function cfFill(sh, r, c, v) {
  for (const rule of sh.cf) {
    if (!inRef(rule.ref, r, c) || typeof v !== 'number' || !isFinite(v)) continue;
    const [lo, hi] = rule.f, inside = v >= lo && v <= hi;
    if ((rule.op === 'between' && inside) || (rule.op === 'notBetween' && !inside)) return rule.bg;
  }
  return null;
}
const inRef = (ref, r, c) => ref.split(' ').some(p => { const [a, b = a] = p.split(':'); const x = a.match(/([A-Z]+)(\d+)/), y = b.match(/([A-Z]+)(\d+)/); return r >= +x[2] && r <= +y[2] && c >= colN(x[1]) && c <= colN(y[1]); });

// ---------- on screen and print: the sheet as a table, same widths, borders, fills ----------
// pages 1 and 2 use Segoe UI in Excel; on screen and in the PDF they use Fira Sans, served with the portal
export const REPORT_FONT = `'Fira Sans Rep','Segoe UI',system-ui,sans-serif`;
const bw = (st, color) => { const x = BW[st] || BW.thin; return color ? x.replace(/#[0-9a-f]+$/i, color) : x; };
const FONT_FILES = [[400, 'fira-400'], [600, 'fira-600'], [700, 'fira-700']];
let fontCSS = null;   // @font-face rules with the font files inlined: an SVG image cannot load fonts itself
async function embeddedFonts() {
  if (fontCSS != null) return fontCSS;
  try {
    const parts = await Promise.all(FONT_FILES.map(async ([w, f]) => {
      const b = new Uint8Array(await (await fetch(new URL(`../fonts/${f}.woff2`, import.meta.url))).arrayBuffer());
      let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
      return `@font-face{font-family:'Fira Sans Rep';font-weight:${w};src:url(data:font/woff2;base64,${btoa(bin)}) format('woff2')}`;
    }));
    fontCSS = parts.join('');
  } catch { fontCSS = ''; }
  return fontCSS;
}
const BW = { thin: '1px solid #000', medium: '2px solid #000', thick: '3px solid #000', hair: '1px solid #888', dotted: '1px dotted #000', dashed: '1px dashed #000', double: '3px double #000' };
export function sheetHTML(layout, name, vals) {
  const sh = layout.sheets.find(s => s.name === name), st = layout.styles;
  const vr = sh.rows.map((x, i) => !x.hide ? i + 1 : 0).filter(Boolean), vc = sh.cols.map((x, i) => !x.hide ? i + 1 : 0).filter(Boolean);
  const cover = new Set(), span = {};
  for (const [r1, c1, r2, c2] of sh.merges) {
    let rs = 0, cs = 0; for (let r = r1; r <= r2; r++) if (vr.includes(r)) rs++; for (let c = c1; c <= c2; c++) if (vc.includes(c)) cs++;
    // a merge that starts in a hidden row or column is drawn from its first visible cell, with the first cell's value and style
    const ar = vr.find(r => r >= r1 && r <= r2), ac = vc.find(c => c >= c1 && c <= c2);
    if (ar == null || ac == null) continue;
    span[L(ar, ac)] = [rs, cs, r2, c2, L(r1, c1)];
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (r !== ar || c !== ac) cover.add(L(r, c));
  }
  const width = vc.reduce((s, c) => s + sh.cols[c - 1].w, 0);
  let h = `<table class="xl" style="width:${width}px"><colgroup>${vc.map(c => `<col style="width:${sh.cols[c - 1].w}px">`).join('')}</colgroup><tbody>`;
  for (const r of vr) {
    h += `<tr style="height:${sh.rows[r - 1].h}px">`;
    for (const c of vc) {
      const k = L(r, c); if (cover.has(k)) continue;
      const sp = span[k], src = sp ? sp[4] : k;
      const cell = sh.cells[src] || [null, 0], s = st[cell[1]] || {};
      const v = vals && src in vals ? vals[src] : cell[0];
      // a merged block takes its outer borders from its edge cells
      const edge = sp ? (rr, cc) => st[(sh.cells[L(rr, cc)] || [0, 0])[1]] || {} : null;
      const bt = s.bt, bl = s.bl, eb = sp ? edge(sp[2], c) : s, er = sp ? edge(r, sp[3]) : s;
      const bb = eb.bb || s.bb, br = er.br || s.br, bbc = eb.bb ? eb.bbc : s.bbc, brc = er.br ? er.brc : s.brc;
      const bg = cfFill(sh, r, c, v) || s.bg;
      const modern = s.f === 'Segoe UI', ind = s.in ? `padding-${s.h === 'right' ? 'right' : 'left'}:${3 + s.in * 9}px` : '';
      const css = [modern ? `font:${s.i ? 'italic ' : ''}${s.b ? '600 ' : ''}${s.sz || 10}pt ${REPORT_FONT};font-variant-numeric:tabular-nums` : `font:${s.i ? 'italic ' : ''}${s.b ? '700 ' : ''}${s.sz || 10}pt ${s.f || 'Arial'},Arial,sans-serif`, ind,
        s.c && s.c !== '#000000' ? `color:${s.c}` : '', s.u ? 'text-decoration:underline' : '', bg && bg !== '#FFFFFF' ? `background:${bg}` : '',
        bt ? `border-top:${bw(bt, s.btc)}` : '', bb ? `border-bottom:${bw(bb, bbc)}` : '', bl ? `border-left:${bw(bl, s.blc)}` : '', br ? `border-right:${bw(br, brc)}` : '',
        `text-align:${s.h === 'centerContinuous' ? 'center' : s.h || (typeof v === 'number' ? 'right' : 'left')}`,
        `vertical-align:${s.v === 'top' ? 'top' : s.v === 'center' ? 'middle' : 'bottom'}`, s.w ? 'white-space:normal' : ''].filter(Boolean).join(';');
      const txt = fmtCell(v, s.nf || 'General');
      // nothing clips: numbers and the longest word of wrapped text shrink to fit their cell (Excel's "shrink to fit")
      let fit = '';
      if (txt) { let cw = 0; for (const cc of vc) if (cc >= c && cc <= (sp ? sp[3] : c)) cw += sh.cols[cc - 1].w;
        const px = (s.sz || 10) * 4 / 3, need = (typeof v === 'number' || !s.w ? txt : txt.split(/\s+/).reduce((a, b) => b.length > a.length ? b : a, '')).length * px * (s.b ? 0.6 : 0.56) + 6;
        if (typeof v !== 'number' && !s.w) { fit = ''; } else
        if (need > cw) fit = `;font-size:${Math.max(6, (s.sz || 10) * cw / need).toFixed(1)}pt`; }
      h += `<td${sp ? `${sp[0] > 1 ? ` rowspan="${sp[0]}"` : ''}${sp[1] > 1 ? ` colspan="${sp[1]}"` : ''}` : ''} style="${css}${fit}">${txt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/ {2,}/g, m => '&nbsp;'.repeat(m.length))}</td>`;
    }
    h += '</tr>';
  }
  return { html: h + '</tbody></table>', width, height: vr.reduce((s, r) => s + sh.rows[r - 1].h, 0) };
}

// ---------- the Excel file ----------
const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
async function unzip(buf) {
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
function zip(files) {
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
export async function reportXLSX(rep, filled) {
  const { layout, tpl } = rep, files = await unzip(tpl.slice(0)), dec = new TextDecoder(), enc = new TextEncoder();
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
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
      const fEl = el.getElementsByTagNameNS(NS, 'f')[0];
      [...el.childNodes].forEach(n => { if (n !== fEl) el.removeChild(n); });
      el.removeAttribute('t');
      if (str) { el.setAttribute('t', 'inlineStr'); const is = doc.createElementNS(NS, 'is'), tt = doc.createElementNS(NS, 't'); tt.textContent = v; is.appendChild(tt); el.appendChild(is); }
      else { const vEl = doc.createElementNS(NS, 'v'); vEl.textContent = String(+v.toPrecision(15)); el.appendChild(vEl); }
    }
    f.data = enc.encode(new XMLSerializer().serializeToString(doc));
  }
  return zip(files);
}

// ---------- PDF: a separate clean document, one A4 landscape page per tab ----------
export async function printSheets(layout, names, vals, title) {
  const fonts = await embeddedFonts();
  try { await Promise.all(FONT_FILES.map(([w]) => document.fonts.load(`${w} 10pt 'Fira Sans Rep'`))); } catch {}
  const PW = 1090, PH = 736;   // printable area of A4 landscape at 96 dpi, 8 mm margins
  const tcss = `table.xl{border-collapse:collapse;table-layout:fixed;color:#000;background:#fff;font-family:Arial,Helvetica,sans-serif}table.xl td{padding:0 3px;overflow:hidden;white-space:nowrap;line-height:1.12}*{box-sizing:border-box}`;
  // measure each sheet in a hidden host, then print it as one SVG image: an image is never split across pages
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden';
  host.innerHTML = `<style>${tcss}</style>`;
  document.body.appendChild(host);
  const pages = names.map(n => {
    const s = sheetHTML(layout, n, vals[n]);
    const box = document.createElement('div'); box.style.cssText = 'display:inline-block'; box.innerHTML = s.html; host.appendChild(box);
    const w = Math.ceil(box.offsetWidth) + 2, h = Math.ceil(box.offsetHeight) + 2;
    const x = new XMLSerializer().serializeToString(box);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${fonts}${tcss}</style>${x}</div></foreignObject></svg>`;
    const z = Math.min(1, PW / w, PH / h);
    return `<section class="pg"><img alt="${n}" width="${Math.floor(w * z)}" height="${Math.floor(h * z)}" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}"></section>`;
  }).join('');
  host.remove();
  const css = `@page{size:A4 landscape;margin:8mm}html,body{margin:0;background:#fff}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .pg{width:${PW}px;height:${PH}px;text-align:center;break-after:page;page-break-after:always;overflow:hidden}.pg:last-child{break-after:auto;page-break-after:auto}.pg img{display:inline-block}`;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>${css}</style></head><body>${pages}</body></html>`;
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(f);
  const d = f.contentDocument; d.open(); d.write(html); d.close();
  const go = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { const w = window.open('', '_blank'); if (w) { w.document.write(html); w.document.close(); setTimeout(() => w.print(), 500); } } setTimeout(() => f.remove(), 60000); };
  Promise.all([...d.images].map(i => i.decode ? i.decode().catch(() => {}) : null)).then(() => setTimeout(go, 150));
}
