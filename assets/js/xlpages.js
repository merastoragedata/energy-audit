// Excel from the paper on screen: one sheet for each A4 page, in the same order and with the same
// headings, key figures, tables (with their fills, merged headers and bold totals) and notes.
// Each graph is placed in the sheet as the same picture the PDF carries, so the two files match.
import { fmtDT } from './engine.js';
import { zip } from './report.js';

const enc = new TextEncoder();
const xe = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colA = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
const plain = el => { if (!el) return ''; if (el.nodeType === 1 && el.querySelector('.nm-s')) { const c = el.cloneNode(true); c.querySelectorAll('.nm-s').forEach(x => x.remove()); return c.textContent; } return el.textContent || ''; };
const T = el => plain(el).replace(/\s+/g, ' ').trim();

// styles (cellXfs index):
// 0 plain · 1 title · 2 eyebrow · 3 station · 4 section heading · 5 note (wrap) · 6 KPI label · 7 KPI value · 8 KPI foot
// 9 th · 10 td centre · 11 td left · 12 td good · 13 td bad · 14 td group row · 15 td total · 16 right block (bold right)
// 17 td centre bold · 18 footer grey
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="10">
<font><sz val="10"/><color rgb="FF0F172A"/><name val="Arial"/></font>
<font><b/><sz val="18"/><color rgb="FF0F172A"/><name val="Arial"/></font>
<font><b/><sz val="8"/><color rgb="FF2563EB"/><name val="Arial"/></font>
<font><b/><sz val="9"/><color rgb="FF334155"/><name val="Arial"/></font>
<font><b/><sz val="12"/><color rgb="FF0F172A"/><name val="Arial"/></font>
<font><sz val="9"/><color rgb="FF334155"/><name val="Arial"/></font>
<font><b/><sz val="8"/><color rgb="FF334155"/><name val="Arial"/></font>
<font><b/><sz val="14"/><color rgb="FF0F172A"/><name val="Arial"/></font>
<font><b/><sz val="10"/><color rgb="FF15803D"/><name val="Arial"/></font>
<font><b/><sz val="10"/><color rgb="FFBE123C"/><name val="Arial"/></font>
</fonts>
<fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFEFF6FF"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFE4E6"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill></fills>
<borders count="4"><border/>
<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom></border>
<border><left style="thin"><color rgb="FFBFDBFE"/></left><right style="thin"><color rgb="FFBFDBFE"/></right><top style="thin"><color rgb="FFBFDBFE"/></top><bottom style="thin"><color rgb="FF2563EB"/></bottom></border>
<border><bottom style="thin"><color rgb="FF2563EB"/></bottom></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="19">
<xf fontId="0"/>
<xf fontId="1" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf fontId="2" applyFont="1"/>
<xf fontId="3" applyFont="1" borderId="3" applyBorder="1"/>
<xf fontId="4" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf fontId="5" fillId="6" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>
<xf fontId="6" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf fontId="7" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf fontId="5" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf fontId="6" fillId="2" borderId="2" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf fontId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf fontId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1" indent="1"/></xf>
<xf fontId="8" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf fontId="9" fillId="4" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf fontId="6" fillId="5" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
<xf fontId="4" fillId="6" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf fontId="4" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
<xf fontId="4" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf fontId="5" applyFont="1"/>
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** A number as shown, or the text as shown: "1 234.50" → 1234.5 (format 0.00); "0.42 %" stays text. */
function cellOf(text, s) {
  const t = text.replace(/\u2212/g, '-');
  if (/^-?\d+(\.\d+)?$/.test(t)) { const dp = (t.split('.')[1] || '').length; return { v: +t, s, dp }; }
  return { v: text, s };
}

async function picture(el, screen) {
  const { snapPNG } = await import('./pdf.js');
  return snapPNG(el, 2, screen);
}

/** pages: the .pg elements of the paper. Returns a Blob. */
export async function pagesXLSX(pages, names, opt = {}) {
  const scr = !!opt.screen;
  const sheets = [];
  for (const [pi, pg] of pages.entries()) {
    const rows = [], merges = [], images = [], heights = {};
    // the widest table sets the columns; the text blocks span all of them
    const tbls = [...pg.querySelectorAll('table')];
    const ncol = Math.max(8, ...tbls.map(t => Math.max(...[...t.rows].map(r => [...r.cells].reduce((n, c) => n + (c.colSpan || 1), 0)))));
    const widest = tbls.reduce((b, t) => !b || t.rows[0]?.cells.length > b.rows[0]?.cells.length ? t : b, null);
    const widths = Array(ncol).fill(12);
    if (widest) { let c = 0; for (const th of widest.rows[0].cells) { const w = th.getBoundingClientRect().width / (th.colSpan || 1); for (let k = 0; k < (th.colSpan || 1); k++) widths[c++] = Math.max(6, Math.min(48, w / 6.2)); } }
    const total = widths.reduce((p, q) => p + q, 0), pxPerChar = 718 / total;
    const span = (r, c0 = 0, c1 = ncol - 1) => { if (c1 > c0) merges.push(`${colA(c0)}${r + 1}:${colA(c1)}${r + 1}`); };
    const line = (cells, h) => { rows.push(cells); if (h) heights[rows.length] = h; return rows.length - 1; };
    // header
    const hd = scr ? null : pg.querySelector('.hd');
    if (scr) {
      const tp = document.querySelector('main .top, .top');
      line([{ v: 'MSETCL · 400 kV R.S. Karjat · energy audit portal', s: 2 }]);
      const r1 = line([{ v: T(tp?.querySelector('h1')) || opt.title || '', s: 1 }], 28); span(r1);
      const sb = T(tp?.querySelector('.sub')); if (sb) { const r2 = line(Array.from({ length: ncol }, (_, i) => ({ v: i ? '' : sb, s: 3 }))); span(r2); }
      line([]);
    }
    if (hd) {
      line([{ v: T(hd.querySelector('.ey')), s: 2 }]);
      const r1 = line([{ v: T(hd.querySelector('h1')), s: 1 }], 28); span(r1, 0, Math.max(0, ncol - 4));
      const rt = hd.querySelector('.rt'); if (rt) { rows[r1][ncol - 3] = { v: T(rt.querySelector('b')), s: 16 }; span(r1, ncol - 3, ncol - 1); }
      const r2 = line(Array.from({ length: ncol }, (_, i) => ({ v: i ? '' : T(hd.querySelector('.st')), s: 3 }))); if (rt) rows[r2][ncol - 3] = { v: T(rt).replace(T(rt.querySelector('b')), '').trim(), s: 3 };
      line([]);
    }
    // the body, block by block in page order
    const walk = async node => {
      for (const el of node.children) {
        if (el.matches('.hd,.ft,style,script')) continue;
        if (scr) {
          if (el.matches('.top,button,nav,select,input,.repseg,.noexp,.pexp,dialog') || !el.getBoundingClientRect().height || getComputedStyle(el).display === 'none') continue;
          if (!el.matches('table') && !el.querySelector('table')) {
            if (el.matches('h1,h2,h3,h4,.hub-h,.rc-mh')) { line([{ v: T(el), s: 4 }], 20); continue; }
            if (!el.children.length || el.matches('p')) { const t = T(el); if (t) { const r = line([{ v: t, s: 5 }]); span(r); heights[r + 1] = Math.max(16, Math.ceil(t.length * 6.2 / 718 * 1.05) * 13 + 6); } continue; }
            const r = el.getBoundingClientRect(), png = await picture(el, true);
            const colPx = widths.reduce((p, w) => p + Math.round(w * 7 + 5), 0), wpx = Math.min(colPx, r.width), hpx = wpx * r.height / r.width;
            const nrows = Math.max(1, Math.ceil(hpx * 0.75 / 15)), per = hpx * 0.75 / nrows;
            images.push({ row: rows.length, col: 0, png, wpx, hpx });
            for (let i = 0; i < nrows; i++) line([], per);
            line([]); continue;
          }
          if (!el.matches('table')) { await walk(el); continue; }
        }
        if (el.matches('h2,h3')) { line([{ v: T(el), s: 4 }], 20); continue; }
        if (el.matches('.kp')) {
          const ks = [...el.children], per = Math.max(1, Math.floor(ncol / ks.length));
          const lab = [], val = [], ft = [];
          ks.forEach((k, i) => { const c = i * per; lab[c] = { v: T(k.querySelector('span')), s: 6 }; const b = k.querySelector('b'); val[c] = { v: T(b) + (k.querySelector('small') && !b?.contains(k.querySelector('small')) ? ' ' + T(k.querySelector('small')) : ''), s: k.classList.contains('g') ? 12 : k.classList.contains('r') ? 13 : 7 }; ft[c] = { v: T(k.querySelector('em')), s: 8 };
            for (let j = c + 1; j < c + per; j++) { lab[j] = { v: '', s: 6 }; val[j] = { v: '', s: 7 }; ft[j] = { v: '', s: 8 }; } });
          const a = line(lab, 24), b = line(val, 26), d = ft.some(x => x.v) ? line(ft, 22) : null;
          ks.forEach((_, i) => { const c = i * per, e = Math.min(ncol - 1, c + per - 1); span(a, c, e); span(b, c, e); if (d != null) span(d, c, e); });
          line([]); continue;
        }
        if (el.matches('table')) {
          const occ = new Set();
          for (const tr of el.rows) {
            const r = rows.length, cells = []; let c = 0;
            const grp = tr.classList.contains('grp'), tot = tr.classList.contains('tot');
            for (const td of tr.cells) {
              while (occ.has(`${r},${c}`)) c++;
              const cs = td.colSpan || 1, rs = td.rowSpan || 1, th = td.tagName === 'TH';
              const main = [...td.childNodes].filter(n => !(n.nodeType === 1 && n.matches('small'))).map(plain).join(' ').replace(/\s+/g, ' ').trim();
              const sm = [...td.querySelectorAll(':scope > small')].map(T).filter(Boolean).join(' · ');
              const txt = sm ? `${main}${main ? '\n' : ''}${sm}` : main;
              const s = th ? 9 : grp ? 14 : tot ? 15 : td.classList.contains('g') ? 12 : td.classList.contains('r') ? 13 : td.classList.contains('l') ? 11 : td.querySelector(':scope > b') && !sm ? 17 : 10;
              cells[c] = sm || th || grp ? { v: txt, s } : cellOf(txt, s);
              for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) if (i || j) { occ.add(`${r + i},${c + j}`); if (!i) cells[c + j] = { v: '', s }; }
              if (cs > 1 || rs > 1) merges.push(`${colA(c)}${r + 1}:${colA(c + cs - 1)}${r + rs}`);
              c += cs;
            }
            for (let k = 0; k < ncol; k++) if (occ.has(`${r},${k}`) && !cells[k]) cells[k] = { v: '', s: 10 };
            const hpx = tr.getBoundingClientRect().height;
            line(cells, Math.max(15, Math.round(hpx * 0.75)));
          }
          line([]); continue;
        }
        if (el.matches('.box,.g,svg,figure') || (el.querySelector('svg') && !el.querySelector('table'))) {
          const r = el.getBoundingClientRect(), png = await picture(el);
          const colPx = widths.reduce((p, w) => p + Math.round(w * 7 + 5), 0), wpx = Math.min(colPx, r.width * 1.25), hpx = wpx * r.height / r.width;
          const nrows = Math.max(1, Math.ceil(hpx * 0.75 / 15)), per = hpx * 0.75 / nrows;
          images.push({ row: rows.length, col: 0, png, wpx, hpx });
          for (let i = 0; i < nrows; i++) line([], per);
          line([]); continue;
        }
        if (el.matches('.two,.grid,div') && el.children.length && !el.matches('.say,.dlg,.cap')) { await walk(el); continue; }
        const t = T(el); if (!t) continue;
        const r = line([{ v: t, s: el.matches('.cap,.dlg') ? 18 : 5 }]); span(r);
        const lines = Math.max(1, Math.ceil(t.length * 6.2 / 718 * 1.05)); heights[r + 1] = Math.max(16, lines * 13 + 6);
      }
    };
    await walk(pg);
    const ft = scr ? null : pg.querySelector('.ft'); if (ft) { line([]); line([{ v: [...ft.children].map(T).filter(Boolean).join('  ·  ') || T(ft), s: 18 }]); }
    if (scr && opt.footer) { line([]); line([{ v: `${opt.footer} · exported ${fmtDT(new Date())}`, s: 18 }]); }
    sheets.push({ name: names?.[pi] || (() => { const h1 = T(pg.querySelector('h1')), same = pages.filter(x => T(x.querySelector('h1')) === h1).length > 1; return `${pi + 1} ${same ? T(pg.querySelector('h2')) || h1 : h1}`.slice(0, 31); })(), widths, rows, merges, images, heights, pxPerChar });
  }
  return book(sheets);
}

/** One report page on screen → one sheet, in the page's order. */
export async function screenXLSX(el, title, footer) {
  return pagesXLSX([el], [String(title || 'Report').slice(0, 31)], { screen: true, title, footer });
}

function book(sheets) {
  const seen = new Set();
  sheets = sheets.map(sh => { let nm = String(sh.name).replace(/[\\/?*[\]:]/g, '-').trim().slice(0, 31).trim() || 'Sheet', k = 2;
    while (seen.has(nm.toLowerCase())) { const t = ` (${k++})`; nm = nm.slice(0, 31 - t.length).trim() + t; }
    seen.add(nm.toLowerCase()); return { ...sh, name: nm }; });
  const files = [], ct = [];
  const fmtId = dp => dp === 0 ? 1 : dp === 1 ? 164 : dp === 2 ? 2 : 165;
  // number formats need their own xf: one per (style, decimals) pair, appended after the fixed styles
  const extra = [], xfOf = (s, dp) => { if (dp == null) return s; const k = `${s}:${dp}`; let i = extra.findIndex(x => x.k === k); if (i < 0) { extra.push({ k, s, dp }); i = extra.length - 1; } return 19 + i; };
  let media = 0;
  sheets.forEach((sh, i) => {
    const cols = `<cols>${sh.widths.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w.toFixed(1)}" customWidth="1"/>`).join('')}</cols>`;
    const data = sh.rows.map((row, r) => {
      const h = sh.heights[r + 1] ? (+sh.heights[r + 1]).toFixed(1) : null;
      const cs = row.map((cell, c) => {
        if (!cell) return ''; const ref = colA(c) + (r + 1), s = xfOf(cell.s || 0, cell.dp), st = s ? ` s="${s}"` : '';
        if (cell.v == null || cell.v === '') return st ? `<c r="${ref}"${st}/>` : '';
        return typeof cell.v === 'number' ? `<c r="${ref}"${st}><v>${cell.v}</v></c>` : `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${xe(cell.v)}</t></is></c>`;
      }).join('');
      return `<row r="${r + 1}"${h ? ` ht="${h}" customHeight="1"` : ''}>${cs}</row>`;
    }).join('');
    const mg = sh.merges.length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    const dr = sh.images.length ? '<drawing r:id="rId1"/>' : '';
    files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${data}</sheetData>${mg}<pageMargins left="0.4" right="0.4" top="0.4" bottom="0.4" header="0.2" footer="0.2"/><pageSetup orientation="portrait" paperSize="9" fitToWidth="1" fitToHeight="0"/>${dr}</worksheet>`) });
    ct.push(`<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
    if (sh.images.length) {
      // a picture is as wide as the sheet's columns, its height kept in proportion
      const anchors = sh.images.map((im, k) => { media++; const id = media, { wpx, hpx } = im;
        files.push({ name: `xl/media/image${id}.png`, data: im.png });
        return { k, id, xml: `<xdr:oneCellAnchor><xdr:from><xdr:col>${im.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${im.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${Math.round(wpx * 9525)}" cy="${Math.round(hpx * 9525)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${k + 2}" name="Graph ${k + 1}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${k + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(wpx * 9525)}" cy="${Math.round(hpx * 9525)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>` }; });
      files.push({ name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${i + 1}.xml"/></Relationships>`) });
      files.push({ name: `xl/drawings/drawing${i + 1}.xml`, data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors.map(a => a.xml).join('')}</xdr:wsDr>`) });
      files.push({ name: `xl/drawings/_rels/drawing${i + 1}.xml.rels`, data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${anchors.map(a => `<Relationship Id="rId${a.k + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${a.id}.png"/>`).join('')}</Relationships>`) });
      ct.push(`<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
    }
  });
  const nf = '<numFmts count="2"><numFmt numFmtId="164" formatCode="0.0"/><numFmt numFmtId="165" formatCode="0.000"/></numFmts>';
  const base = [...STYLES.split('<cellXfs')[1].matchAll(/<xf [^>]*?(?:\/>|>.*?<\/xf>)/gs)].map(m => m[0]);   // cellXfs only, index = style number
  const xtra = extra.map(x => base[x.s].replace(/^<xf /, `<xf numFmtId="${fmtId(x.dp)}" applyNumberFormat="1" `));
  const styles = STYLES.replace('<fonts', nf + '<fonts').replace(/<cellXfs count="\d+">/, `<cellXfs count="${19 + xtra.length}">`).replace('</cellXfs>', xtra.join('') + '</cellXfs>');
  files.unshift(
    { name: '[Content_Types].xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${ct.join('')}</Types>`) },
    { name: '_rels/.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`) },
    { name: 'xl/workbook.xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xe(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
    { name: 'xl/styles.xml', data: enc.encode(styles) });
  return zip(files);
}
