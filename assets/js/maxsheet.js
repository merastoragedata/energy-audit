// The maximum-loading Google Sheet shown as it is: its tabs, colours, fonts, borders, merges, widths and heights.
// A cell is edited in the bar at the top (like the sheet's formula bar). Only the value is written to the sheet, so
// its formatting stays; formula cells are refused; a cell changed in the sheet meanwhile is not overwritten.
// The page looks for sheet edits every 30 seconds, so a hand edit in the sheet shows here too.
import { $, $$, esc, icon, toast } from './ui.js';
import { S, isAdmin, isStaff } from './state.js';
import { api, store } from './api.js';
import { top, reload } from './app.js';
import { MAXEL } from './channels.js';

const colA = c => { let s = ''; c++; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; };
let G = null, sel = null, poll = 0, editing = false;

// demo: a sheet-like tab made from the made-up register, edited in this browser only
const DEMO_HEAD = ['Month', 'Amp', 'MW', 'Date', 'Time', 'C MVAr', 'C Voltage', '% Loading', 'Remarks', '', 'Average MW'];
function demoGrid(tab) {
  const tabs = MAXEL.map(e => e.short), name = tabs.includes(tab) ? tab : tabs[0], e = MAXEL[tabs.indexOf(name)];
  const key = 'kea.demoMaxGrid.' + name; let saved = null; try { saved = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { }
  if (saved) return saved;
  const rows = (S.maxload || []).filter(r => r.el === e.id).sort((p, q) => p.ym < q.ym ? -1 : 1);
  const st = ['', 'font-weight:700;font-size:18.7px;text-align:center;background:#dbeafe;border-bottom:2px solid #1e3a8a', 'font-weight:700;text-align:center;background:#fef3c7;border:1px solid #64748b;white-space:normal',
    'border:1px solid #94a3b8', 'border:1px solid #94a3b8;text-align:right', 'border:1px solid #94a3b8;text-align:right;background:#ecfdf5', 'font-weight:700;color:#1e3a8a'];
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], f = (v, d) => v == null || v === '' ? '' : (+v).toFixed(d);
  const cells = [[[`${e.name} · MAX LOADING DETAILS`, 1], ...Array(10).fill(['', 1])], Array(11).fill(['', 0]), DEMO_HEAD.map(h => [h, 2])];
  rows.forEach(r => cells.push([[`${M[+r.ym.slice(5) - 1]}-${r.ym.slice(0, 4)}`, 3], [f(r.A, 0), 4], [f(r.MW, 1), 4], [r.date ? `${r.date.slice(8)}-${r.date.slice(5, 7)}-${r.date.slice(0, 4)}` : '', 3], [r.time || '', 3],
    [f(r.MVAr, 2), 4], [f(r.kV, 0), 4], [r.A != null ? (100 * r.A / (e.kind === 'ict' ? 723 : 1500)).toFixed(1) + '%' : '', 5, 1], ['', 3], ['', 0], [f(r.avg, 1), 4]]));
  return { ok: true, demo: true, tab: name, tabs, name: 'Max Loading Info of ICTs and Lines (demo)', styles: st, cells, nr: cells.length, nc: 11, cols: [96, 70, 70, 96, 64, 72, 80, 84, 120, 24, 90], rows: cells.map((_, i) => i === 0 ? 34 : i === 2 ? 40 : 24), merges: [[0, 0, 1, 11]], frozen: [3, 1] };
}

async function fetchGrid(tab, quiet) {
  if (store.demo) return demoGrid(tab);
  const since = quiet && G && !G.demo ? `${G.modified}|${G.tab}` : '';
  const j = await api.run('maxGrid', { tab: tab || '', since });
  if (j && j.same) return G;
  if (!j || j.ok === false) throw new Error(j?.error || 'The sheet could not be read.');
  return j;
}

function gridHTML(g) {
  const hidden = new Set(), span = {};
  for (const [r0, c0, r1, c1] of g.merges || []) { span[r0 + ',' + c0] = [r1 - r0, c1 - c0]; for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) if (r !== r0 || c !== c0) hidden.add(r + ',' + c); }
  const fr = g.frozen?.[0] || 0, cols = g.cols.map(w => `<col style="width:${w}px">`).join('');
  let h = `<table class="gs-t"><colgroup><col style="width:46px">${cols}</colgroup><thead><tr><th class="gs-c0"></th>${g.cols.map((w, c) => `<th${w ? '' : ' hidden'}>${colA(c)}</th>`).join('')}</tr></thead><tbody>`;
  g.cells.forEach((row, r) => {
    const rh = g.rows[r]; if (rh === 0) return;
    h += `<tr style="height:${rh}px"${r < fr ? ' class="gs-fz"' : ''}><th class="gs-rn">${r + 1}</th>`;
    row.forEach(([t, si, fx], c) => { const k = r + ',' + c; if (hidden.has(k) || g.cols[c] === 0) return; const sp = span[k];
      h += `<td data-r="${r}" data-c="${c}"${sp ? `${sp[0] > 1 ? ` rowspan="${sp[0]}"` : ''}${sp[1] > 1 ? ` colspan="${sp[1]}"` : ''}` : ''}${fx ? ' data-fx="1"' : ''} style="${g.styles[si] || ''}">${esc(t)}</td>`; });
    h += '</tr>';
  });
  return h + '</tbody></table>';
}

function canWrite() { return store.demo || isAdmin() || isStaff(); }

function pick(td) {
  $$('.gs-t td.on').forEach(x => x.classList.remove('on')); if (!td) { sel = null; return; }
  td.classList.add('on'); const r = +td.dataset.r, c = +td.dataset.c, cell = G.cells[r][c];
  sel = { r, c, td, old: cell[0], fx: !!cell[2] };
  $('#gsRef').textContent = colA(c) + (r + 1);
  const inp = $('#gsVal'); inp.value = cell[0]; inp.readOnly = sel.fx || !canWrite();
  $('#gsNote').textContent = sel.fx ? 'Worked out by a formula in the sheet: change the cells it uses.' : !canWrite() ? 'View only: the Admin edits this sheet.' : 'Type the new value, then Save (Enter). The cell keeps its sheet formatting.';
  $('#gsSave').disabled = inp.readOnly; $('#gsBar').classList.toggle('ro', inp.readOnly);
}

async function save() {
  if (!sel || sel.fx || !canWrite()) return;
  const v = $('#gsVal').value.trim(); if (v === sel.old) return toast('No change.');
  const b = $('#gsSave'); b.disabled = true; b.innerHTML = '<span>Saving…</span>';
  try {
    if (store.demo) { G.cells[sel.r][sel.c][0] = v; sessionStorage.setItem('kea.demoMaxGrid.' + G.tab, JSON.stringify(G)); sel.td.textContent = v; sel.old = v; toast(`${$('#gsRef').textContent} saved (demo: this browser only).`, 'good'); }
    else {
      const j = await api.run('maxCell', { tab: G.tab, r: sel.r + 1, c: sel.c + 1, value: v, old: sel.old });
      if (!j || j.ok === false) { if (j?.conflict) await refresh(true); throw new Error(j?.error || 'Not saved.'); }
      G.cells[sel.r][sel.c][0] = j.text; sel.td.textContent = j.text; sel.old = j.text; $('#gsVal').value = j.text; G.modified = '';
      toast(`${j.a1} saved in the Google Sheet: ${j.old || '(empty)'} → ${j.text || '(empty)'}.`, 'good', 5000);
      sel.td.classList.add('gs-flash'); setTimeout(() => sel?.td.classList.remove('gs-flash'), 1200);
      refresh(true, true);   // formulas in the sheet (% loading, averages) follow the new value
      reload().catch(() => { }); import('./maxload.js').then(m => m.syncMaxFile()).catch(() => { });
    }
  } catch (e) { toast(e.message, 'bad', 7000); }
  finally { b.disabled = false; b.innerHTML = `${icon('save')}<span>Save</span>`; }
}

async function refresh(quiet, keepSel) {
  if (!location.hash.startsWith('#/maxsheet')) return stop();
  if (quiet && (editing || document.hidden)) return;
  try {
    const g = await fetchGrid(G?.tab, quiet); if (g === G && quiet) return;
    const at = keepSel && sel ? [sel.r, sel.c] : null, changed = G && quiet && !keepSel; G = g;
    $('#gsGrid').innerHTML = gridHTML(G); $('#gsInfo').textContent = info();
    if (at) pick($(`.gs-t td[data-r="${at[0]}"][data-c="${at[1]}"]`)); else pick(null);
    if (changed) toast('The sheet was changed: showing the latest.', 'good');
  } catch (e) { if (!quiet) toast(e.message, 'bad', 7000); }
}
const info = () => `${G.name || ''}${G.more ? ` · first ${G.nr} rows` : ''}${G.demo ? '' : G.api === false ? ' · borders not shown (Sheets API off)' : ''}`;
function stop() { clearInterval(poll); poll = 0; }

export async function maxSheetPage(main, tab) {
  stop(); sel = null; editing = false;
  main.innerHTML = top('Maximum loading sheet', 'The Google Sheet, as it is · edit a cell and it is written to the sheet',
    `<a class="btn sm" href="#/maxload">${icon('gauge')}<span>Maximum loading</span></a>`) + '<section class="card"><div class="skeleton" style="height:420px"></div></section>';
  try { G = await fetchGrid(tab ? decodeURIComponent(tab) : ''); }
  catch (e) { main.innerHTML = top('Maximum loading sheet') + `<section class="card empty">${esc(e.message)}</section>`; return; }
  main.innerHTML = top('Maximum loading sheet', 'The Google Sheet, as it is · edit a cell and it is written to the sheet',
    `<button class="btn sm" id="gsRe">${icon('revert')}<span>Refresh</span></button><a class="btn sm" href="#/maxload">${icon('gauge')}<span>Maximum loading</span></a>`) +
    `<nav class="gs-tabs" aria-label="Sheet tabs">${G.tabs.map(t => `<a href="#/maxsheet/${encodeURIComponent(t)}" aria-current="${t === G.tab}">${esc(t)}</a>`).join('')}</nav>
    <section class="card gs-card"><div class="gs-bar" id="gsBar"><b class="gs-ref" id="gsRef">–</b><span class="gs-fx">fx</span>
      <input id="gsVal" autocomplete="off" enterkeyhint="done" placeholder="Tap a cell" readonly aria-label="Cell value">
      <button class="btn pri sm" id="gsSave" disabled>${icon('save')}<span>Save</span></button></div>
      <div class="gs-note small muted" id="gsNote">Tap a cell to see or edit it.</div>
      <div class="gs-wrap" id="gsGrid">${gridHTML(G)}</div><div class="small muted gs-info" id="gsInfo">${esc(info())}</div></section>`;
  $('#gsGrid').addEventListener('click', e => { const td = e.target.closest('td[data-r]'); if (td) { pick(td); if (!$('#gsVal').readOnly && !matchMedia('(pointer: coarse)').matches) $('#gsVal').focus(); } });
  $('#gsGrid').addEventListener('dblclick', e => { const td = e.target.closest('td[data-r]'); if (td && !$('#gsVal').readOnly) { $('#gsVal').focus(); $('#gsVal').select(); } });
  const inp = $('#gsVal');
  inp.addEventListener('focus', () => { editing = true; }); inp.addEventListener('blur', () => { editing = false; });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save(); } if (e.key === 'Escape' && sel) { inp.value = sel.old; inp.blur(); } });
  $('#gsSave').onclick = save; $('#gsRe').onclick = () => refresh(false, true);
  if (!store.demo) poll = setInterval(() => refresh(true, true), 30000);
}
