// The energy audit sheet downloaded from SAP (EAS): read, matched by bay name in any order, its reading and assessment cells filled,
// and given back as the same file. Nothing else in it is touched: in Excel files only the cells themselves are written, every other
// part is passed on as it came; text files stay the same to the last byte. This file knows nothing of the page.
import { BAYS } from './channels.js';
export const norm = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// SAP's names of the bays, as in the SAP_NAME column of the workbook
export const SAP_NAMES = { 404: '400 KV GIRWALI 1', 407: '400 KV GIRWALI 2', 410: '400 KV LONIKAND 1', 413: '400 KV LONIKAND 2', H1: '400/220KV 501 MVA ICT 1 HV', H2: '400/220KV 501 MVA ICT 2 HV', L1: '400/220 KV 501 MVA ICT 1 LV', L2: '400/220 KV 501 MVA ICT 2 LV',
  205: '220 KV AHILYANAGAR', 206: '220KV BHOSE (BELWANDI)', 209: '220KV SHIRSUPHAL', 210: '220KV BHIGWAN', 211: '220KV JEUR 1', 212: '220KV JEUR 2' };
const BY = Object.fromEntries(Object.entries(SAP_NAMES).map(([b, n]) => [norm(n), b]));
/** The bay of a SAP name: known names and the ones chosen earlier. A near name is not guessed. */
export const bayOf = (name, chosen = {}) => chosen[norm(name)] || BY[norm(name)] || '';
const NEED = ['Bay Name', 'Import-Curr', 'Export-Curr'], FILL = ['Import-Curr', 'Import-Assm', 'Export-Curr', 'Export-Assm'], REASON = 'Reason for Assessment in 40 Characters';
const OLD = 'This is not a file the portal can fill. Open it in Excel, save it as an Excel workbook (.xlsx), and choose that file.';

// ---------- the file as a zip, each part kept as it came ----------
const dec = new TextDecoder(), enc = new TextEncoder();
const CRC = (() => { const T = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[i] = c; } return b => { let c = -1; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }; })();
function openZip(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.length); let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('The file is damaged. Download it from SAP again.');
  const out = []; let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i--;) {
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), at = v.getUint32(p + 42, true), size = v.getUint32(p + 20, true);
    const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), nb = b.slice(p + 46, p + 46 + nl);
    out.push({ nb, name: dec.decode(nb), flag: v.getUint16(p + 8, true), method: v.getUint16(p + 10, true), time: v.getUint32(p + 12, true), crc: v.getUint32(p + 16, true), full: v.getUint32(p + 24, true), raw: b.subarray(from, from + size) }); p += 46 + nl + xl + cl;
  }
  return out;
}
const body = async f => { if (!f) return ''; if (f.method && f.method !== 8) throw new Error(OLD); return dec.decode(f.method ? new Uint8Array(await new Response(new Blob([f.raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : f.raw); };
function shutZip(files) {
  const parts = [], dir = []; let at = 0, dl = 0;
  for (const f of files) {
    const flag = f.flag & ~8, h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
    for (const [d, o] of [[h, 6], [c, 8]]) { d.setUint16(o, flag, true); d.setUint16(o + 2, f.method, true); d.setUint32(o + 4, f.time, true); d.setUint32(o + 8, f.crc, true); d.setUint32(o + 12, f.raw.length, true); d.setUint32(o + 16, f.full, true); d.setUint16(o + 20, f.nb.length, true); }
    c.setUint32(42, at, true); parts.push(new Uint8Array(h.buffer), f.nb, f.raw); dir.push(new Uint8Array(c.buffer), f.nb); at += 30 + f.nb.length + f.raw.length; dl += 46 + f.nb.length;
  }
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, dl, true); e.setUint32(16, at, true);
  const all = [...parts, ...dir, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((s, x) => s + x.length, 0)); let o = 0; for (const x of all) { out.set(x, o); o += x.length; } return out;
}

// ---------- a worksheet's cells, without rewriting the rest ----------
const colN = s => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1, colA = i => { let s = ''; for (i++; i; i = (i - 1 - (i - 1) % 26) / 26) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
const un = s => s.replace(/&(lt|gt|quot|apos|amp|#x?[0-9a-fA-F]+);/g, (m, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e] ?? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)));
const attr = (a, n) => (a.match(new RegExp(`(?:^|\\s)${n}="([^"]*)"`)) || [])[1], texts = s => [...s.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g)].map(m => un(m[1] || '')).join('');
const ROW = /<((?:\w+:)?)row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1row>)/g, CELL = /<((?:\w+:)?)c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1c>)/g;
function cellsOf(inner, sst) {
  const out = []; let next = 0;
  for (const m of (inner || '').matchAll(CELL)) {
    const r = attr(m[2], 'r'), c = r ? colN(r.replace(/\d+/g, '')) : next, type = attr(m[2], 't'), raw = (m[3] || '').match(/<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1]; next = c + 1;
    out.push({ c, at: m.index, len: m[0].length, pre: m[1], ref: !!r, s: attr(m[2], 's'), txt: type === 's' || type === 'inlineStr' || type === 'str', v: type === 'inlineStr' ? texts(m[3] || '') : raw == null ? '' : type === 's' ? sst[+raw] ?? '' : un(raw) });
  }
  return out;
}
const xe = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------- a text file, each field with its place ----------
function decode(b) {
  const u16 = (le) => { let s = ''; for (let i = 2; i + 1 < b.length; i += 2) s += String.fromCharCode(le ? b[i] | b[i + 1] << 8 : b[i] << 8 | b[i + 1]); return s; };
  if (b[0] === 255 && b[1] === 254) return { text: u16(true), back: s => pack(s, true) }; if (b[0] === 254 && b[1] === 255) return { text: u16(false), back: s => pack(s, false) };
  try { const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b); return { text, back: s => enc.encode(s) }; } catch { }
  let s = ''; for (const x of b) s += String.fromCharCode(x); return { text: s, back: x => Uint8Array.from(x, ch => ch.charCodeAt(0) & 255) };
}
function pack(s, le) { const o = new Uint8Array(2 + s.length * 2); o[0] = le ? 255 : 254; o[1] = le ? 254 : 255; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); o[2 + 2 * i] = le ? c & 255 : c >> 8; o[3 + 2 * i] = le ? c >> 8 : c & 255; } return o; }
function fields(text, sep) {
  const rows = [[]]; let i = text.charCodeAt(0) === 0xFEFF ? 1 : 0;
  for (;;) {
    const at = i; let q = text[i] === '"' && sep !== '\t', v = '';
    if (q) { for (i++; i < text.length; i++) { if (text[i] === '"') { if (text[i + 1] === '"') { v += '"'; i++; } else { i++; break; } } else v += text[i]; } while (i < text.length && text[i] !== sep && text[i] !== '\n' && text[i] !== '\r') i++; }
    else { while (i < text.length && text[i] !== sep && text[i] !== '\n' && text[i] !== '\r') i++; v = text.slice(at, i); }
    rows.at(-1).push({ at, len: i - at, q, v });
    if (i >= text.length) return rows; if (text[i] === sep) { i++; continue; } i += text[i] === '\r' && text[i + 1] === '\n' ? 2 : 1; rows.push([]);
  }
}

// ---------- reading ----------
const same = (a, b) => norm(a) === norm(b);
/** rows: [{ get(header), at }] under the header; head: header → column. */
function shape(list, more) {
  for (let i = 0; i < Math.min(list.length, 30); i++) {
    const h = list[i].cells, at = n => h.find(x => same(x.v, n))?.c; if (NEED.some(n => at(n) == null)) continue;
    const head = {}; for (const x of h) if (x.v) head[norm(x.v)] ??= x.c; const col = n => head[norm(n)] ?? (n === REASON ? h.find(x => norm(x.v).startsWith('REASONFORASSESSMENT'))?.c : undefined);
    const rows = list.slice(i + 1).map(r => ({ ...r, get: n => { const c = col(n); return c == null ? undefined : String(r.cells.find(x => x.c === c)?.v ?? '').trim(); } })).filter(r => r.get('Bay Name'));
    return { ...more, rows, col };
  }
  return null;
}
export async function readSap(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), lost = new Error('The columns Bay Name, Import-Curr and Export-Curr are not in this file. Choose the energy audit sheet downloaded from SAP.');
  if (b[0] === 0xD0 && b[1] === 0xCF) throw new Error(OLD);
  if (b[0] === 0x50 && b[1] === 0x4B) {
    const zip = openZip(b), sf = zip.find(f => /^xl\/sharedStrings\.xml$/i.test(f.name)), sst = [...(await body(sf)).matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map(m => texts(m[1] || ''));
    for (const f of zip.filter(f => /^xl\/worksheets\/[^/]+\.xml$/i.test(f.name))) {
      const xml = await body(f); let n = 0;
      const list = [...xml.matchAll(ROW)].map(m => { n = +(attr(m[2], 'r') || n + 1); return { r: n, at: m.index + m[0].indexOf('>') + 1, len: (m[3] || '').length, inner: m[3] || '', cells: cellsOf(m[3], sst) }; }), got = shape(list, { kind: 'xlsx', zip, part: f.name, xml, sstPart: sf?.name });
      if (got) return got;
    }
    throw lost;
  }
  const { text, back } = decode(b); if (/^\s*(<\?xml|<!doctype|<html|mime-version)/i.test(text.slice(0, 200))) throw new Error(OLD);
  for (const sep of ['\t', ';', ',', '|']) { if (!text.includes(sep)) continue; const got = shape(fields(text, sep).map(r => ({ cells: r.map((x, c) => ({ ...x, c })) })), { kind: 'text', text, back, sep }); if (got) return got; }
  throw lost;
}

// ---------- what goes where ----------
const val = s => { s = String(s ?? '').replace(/,/g, '').trim(); return s === '' || !Number.isFinite(+s) ? null : +s; };
/** 30.11.2026, 2026-11-30, or Excel's day number. */
export function dateOf(s) {
  s = String(s ?? '').trim(); let m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = s.match(/^(\d{4})-?(\d{2})-?(\d{2})/); if (m && +m[2] <= 12) return `${m[1]}-${m[2]}-${m[3]}`;
  const n = +s; return n > 20000 && n < 90000 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 864e5).toISOString().slice(0, 10) : '';
}
const show = d => d ? d.split('-').reverse().join('.') : '–';
/** month: the audit's month (start, end, rows with key, start, end, asm). names: names chosen earlier (norm → bay); reasons: bay → text. */
export function planSap(f, month, { names = {}, reasons = {} } = {}) {
  const by = Object.fromEntries(month.rows.map(r => [r.key, r])), count = {};
  const rows = f.rows.map((r, i) => { const name = r.get('Bay Name'), bay = bayOf(name, names), known = bay && by[bay + 'I'] ? bay : ''; const old = dateOf(r.get('Valid To Date')); return { i, name, bay: known, set: {}, notes: [], gone: !!old && old < month.end, date: dateOf(r.get('Date')) }; });
  for (const r of rows) if (r.bay && !r.gone) count[r.bay] = (count[r.bay] || 0) + 1;
  for (const r of rows) {
    if (!r.bay) { r.notes.push('This name is not known. Choose its bay, or it stays blank.'); continue; }
    if (r.gone) { r.notes.push('Meter no longer in service in this month: left as it is.'); continue; }
    if (count[r.bay] > 1) { r.notes.push('This bay is in the file more than once. Neither row is filled: correct the file in SAP, or fill these by hand.'); continue; }
    const row = f.rows[r.i];
    for (const [d, w] of [['I', 'Import'], ['E', 'Export']]) {
      const x = by[r.bay + d]; if (!x || x.end == null) { r.notes.push(`${w}: no reading in the portal for the month end, left as it is.`); continue; }
      r.set[w + '-Curr'] = +x.end.toFixed(3); if (Math.abs(x.asm || 0) > 1e-9) r.set[w + '-Assm'] = +x.asm.toFixed(3);
      const p = val(row.get(w + '-Prev')); if (p != null && x.start != null && Math.abs(p - x.start) >= 1) r.notes.push(`${w}: SAP's previous reading is ${p}, the portal's is ${x.start}.`);
      if (r.set[w + '-Assm'] != null && f.col(w + '-Assm') == null) r.notes.push(`${w}: this file has no ${w}-Assm column for the assessment of ${r.set[w + '-Assm']} MWh.`);
    }
    if ((r.set['Import-Assm'] ?? r.set['Export-Assm']) != null && reasons[r.bay]) r.reason = reasons[r.bay];
  }
  const ends = [...new Set(rows.map(r => r.date).filter(Boolean))], prev = [...new Set(f.rows.map(r => dateOf(r.get('Import-Prev Date'))).filter(Boolean))];
  const off = ends.find(d => d !== month.end), stop = !!off, have = new Set(rows.map(r => r.bay)), notes = [];
  if (!ends.length) notes.push('The file does not say its month. Make sure it is the right one.');
  if (prev.length && !stop && prev.some(d => d !== month.start)) notes.push(`SAP's previous reading is of ${show(prev.find(d => d !== month.start))}; the portal's is of ${show(month.start)}.`);
  return { rows, stop, fileDate: off || ends[0] || '', fileYm: (off || ends[0] || '').slice(0, 7), notes, absent: Object.keys(SAP_NAMES).filter(b => by[b + 'I'] && !have.has(b)).sort((a, b) => a.localeCompare(b)) };
}

// ---------- the same file, filled ----------
export async function fillSap(f, plan, { reason = false } = {}) {
  if (plan.stop) return fillRows(f, []);
  return fillRows(f, plan.rows.map(p => ({ row: f.rows[p.i], set: [...FILL.filter(h => p.set[h] != null && f.col(h) != null).map(h => [f.col(h), p.set[h]]), ...(reason && p.reason && f.col(REASON) != null ? [[f.col(REASON), p.reason]] : [])] })).filter(x => x.set.length));
}
const deflated = async d => { try { return { method: 8, raw: new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) }; } catch { return { method: 0, raw: d }; } };
async function fillRows(f, todo) {
  const splice = (s, edits) => { let out = s; for (const e of [...edits].sort((a, b) => b.at - a.at || b.c - a.c)) out = out.slice(0, e.at) + e.t + out.slice(e.at + e.len); return out; };
  if (f.kind === 'text') {
    const edits = [];
    for (const { row, set } of todo) { const n = row.cells.length, end = row.cells.at(-1).at + row.cells.at(-1).len, more = set.filter(([c]) => c >= n).sort((a, b) => a[0] - b[0]);
      for (const [c, v] of set) { const x = row.cells[c]; if (x) edits.push({ at: x.at, len: x.len, c, t: x.q ? `"${String(v).replace(/"/g, '""')}"` : String(v) }); }
      if (more.length) { let t = '', k = n - 1; for (const [c, v] of more) { t += f.sep.repeat(c - k) + v; k = c; } edits.push({ at: end, len: 0, c: 1e6, t }); } }
    return f.back(splice(f.text, edits));
  }
  const edits = [], sz = f.zip.find(z => z.name === f.sstPart), sx = await body(sz), end = sx.match(/<\/((?:\w+:)?)sst>\s*$/), add = []; let n = (sx.match(/<(?:\w+:)?si\b/g) || []).length;
  // a reading is a number or text, as SAP's own previous reading beside it; new text goes where the file keeps its text
  const prev = { [f.col('Import-Curr')]: 'Import-Prev', [f.col('Import-Assm')]: 'Import-Prev', [f.col('Export-Curr')]: 'Export-Prev', [f.col('Export-Assm')]: 'Export-Prev' };
  for (const { row, set } of todo) for (const [c, v] of set) {
    const old = row.cells.find(x => x.c === c), near = old || row.cells.filter(x => x.c < c).at(-1) || row.cells[0], p = near?.pre || '', st = old ? old.s : near?.s;
    const open = `<${p}c r="${colA(c)}${row.r}"${st != null ? ` s="${st}"` : ''}`, asTxt = typeof v !== 'number' || !!row.cells.find(x => x.c === f.col(prev[c] || ''))?.txt;
    if (asTxt && end) add.push(`<${end[1]}si><${end[1]}t>${xe(v)}</${end[1]}t></${end[1]}si>`);
    const t = !asTxt ? `${open}><${p}v>${v}</${p}v></${p}c>` : end ? `${open} t="s"><${p}v>${n++}</${p}v></${p}c>` : `${open} t="inlineStr"><${p}is><${p}t>${xe(v)}</${p}t></${p}is></${p}c>`;
    const after = row.cells.find(x => x.c > c); edits.push({ at: row.at + (old ? old.at : after ? after.at : row.inner.length), len: old ? old.len : 0, c, t });
  }
  const neu = new Map([[f.part, enc.encode(splice(f.xml, edits))]]);
  if (add.length) neu.set(f.sstPart, enc.encode(sx.slice(0, end.index).replace(/<(?:\w+:)?sst\b[^>]*>/, h => h.replace(/(\s(?:uniqueCount|count)=")(\d+)"/g, (m, a, q) => `${a}${+q + add.length}"`)) + add.join('') + sx.slice(end.index)));
  return shutZip(await Promise.all(f.zip.map(async z => { const d = neu.get(z.name); return d ? { ...z, ...(await deflated(d)), full: d.length, crc: CRC(d) } : z; })));
}
export const bayName = b => BAYS.find(x => x.bay === b)?.name || b;
