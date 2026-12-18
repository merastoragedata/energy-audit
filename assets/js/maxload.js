// Maximum loading of the ICTs and lines, kept month by month, and checked against the energy audit.
// The register is the MSETCL "Max Loading Info of ICTs and Lines" workbook: for each element and month,
// the highest Amp with its MW, date, time, MVAr and voltage. The portal adds what the workbook could not:
// the average load from our own energy audit, the load factor, and checks that tie the two together.
import { fmtDate } from './engine.js';
import { MAXEL } from './channels.js';
import { $, $$, esc, icon, toast, modal } from './ui.js';
import { S, isAdmin, isStaff } from './state.js';
import { api } from './api.js';
import { top, reload } from './app.js';
import { chart } from './chart.js';
import { unzip } from './report.js';
import { saveFile } from './pdf.js';
import { C, nice, pct, tx, header, foot, xlsx, fitPaper, pdfOf, docStyle, curveSeries, pointLabels } from './download.js';
import { pairBars } from './flowdoc.js';
import { lv, lvToggle, bindLv } from './lv.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymL = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`, ymLong = ym => new Date(+ym.slice(0, 4), +ym.slice(5) - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const ok = v => v != null && Number.isFinite(v);
const f = (v, dp = 0) => ok(v) ? v.toFixed(dp) : '–';
const SQ3 = Math.sqrt(3);
const EL = Object.fromEntries(MAXEL.map(e => [e.id, e]));
export const fyOf = ym => { const y = +ym.slice(0, 4), m = +ym.slice(5); return m >= 4 ? `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}` : `FY ${y - 1}-${String(y % 100).padStart(2, '0')}`; };

// ---------- the numbers ----------
const set = () => ({ ict: S.audit?.s.ictRatingMVA || 501, a400: S.audit?.s.ratingA400 || 1600, a220: S.audit?.s.ratingA220 || 737, pf: S.audit?.s.pf || 0.98 });
export function rating(e) { const s = set(); return e.kind === 'ict' ? { v: s.ict, u: 'MVA' } : { v: e.kind === 'l400' ? s.a400 : s.a220, u: 'A' }; }
export const mvaOf = r => ok(r?.MW) ? Math.hypot(r.MW, r.MVAr || 0) : null;
// % loading as the MSETCL format: ICT on MVA against 501 MVA, a line on amps against its rating
export const loadPct = (e, r) => { const R = rating(e); const v = R.u === 'MVA' ? mvaOf(r) : r?.A; return ok(v) ? 100 * v / R.v : null; };
// the element's average load for the month from the energy audit: energy both ways ÷ hours (a line can reverse)
const avgCache = new Map();
export function auditAvg(e, ym) {
  const a = S.audit; if (!a) return null; const k = e.id + ym + a.dates.length;
  if (avgCache.has(k)) return avgCache.get(k);
  let mwh = 0, h = 0, n = 0;
  for (const d of a.dates) { if (!d.startsWith(ym)) continue; const x = a.day(d); if (!x) continue; mwh += e.avg.reduce((s, c) => s + (x.inc[c] || 0), 0); h += 24 * x.gap; n++; }
  const v = h ? { mw: mwh / h, days: n } : null; avgCache.set(k, v); return v;
}
export const rowsOf = id => S.maxload.filter(r => r.el === id && ok(r.A ?? r.MW)).sort((p, q) => p.ym.localeCompare(q.ym));
export const rowAt = (id, ym) => S.maxload.find(r => r.el === id && r.ym === ym);
const peak = rows => rows.reduce((b, r) => !b || (r.A ?? -1) > (b.A ?? -1) ? r : b, null);   // by Amp, as the MSETCL all-time sheet
export { peak, sev };
export const months = () => [...new Set(S.maxload.map(r => r.ym))].sort().reverse();

/** Checks for one element in one month. Each: { lv: bad | warn | info, t } */
export function checks(e, r, ym) {
  const out = [], au = auditAvg(e, ym), S_ = mvaOf(r);
  if (!r || !ok(r.MW ?? r.A)) { if (au && au.days > 20) out.push({ lv: 'warn', t: 'Not entered, though the energy audit has this month' }); return out; }
  if (ok(r.A) && ok(r.kV) && ok(S_) && S_ > 5) {
    const calc = SQ3 * r.kV * r.A / 1000, d = (calc - S_) / S_;
    if (Math.abs(d) > 0.08) out.push({ lv: 'warn', t: `Amp, kV and MW disagree: 1.732 × ${f(r.kV)} kV × ${f(r.A)} A = ${f(calc, 1)} MVA, but MW and MVAr give ${f(S_, 1)} MVA. A typing error?` });
  }
  if (r.date && !String(r.date).startsWith(ym)) out.push({ lv: 'warn', t: `Date ${r.date} is not in ${ymLong(ym)}` });
  const p = loadPct(e, r);
  if (ok(p) && p > 100) out.push({ lv: 'bad', t: `Loaded to ${f(p)} % of its rating (${rating(e).v} ${rating(e).u})` });
  else if (ok(p) && p > 80) out.push({ lv: 'warn', t: `Above 80 % of its rating: ${f(p)} %` });
  if (au && ok(r.MW)) {
    if (au.mw > r.MW * 1.01) out.push({ lv: 'bad', t: `The energy audit's average, ${f(au.mw)} MW, is above this maximum of ${f(r.MW)} MW. One of them is wrong: check the maximum entry and the month's meter readings.` });
    else { const lf = au.mw / r.MW; if (lf < 0.25 && au.days > 20) out.push({ lv: 'warn', t: `Load factor ${f(100 * lf)} % is very low: the maximum may be a short spike or a typing error` }); }
  }
  if (au && ok(r.avg) && r.avg > 0) { const d = r.avg - au.mw; if (Math.abs(d) > Math.max(5, 0.05 * au.mw)) out.push({ lv: 'warn', t: `Average in the register, ${f(r.avg, 1)} MW, differs from the energy audit's ${f(au.mw, 1)} MW by ${f(Math.abs(d), 1)} MW` }); }
  if (e.twin) { const t = rowAt(e.twin, ym); if (t && ok(t.MW) && ok(r.MW) && Math.abs(r.MW - t.MW) > 0.2 * Math.max(r.MW, t.MW)) out.push({ lv: 'info', t: `Twin ${EL[e.twin].name} peaked at ${f(t.MW)} MW; the pair usually shares load equally` }); }
  return out;
}
const sev = cs => cs.some(c => c.lv === 'bad') ? 'bad' : cs.some(c => c.lv === 'warn') ? 'warn' : cs.length ? 'info' : 'good';

// ---------- reading the MSETCL workbook ----------
async function readWorkbook(file) {
  const files = await unzip(await file.arrayBuffer()), dec = new TextDecoder(), get = n => files.find(x => x.name === n);
  const xml = n => { const x = get(n); return x ? new DOMParser().parseFromString(dec.decode(x.data), 'application/xml') : null; };
  const ss = xml('xl/sharedStrings.xml'), shared = ss ? [...ss.getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent).join('')) : [];
  const wb = xml('xl/workbook.xml'), rels = xml('xl/_rels/workbook.xml.rels');
  const target = {}; for (const r of rels.getElementsByTagName('Relationship')) target[r.getAttribute('Id')] = r.getAttribute('Target').replace(/^\/?(xl\/)?/, 'xl/');
  const sheets = [...wb.getElementsByTagName('sheet')].map(s => ({ name: s.getAttribute('name'), path: target[s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')] }));
  const out = [], found = [];
  for (const sh of sheets) {
    const e = MAXEL.find(x => x.sheet.test(sh.name.trim())); if (!e || !sh.path) continue;
    const doc = xml(sh.path); if (!doc) continue;
    const cells = {};
    for (const c of doc.getElementsByTagName('c')) {
      const ref = c.getAttribute('r'), t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0], is = c.getElementsByTagName('is')[0];
      let val = v ? v.textContent : is ? is.textContent : null; if (val == null) continue;
      if (t === 's') val = shared[+val]; else if (t !== 'str' && t !== 'inlineStr' && val !== '' && isFinite(+val)) val = +val;
      cells[ref] = val;
    }
    // the monthly table follows the "MAX LOADING DETAILS" heading: Month, Amp, MW, Date, Time, C MVAr, C Voltage, MAX MVA, CPD, NCPD, Average
    let r0 = 0; for (let r = 1; r < 400; r++) if (String(cells['A' + r] || '').toUpperCase().includes('MAX LOADING DETAILS')) { r0 = r; break; }
    if (!r0) continue;
    while (r0 < 420 && String(cells['A' + r0] || '').trim().toLowerCase() !== 'month') r0++;
    let n = 0;
    for (let r = r0 + 1; r < r0 + 1200; r++) {
      const m = cells['A' + r]; if (m == null || m === '') { if (cells['A' + (r + 1)] == null && cells['A' + (r + 2)] == null && r > r0 + 2) break; continue; }
      const ym = toYM(m); if (!ym) continue;
      const A = num(cells['B' + r]), MW = num(cells['C' + r]); if (!ok(A) && !ok(MW)) continue;
      out.push({ el: e.id, ym, A, MW, date: toDate(cells['D' + r]), time: toTime(cells['E' + r]), MVAr: num(cells['F' + r]), kV: num(cells['G' + r]), avg: num(cells['K' + r]) || '' });
      n++;
    }
    found.push({ e, sheet: sh.name, n });
  }
  return { rows: out, found };
}
const num = x => x === '' || x == null || !isFinite(+x) ? null : +x;
const serial = n => new Date(Date.UTC(1899, 11, 30) + Math.round(n * 864e5));
const pad = n => String(n).padStart(2, '0');
function toYM(m) { if (typeof m === 'number') { const d = serial(m); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; } const s = String(m); let x = s.match(/(\d{4})-(\d{2})/); if (x) return `${x[1]}-${x[2]}`; x = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/); return x ? `${x[3]}-${pad(x[2])}` : null; }
function toDate(v) { if (v == null || v === '') return ''; if (typeof v === 'number') { const d = serial(v); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; } const x = String(v).match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/); return x ? `${x[3]}-${pad(x[2])}-${pad(x[1])}` : String(v); }
function toTime(v) { if (v == null || v === '') return ''; if (typeof v === 'number') { const m = Math.round((v % 1) * 1440); return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`; } const x = String(v).match(/(\d{1,2}):(\d{2})/); return x ? `${pad(x[1])}:${x[2]}` : String(v); }

// ---------- the page ----------
export function maxloadPage(main, arg) {
  const [p1, p2] = String(arg || '').split('/'), ms = months();
  const head = (sub, extra = '') => top('Maximum loading', sub, extra);
  const actions = `${isStaff() ? `<button class="btn pri sm" id="mlEnter">${icon('edit')} Enter a month</button>` : ''}${isAdmin() ? `<button class="btn sm" id="mlImp">${icon('down')} Import workbook</button><input type="file" id="mlFile" accept=".xlsx" hidden>` : ''}`;
  if (!ms.length) {
    main.innerHTML = head('ICTs and lines, month by month', actions) + `<section class="card empty">No maximum loading recorded yet. ${isAdmin() ? 'Import the MSETCL workbook (Max Loading Info of ICTs and Lines) to bring in its history, or enter a month.' : isStaff() ? 'Enter the first month.' : 'An engineer enters it each month.'}</section>`;
    wire(main); return;
  }
  const view = p1 === 'el' ? 'el' : p1 === 'all' ? 'all' : p1 === 'report' ? 'report' : 'month';
  const ym = view === 'month' && ms.includes(p1) ? p1 : view === 'report' && ms.includes(p2) ? p2 : ms[0];
  const e = view === 'el' ? (EL[p2] || MAXEL[0]) : null;
  const tabs = `<nav class="seg mlseg" role="tablist" aria-label="View">
    <a role="tab" href="#/maxload/${ym}" aria-selected="${view === 'month'}">${icon('cal')} Month</a>
    <a role="tab" href="#/maxload/all" aria-selected="${view === 'all'}">${icon('report')} All-time and yearly</a>
    <a role="tab" href="#/maxload/el/${e ? e.id : 'ict1'}" aria-selected="${view === 'el'}">${icon('gauge')} One element</a>
    <a role="tab" href="#/maxload/report/${ym}" aria-selected="${view === 'report'}">${icon('download')} Report</a></nav>`;
  if (view === 'month') monthView(main, ym, ms, head, actions, tabs);
  else if (view === 'all') allView(main, head, actions, tabs);
  else if (view === 'el') elView(main, e, head, actions, tabs);
  else reportView(main, ym, ms, head, actions, tabs);
  wire(main);
}

function monthView(main, ym, ms, head, actions, tabs) {
  const rows = MAXEL.map(e => { const r = rowAt(e.id, ym), cs = checks(e, r, ym), au = auditAvg(e, ym); return { e, r, cs, au, p: loadPct(e, r), lf: au && ok(r?.MW) && r.MW > 0 ? 100 * au.mw / r.MW : null }; });
  const ent = rows.filter(x => x.r && ok(x.r.MW ?? x.r.A)).length, nBad = rows.filter(x => sev(x.cs) === 'bad').length, nWarn = rows.filter(x => sev(x.cs) === 'warn').length;
  const icts = rows.filter(x => x.e.kind === 'ict' && ok(x.p)), lines = rows.filter(x => x.e.kind !== 'ict' && ok(x.p));
  const topI = icts.sort((p, q) => q.p - p.p)[0], topL = lines.sort((p, q) => q.p - p.p)[0];
  let grp = '';
  main.innerHTML = head(`${ymLong(ym)} · highest loading of each ICT and line, checked against the energy audit`, `<select id="mlym" aria-label="Month">${ms.map(m => `<option value="${m}" ${m === ym ? 'selected' : ''}>${ymLong(m)}</option>`).join('')}</select>${actions}`) + tabs +
  `<div class="grid g4 ml-k">
    <div class="card kpi"><div class="lab">ICT peak</div><div class="val">${topI ? f(topI.p) : '–'}<small> %</small></div><div class="foot">${topI ? `${esc(topI.e.name)} · ${f(mvaOf(topI.r), 1)} MVA of ${rating(topI.e).v}` : 'not entered'}</div></div>
    <div class="card kpi"><div class="lab">Most loaded line</div><div class="val">${topL ? f(topL.p) : '–'}<small> %</small></div><div class="foot">${topL ? `${esc(topL.e.name)} · ${f(topL.r.A)} A of ${rating(topL.e).v} A` : 'not entered'}</div></div>
    <div class="card kpi"><div class="lab">Entered</div><div class="val">${ent}<small> of ${MAXEL.length}</small></div><div class="foot">${ent < MAXEL.length ? `${MAXEL.length - ent} still to enter` : 'all elements'}</div></div>
    <div class="card kpi ${nBad ? 'bad' : nWarn ? 'warn' : 'good'}"><div class="lab">Checks</div><div class="val">${nBad + nWarn}</div><div class="foot">${nBad ? `${nBad} need correcting · ` : ''}${nWarn} to look at</div></div>
  </div>
  <section class="card"><div class="scroll"><table class="tbl mlt"><thead><tr><th class="l">Element</th><th>Max MW</th><th>MVA</th><th>Amp</th><th>kV</th><th>When</th><th class="l" style="min-width:150px">Loading on rating</th><th class="c-avg">Average MW<small>energy audit</small></th><th>Load factor</th><th class="l">Checks</th></tr></thead><tbody>
  ${rows.map(({ e, r, cs, au, p, lf }) => { const g = grp !== e.grp ? `<tr class="grp"><td colspan="10">${esc(e.grp)}</td></tr>` : ''; grp = e.grp; const s = sev(cs);
    return g + `<tr class="go" data-el="${e.id}" tabindex="0"><td class="l"><a href="#/maxload/el/${e.id}"><b>${esc(e.name)}</b></a><small>${esc(e.name)}</small></td>
      <td class="num"><b>${f(r?.MW)}</b></td><td class="num">${f(mvaOf(r), 1)}</td><td class="num">${f(r?.A)}</td><td class="num">${f(r?.kV)}</td>
      <td class="num small">${r?.date ? fmtDate(r.date).replace(/-\d{4}$/, '') : '–'}${r?.time ? `<small>${esc(r.time)}</small>` : ''}</td>
      <td class="l">${ok(p) ? `<div class="mlbar ${p > 100 ? 'bad' : p > 80 ? 'warn' : ''}"><i style="width:${Math.min(100, p)}%"></i><span class="m80"></span></div><small>${f(p)} % of ${rating(e).v} ${rating(e).u}</small>` : '–'}</td>
      <td class="num c-avg">${au ? f(au.mw, 1) : '–'}${au ? `<small>${au.days} days</small>` : ''}</td><td class="num">${ok(lf) ? f(lf) + ' %' : '–'}</td>
      <td class="l">${cs.length ? `<span class="status ${s === 'info' ? 'info' : s}">${cs.length} ${s === 'bad' ? 'to correct' : s === 'warn' ? 'to look at' : 'note'}</span>` : r ? '<span class="status good">in order</span>' : '<span class="status">not entered</span>'}</td></tr>`; }).join('')}
  </tbody></table></div>
  <p class="small muted" style="margin-top:10px">Loading: ICTs on MVA against ${set().ict} MVA; 400 kV lines on amps against ${set().a400} A; 220 kV lines against ${set().a220} A (Admin → Settings). The average is the element's energy in both directions from the energy audit ÷ hours. Load factor = average ÷ maximum.</p></section>
  ${rows.some(x => x.cs.length) ? `<section class="card"><h3>${icon('spark')} What the checks found · ${ymLong(ym)}</h3><ul class="insights">${rows.filter(x => x.cs.length).flatMap(x => x.cs.map(c => `<li><span class="k ${c.lv === 'info' ? 'info' : c.lv}"></span><span><b>${esc(x.e.name)}:</b> ${esc(c.t)}</span></li>`)).join('')}</ul></section>` : ''}`;
  $('#mlym').onchange = ev => location.hash = '#/maxload/' + ev.target.value;
  $$('tr.go', main).forEach(tr => { const go = () => location.hash = '#/maxload/el/' + tr.dataset.el; tr.onclick = ev => { if (!ev.target.closest('a')) go(); }; tr.onkeydown = ev => { if (ev.key === 'Enter') go(); }; });
}

function fyTable() {
  const fys = [...new Set(S.maxload.map(r => fyOf(r.ym)))].sort();
  return { fys, rows: MAXEL.map(e => ({ e, cells: fys.map(fy => peak(rowsOf(e.id).filter(r => fyOf(r.ym) === fy))) })) };
}
function allView(main, head, actions, tabs) {
  const { fys, rows: fr } = fyTable();
  let grp = '';
  main.innerHTML = head('The highest loading ever recorded, and the highest in each financial year (April to March)', actions) + tabs +
  `<section class="card"><h3>${icon('report')} All-time maximum loading</h3><div class="scroll"><table class="tbl mlt"><thead><tr><th class="l">Element</th><th>Amp</th><th>MW</th><th>MVA</th><th>MVAr</th><th>kV</th><th>Date and time</th><th class="l" style="min-width:150px">Loading on rating</th><th>Average MW<small>that month</small></th><th>Load factor</th></tr></thead><tbody>
  ${MAXEL.map(e => { const r = peak(rowsOf(e.id)), p = loadPct(e, r), au = r && auditAvg(e, r.ym), av = au ? au.mw : ok(r?.avg) && r.avg > 0 ? r.avg : null;
    const g = grp !== e.grp ? `<tr class="grp"><td colspan="10">${esc(e.grp)}</td></tr>` : ''; grp = e.grp;
    return g + `<tr class="go" data-el="${e.id}" tabindex="0"><td class="l"><a href="#/maxload/el/${e.id}"><b>${esc(e.name)}</b></a><small>${esc(e.name)}</small></td><td class="num"><b>${f(r?.A)}</b></td><td class="num">${f(r?.MW)}</td><td class="num">${f(mvaOf(r), 1)}</td><td class="num">${f(r?.MVAr, 1)}</td><td class="num">${f(r?.kV)}</td>
      <td class="num small">${r?.date ? fmtDate(r.date) : '–'}<small>${esc(r?.time || '')}</small></td>
      <td class="l">${ok(p) ? `<div class="mlbar ${p > 100 ? 'bad' : p > 80 ? 'warn' : ''}"><i style="width:${Math.min(100, p)}%"></i><span class="m80"></span></div><small>${f(p)} %</small>` : '–'}</td>
      <td class="num">${f(av, 1)}${au ? '<small>energy audit</small>' : av ? '<small>register</small>' : ''}</td><td class="num">${av && r?.MW ? f(100 * av / r.MW) + ' %' : '–'}</td></tr>`; }).join('')}
  </tbody></table></div></section>
  <section class="card"><h3>${icon('cal')} Financial-year maximum · MW <span class="sp"></span><span class="small muted">the month of the highest amps in each year</span></h3><div class="scroll"><table class="tbl mlt fy"><thead><tr><th class="l">Element</th>${fys.map(x => `<th>${x.replace('FY ', '')}</th>`).join('')}</tr></thead><tbody>
  ${fr.map(({ e, cells }) => `<tr class="go" data-el="${e.id}" tabindex="0"><td class="l"><b>${esc(e.name)}</b></td>${cells.map((r, i) => { const prev = cells[i - 1]; const up = r && prev && ok(r.MW) && ok(prev.MW) ? r.MW - prev.MW : null;
      return `<td class="num">${r ? `<b>${f(r.MW)}</b><small>${f(r.A)} A · ${MON[+r.ym.slice(5) - 1]}${ok(up) ? ` · <span class="${up > 0 ? 'up' : 'dn'}">${up > 0 ? '▲' : '▼'}${f(Math.abs(up))}</span>` : ''}</small>` : '–'}</td>`; }).join('')}</tr>`).join('')}
  </tbody></table></div><p class="small muted" style="margin-top:8px">▲ ▼ change in MW from the year before.</p></section>`;
  $$('tr.go', main).forEach(tr => { const go = () => location.hash = '#/maxload/el/' + tr.dataset.el; tr.onclick = ev => { if (!ev.target.closest('a')) go(); }; tr.onkeydown = ev => { if (ev.key === 'Enter') go(); }; });
}

function elView(main, e, head, actions, tabs) {
  const rows = rowsOf(e.id), R = rating(e), all = peak(rows), last = rows.at(-1);
  const fys = [...new Set(rows.map(r => fyOf(r.ym)))].sort(), fyNow = fys.at(-1), fyPk = peak(rows.filter(r => fyOf(r.ym) === fyNow));
  const labels = rows.map(r => ymL(r.ym)), au = rows.map(r => auditAvg(e, r.ym)?.mw ?? (ok(r.avg) && r.avg > 0 ? r.avg : null));
  main.innerHTML = head(`${esc(e.name)} · rising trend of loading`, `<select id="mlel" aria-label="Element">${[...new Set(MAXEL.map(x => x.grp))].map(g => `<optgroup label="${esc(g)}">${MAXEL.filter(x => x.grp === g).map(x => `<option value="${x.id}" ${x.id === e.id ? 'selected' : ''}>${esc(x.short)}</option>`).join('')}</optgroup>`).join('')}</select>${actions}`) + tabs +
  (!rows.length ? '<section class="card empty">Nothing recorded for this element yet.</section>' :
  `<div class="grid g4 ml-k">
    <div class="card kpi"><div class="lab">All-time maximum</div><div class="val">${f(all?.MW)}<small> MW</small></div><div class="foot">${f(all?.A)} A · ${all?.date ? fmtDate(all.date) : ymL(all.ym)} · ${f(loadPct(e, all))} % of rating</div></div>
    <div class="card kpi"><div class="lab">${esc(fyNow)} maximum</div><div class="val">${f(fyPk?.MW)}<small> MW</small></div><div class="foot">${f(fyPk?.A)} A · ${fyPk ? ymL(fyPk.ym) : ''}</div></div>
    <div class="card kpi"><div class="lab">Latest · ${ymL(last.ym)}</div><div class="val">${f(last.MW)}<small> MW</small></div><div class="foot">${f(last.A)} A · ${f(loadPct(e, last))} % of ${R.v} ${R.u}</div></div>
    <div class="card kpi"><div class="lab">Load factor · ${ymL(last.ym)}</div><div class="val">${au.at(-1) && last.MW ? f(100 * au.at(-1) / last.MW) : '–'}<small> %</small></div><div class="foot">average ${f(au.at(-1), 1)} MW from the energy audit</div></div>
  </div>
  <section class="card"><h3>${icon('report')} Maximum ${e.kind === 'ict' ? 'MVA' : 'MW'} and the average load, month by month</h3><div id="mlc1"></div><p class="small muted">The gap between the lines is the headroom the element needs for its peak. Average from the energy audit where the month has readings, otherwise from the register.</p></section>
  <div class="grid g2"><section class="card"><h3>${icon('gauge')} Amps against the rating</h3><div id="mlc2"></div></section><section class="card"><h3>${icon('bolt')} MW and MVAr at the maximum</h3><div id="mlc3"></div></section></div>
  ${e.twin ? `<section class="card"><h3>${icon('users')} ${esc(e.name)} and its twin ${esc(EL[e.twin].name)} · maximum MW</h3><div id="mlc4"></div></section>` : ''}
  <section class="card"><h3>${icon('cal')} Month by month<span class="sp"></span><span class="small muted">newest first</span></h3><div class="scroll"><table class="tbl mlt"><thead><tr><th class="l">Month</th><th>Amp</th><th>MW</th><th>MVA</th><th>MVAr</th><th>kV</th><th>Date and time</th><th>% loading</th><th class="c-avg">Average MW</th><th>Load factor</th><th class="l">Checks</th></tr></thead><tbody>
  ${[...rows].reverse().map(r => { const a = auditAvg(e, r.ym), av = a ? a.mw : ok(r.avg) && r.avg > 0 ? r.avg : null, cs = checks(e, r, r.ym), p = loadPct(e, r);
    return `<tr${r === all ? ' class="pk"' : ''}><td class="l"><b>${ymLong(r.ym)}</b>${r === all ? ' <span class="status good">all-time max</span>' : ''}</td><td class="num"><b>${f(r.A)}</b></td><td class="num">${f(r.MW)}</td><td class="num">${f(mvaOf(r), 1)}</td><td class="num">${f(r.MVAr, 1)}</td><td class="num">${f(r.kV)}</td><td class="num small">${r.date ? fmtDate(r.date) : '–'}<small>${esc(r.time || '')}</small></td>
      <td class="num ${p > 100 ? 'bad-t' : p > 80 ? 'warn-t' : ''}">${f(p)} %</td><td class="num c-avg">${f(av, 1)}${a ? '' : av ? '<small>register</small>' : ''}</td><td class="num">${av && r.MW ? f(100 * av / r.MW) + ' %' : '–'}</td>
      <td class="l small">${cs.map(c => `<div class="mlck ${c.lv}">${esc(c.t)}</div>`).join('') || '<span class="muted">–</span>'}</td></tr>`; }).join('')}
  </tbody></table></div></section>`);
  $('#mlel').onchange = ev => location.hash = '#/maxload/el/' + ev.target.value;
  if (!rows.length) return;
  const capMW = e.kind === 'ict' ? R.v : SQ3 * e.kv * R.v / 1000 * set().pf;
  chart($('#mlc1'), { labels, h: 280, unit: e.kind === 'ict' ? 'MVA' : 'MW', fmt: v => v.toFixed(0), ref: [{ v: capMW * 0.8, label: `80 % of rating (${capMW.toFixed(0)} ${e.kind === 'ict' ? 'MVA' : 'MW'})` }],
    series: [{ name: e.kind === 'ict' ? 'Maximum MVA' : 'Maximum MW', values: rows.map(r => e.kind === 'ict' ? mvaOf(r) : r.MW), color: 'var(--a1)', type: 'area', role: 'max', fmt: v => v.toFixed(1) },
      { name: 'Average MW (energy audit)', values: au, color: 'var(--amber)', type: 'line', role: 'avg', fmt: v => v.toFixed(1) + ' MW' }] });
  chart($('#mlc2'), { labels, h: 230, unit: 'A', fmt: v => v.toFixed(0), ref: e.kind === 'ict' ? [] : [{ v: R.v, label: `rating ${R.v} A` }, { v: R.v * 0.8, label: '80 %' }],
    series: [{ name: 'Amp', values: rows.map(r => r.A), color: 'var(--a2)', type: 'bar', fmt: v => v.toFixed(0) + ' A' }] });
  chart($('#mlc3'), { labels, h: 230, unit: 'MW', fmt: v => v.toFixed(0),
    series: [{ name: 'MW', values: rows.map(r => r.MW), color: 'var(--a1)', type: 'line', fmt: v => v.toFixed(0) + ' MW' }, { name: 'MVAr', values: rows.map(r => r.MVAr), color: 'var(--a4)', type: 'line', fmt: v => v.toFixed(1) + ' MVAr' }] });
  if (e.twin) { const tw = rowsOf(e.twin), byYm = Object.fromEntries(tw.map(r => [r.ym, r]));
    chart($('#mlc4'), { labels, h: 230, unit: 'MW', fmt: v => v.toFixed(0), series: [{ name: e.name, values: rows.map(r => r.MW), color: 'var(--a1)', type: 'line', fmt: v => v.toFixed(0) + ' MW' }, { name: EL[e.twin].name, values: rows.map(r => byYm[r.ym]?.MW ?? null), color: 'var(--a3)', type: 'line', fmt: v => v.toFixed(0) + ' MW' }] }); }
}

// ---------- monthly entry ----------
function entryModal(ym0) {
  const now = new Date(), def = ym0 || `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  modal(`<h3>${icon('edit')} Enter maximum loading</h3>
    <form id="mlf" class="mlform"><label class="f">Month<input type="month" name="ym" value="${def}" required></label>
    <p class="small muted">For each element, the highest amps in the month with the MW, MVAr and voltage at that moment. MVA, % loading and the checks update as you type.</p>
    <div class="scroll"><table class="tbl mlin"><thead><tr><th class="l">Element</th><th>Amp</th><th>MW</th><th>MVAr</th><th>kV</th><th>Date</th><th>Time</th><th>MVA · %</th></tr></thead><tbody>
    ${MAXEL.map(e => `<tr data-el="${e.id}"><td class="l"><b>${esc(e.name)}</b></td>${['A', 'MW', 'MVAr', 'kV'].map(k => `<td><input name="${e.id}.${k}" inputmode="decimal" class="num" aria-label="${esc(e.name)} ${k}"></td>`).join('')}
      <td><input type="date" name="${e.id}.date" aria-label="${esc(e.name)} date"></td><td><input type="time" name="${e.id}.time" step="3600" aria-label="${esc(e.name)} time"></td><td class="num small calc">–</td></tr>
      <tr class="ck" data-ck="${e.id}"><td colspan="8"></td></tr>`).join('')}
    </tbody></table></div>
    <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px"><button type="button" class="btn" data-close>Cancel</button><button class="btn pri" id="mlsave">${icon('check')} Save month</button></div></form>`, (card, close) => {
    const form = $('#mlf', card);
    const fill = () => { const ym = form.ym.value; MAXEL.forEach(e => { const r = rowAt(e.id, ym) || {}; for (const k of ['A', 'MW', 'MVAr', 'kV', 'date', 'time']) form[`${e.id}.${k}`].value = r[k] ?? ''; }); MAXEL.forEach(e => live(e.id)); };
    const read = id => { const g = k => form[`${id}.${k}`].value.trim(); return { el: id, ym: form.ym.value, A: num(g('A')), MW: num(g('MW')), MVAr: num(g('MVAr')), kV: num(g('kV')), date: g('date'), time: g('time') }; };
    const live = id => { const r = read(id), e = EL[id], tr = $(`tr[data-el="${id}"] .calc`, card), ck = $(`tr[data-ck="${id}"] td`, card);
      tr.textContent = ok(r.MW) ? `${f(mvaOf(r), 1)} · ${f(loadPct(e, r))} %` : '–';
      const cs = ok(r.MW) || ok(r.A) ? checks(e, r, r.ym).filter(c => c.lv !== 'info') : []; ck.innerHTML = cs.map(c => `<div class="mlck ${c.lv}">${esc(c.t)}</div>`).join(''); ck.parentElement.hidden = !cs.length; };
    form.ym.onchange = fill; form.oninput = ev => { const n = ev.target.name || ''; if (n.includes('.')) live(n.split('.')[0]); };
    fill();
    form.onsubmit = async ev => { ev.preventDefault(); const items = MAXEL.map(e => read(e.id)).filter(r => ok(r.A) || ok(r.MW));
      if (!items.length) return toast('Enter at least one element.', 'warn');
      const b = $('#mlsave', card); b.disabled = true;
      try { const j = await api.run('saveMaxLoad', { items }); if (!j.ok) throw new Error(j.error); toast(`Saved ${items.length} element${items.length > 1 ? 's' : ''} for ${ymLong(form.ym.value)}.`, 'good'); close(); await reload(); location.hash = '#/maxload/' + form.ym.value; }
      catch (err) { toast(err.message, 'bad', 6000); b.disabled = false; } };
  });
}
function wire(main) {
  const en = $('#mlEnter', main); if (en) en.onclick = () => entryModal(location.hash.match(/maxload\/(\d{4}-\d{2})/)?.[1]);
  const im = $('#mlImp', main), fi = $('#mlFile', main);
  if (im) { im.onclick = () => fi.click(); fi.onchange = async () => {
    const file = fi.files[0]; fi.value = ''; if (!file) return;
    let res; try { res = await readWorkbook(file); } catch (err) { return toast('Could not read the workbook: ' + err.message, 'bad', 6000); }
    if (!res.rows.length) return toast('No element tabs with a "MAX LOADING DETAILS" table were found in this file.', 'bad', 6000);
    const ms = [...new Set(res.rows.map(r => r.ym))].sort();
    modal(`<h3>${icon('down')} Import the maximum-loading workbook</h3><p>${res.rows.length} monthly rows for ${res.found.length} of ${MAXEL.length} elements, ${ymLong(ms[0])} to ${ymLong(ms.at(-1))}.</p>
      <div class="scroll"><table class="tbl"><thead><tr><th class="l">Element</th><th class="l">Tab in the file</th><th>Months</th></tr></thead><tbody>${MAXEL.map(e => { const x = res.found.find(y => y.e === e); return `<tr><td class="l">${esc(e.name)}</td><td class="l">${x ? esc(x.sheet) : '<span class="status warn">not found</span>'}</td><td class="num">${x ? x.n : 0}</td></tr>`; }).join('')}</tbody></table></div>
      <p class="small muted">This replaces the register in the portal with the file. The All-time and FY tabs of the workbook are worked out again from these months, so they are not imported.</p>
      <div class="row" style="justify-content:flex-end;gap:8px"><button class="btn" data-close>Cancel</button><button class="btn pri" id="mlgo">${icon('check')} Replace and import</button></div>`, (card, close) => {
      $('#mlgo', card).onclick = async () => { const b = $('#mlgo', card); b.disabled = true; b.textContent = 'Importing…';
        try { const j = await api.run('saveMaxLoad', { items: res.rows, replace: true }); if (!j.ok) throw new Error(j.error); toast(`Imported ${res.rows.length} rows.`, 'good'); close(); await reload(); location.hash = '#/maxload/' + ms.at(-1); }
        catch (err) { toast(err.message, 'bad', 6000); b.disabled = false; b.textContent = 'Replace and import'; } };
    });
  }; }
}

// ---------- the report: PDF (A4) and Excel, in the improved MSETCL format ----------
function lineChart({ labels, series, w = 718, h = 220, unit = 'MW', refs = [] }) {
  const V = lv(); series = series.filter(se => !se.role || V[se.role]);
  const L = 46, R = 14, T = 26, B = 26, iw = w - L - R, ih = h - T - B, n = labels.length;
  const all = series.flatMap(s => s.v).concat(refs.map(r => r.v)).filter(ok), A = nice(Math.min(0, ...all), Math.max(1, ...all), 5);
  const xw = iw / Math.max(1, n), X = i => L + i * xw + xw / 2, y = v => T + ih * (1 - pct(v, A.lo, A.hi));
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" class="g">`;
  A.t.forEach(t => { s += `<line x1="${L}" x2="${L + iw}" y1="${y(t)}" y2="${y(t)}" stroke="${C.grid}"/>` + tx(L - 6, y(t) + 4, t.toFixed(0), 'text-anchor="end" class="tk"'); });
  s += tx(L - 6, 12, unit, 'text-anchor="end" class="ax"');
  refs.forEach(r => { s += `<line x1="${L}" x2="${L + iw}" y1="${y(r.v)}" y2="${y(r.v)}" stroke="${r.c || C.bad}" stroke-dasharray="5 4"/>` + tx(L + iw - 4, y(r.v) - 4, r.label, `text-anchor="end" class="rf" style="fill:${r.c || C.bad}"`); });
  series.forEach(se => {
    if (se.bar) { se.v.forEach((v, i) => { if (ok(v)) s += `<rect x="${(L + i * xw + xw * 0.18).toFixed(1)}" y="${y(v).toFixed(1)}" width="${(xw * 0.64).toFixed(1)}" height="${(y(Math.max(0, A.lo)) - y(v)).toFixed(1)}" rx="1.5" fill="${se.c}" opacity=".85"/>`; }); return; }
    s += curveSeries(se.v, { X, Y: y, base: y(Math.max(0, A.lo)), color: se.c, area: !!se.fill, dash: se.dash ? '5 3' : '' });
  });
  s += pointLabels(series.filter(se => !se.bar).map(se => ({ vals: se.v, Y: y, fmt: v => v.toFixed(0), color: series.length > 1 ? se.c : C.ink })), n, X, xw, T, T + ih);
  const ev = Math.max(1, Math.ceil(n / 14));
  labels.forEach((l, i) => { if (i % ev === 0 && (i === n - 1 || n - 1 - i >= ev * 0.7) || i === n - 1 && (n - 1) % ev >= ev * 0.7) s += tx(X(i), h - 8, l, 'text-anchor="middle" class="tk"'); });
  return `<div class="dlg">${series.map(se => `<span><i style="background:${se.c}"></i>${esc(se.name)}</span>`).join('')}</div>` + s + `<line x1="${L}" x2="${L + iw}" y1="${y(Math.max(0, A.lo))}" y2="${y(Math.max(0, A.lo))}" stroke="${C.mute}"/></svg>`;
}
const ML_CSS = `.dd .mlb{display:flex;align-items:center;gap:6px}.dd .mlb i{display:block;height:9px;border-radius:5px;background:${C.blue}}.dd .mlb.w i{background:${C.amb}}.dd .mlb.r i{background:${C.bad}}.dd .mlb span{font-weight:700}
.dd .mlb .tr{flex:1;height:9px;border-radius:5px;background:#EEF2F7;position:relative;overflow:hidden}.dd .mlb .tr::after{content:"";position:absolute;left:80%;top:0;bottom:0;width:1.5px;background:${C.ink2}}
.dd tr.grp td{background:#F1F5F9!important;font-weight:700;text-align:left;color:${C.ink};font-size:10.5px;letter-spacing:.05em;text-transform:uppercase}
.dd .mck{margin:0;padding-left:16px;font-size:11px;color:${C.ink2};display:grid;gap:3px}.dd .mck li.bad{color:${C.bad}}
.dd .mlp td{white-space:nowrap}.dd .mlp td small{display:inline;white-space:nowrap}
.dd td.pk{background:${C.goodL}!important;font-weight:700}.dd .up{color:${C.bad};font-weight:700}.dd .dn{color:${C.good};font-weight:700}`;
const sd = d => fmtDate(d).replace(/-20(\d\d)$/, '-$1');
function reportPages(ym) {
  const pages = [], s0 = set();
  const bar = p => ok(p) ? `<div class="mlb ${p > 100 ? 'r' : p > 80 ? 'w' : ''}"><div class="tr"><i style="width:${Math.min(100, p)}%"></i></div><span>${f(p)}%</span></div>` : '–';
  // page 1: all-time maximum and the financial years
  let grp = '';
  const { fys, rows: fr } = fyTable(), fyShow = fys.slice(-5);
  pages.push(`${header('Annexure A · maximum loading', 'All-time maximum loading', 'ICTs and lines', 'as recorded to ' + ymLong(months()[0]))}
    <table class="mlp"><thead><tr><th class="l">Line / ICT</th><th>Amp</th><th>MW</th><th>MVAr</th><th>kV</th><th>MVA</th><th>Date</th><th>Time</th><th style="width:118px">% loading</th><th>Avg MW</th><th>Load factor</th></tr></thead><tbody>
    ${MAXEL.map(e => { const r = peak(rowsOf(e.id)), au = r && auditAvg(e, r.ym), av = au ? au.mw : ok(r?.avg) && r.avg > 0 ? r.avg : null; const g = grp !== e.grp ? `<tr class="grp"><td colspan="11">${esc(e.grp)}</td></tr>` : ''; grp = e.grp;
      return g + `<tr><td class="l"><b>${esc(e.name)}</b></td><td><b>${f(r?.A)}</b></td><td>${f(r?.MW)}</td><td>${f(r?.MVAr, 1)}</td><td>${f(r?.kV)}</td><td>${f(mvaOf(r), 1)}</td><td>${r?.date ? sd(r.date) : '–'}</td><td>${esc(r?.time || '–')}</td><td>${bar(loadPct(e, r))}</td><td>${f(av, 1)}</td><td>${av && r?.MW ? f(100 * av / r.MW) + '%' : '–'}</td></tr>`; }).join('')}
    </tbody></table>
    <h2>Financial-year maximum (April to March) · MW, with amps</h2>
    <table class="mlp"><thead><tr><th class="l">Element</th>${fyShow.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>
    ${fr.map(({ e, cells }) => { const c = cells.slice(-fyShow.length); return `<tr><td class="l"><b>${esc(e.name)}</b></td>${c.map((r, i) => { const pv = c[i - 1], up = r && pv && ok(r.MW) && ok(pv.MW) ? r.MW - pv.MW : null; return `<td>${r ? `<b>${f(r.MW)}</b> <small>${f(r.A)} A · ${MON[+r.ym.slice(5) - 1]}${ok(up) ? ` · <span class="${up > 0 ? 'up' : 'dn'}">${up > 0 ? '▲' : '▼'}${f(Math.abs(up))}</span>` : ''}</small>` : '–'}</td>`; }).join('')}</tr>`; }).join('')}
    </tbody></table>
    <p class="cap" style="margin-top:8px">% loading: ICTs on MVA against ${s0.ict} MVA; 400 kV lines on amps against ${s0.a400} A; 220 kV lines against ${s0.a220} A. The bar's tick marks 80 %. Average MW is that month's energy-audit average (both directions ÷ hours). Load factor = average ÷ maximum. ▲ ▼ change from the year before.</p>`);
  // page 2: the month, with the checks
  grp = '';
  const mr = MAXEL.map(e => { const r = rowAt(e.id, ym); return { e, r, au: auditAvg(e, ym), cs: checks(e, r, ym) }; });
  pages.push(`${header('Maximum loading · month', ymLong(ym), 'Checked against', 'the energy audit')}
    <table class="mlp"><thead><tr><th class="l">Line / ICT</th><th>Amp</th><th>MW</th><th>MVAr</th><th>kV</th><th>MVA</th><th>Date</th><th>Time</th><th style="width:118px">% loading</th><th>Avg MW</th><th>Load factor</th></tr></thead><tbody>
    ${mr.map(({ e, r, au }) => { const g = grp !== e.grp ? `<tr class="grp"><td colspan="11">${esc(e.grp)}</td></tr>` : ''; grp = e.grp;
      return g + `<tr><td class="l"><b>${esc(e.name)}</b></td><td><b>${f(r?.A)}</b></td><td>${f(r?.MW)}</td><td>${f(r?.MVAr, 1)}</td><td>${f(r?.kV)}</td><td>${f(mvaOf(r), 1)}</td><td>${r?.date ? sd(r.date) : '–'}</td><td>${esc(r?.time || '–')}</td><td>${bar(loadPct(e, r))}</td><td>${au ? f(au.mw, 1) : '–'}</td><td>${au && r?.MW ? f(100 * au.mw / r.MW) + '%' : '–'}</td></tr>`; }).join('')}
    </tbody></table>
    <h2>Checks</h2>${mr.some(x => x.cs.length) ? `<ul class="mck">${mr.flatMap(x => x.cs.map(c => `<li class="${c.lv}"><b>${esc(x.e.name)}:</b> ${esc(c.t)}</li>`)).join('')}</ul>` : '<p class="say">Every entry agrees with its rating, its voltage and current, and the energy audit.</p>'}
    <h2>Loading on rating · ${ymLong(ym)}</h2><div class="box">${pairBars(mr.map(x => { const R = rating(x.e), capMW = x.e.kind === 'ict' ? R.v : SQ3 * x.e.kv * R.v / 1000 * s0.pf; return { e: x.e, rp: loadPct(x.e, x.r), mp: x.au ? 100 * x.au.mw / capMW : null }; }))}<div class="dlg">${lv().max ? `<span><i style="background:${C.blue}"></i>% of rating at the maximum</span>` : ''}${lv().avg ? `<span><i style="background:${C.teal}"></i>average as % of rating (energy audit)</span>` : ''}<span><i style="background:${C.amb}"></i>above 80 %</span></div></div>`);
  // one page per element: the rising trend
  for (const e of MAXEL) {
    const rows = rowsOf(e.id); if (!rows.length) continue;
    const R = rating(e), capMW = e.kind === 'ict' ? R.v : SQ3 * e.kv * R.v / 1000 * s0.pf, labels = rows.map(r => ymL(r.ym).replace(/ 20(\d\d)$/, " '$1")), all = peak(rows);
    const avg = rows.map(r => auditAvg(e, r.ym)?.mw ?? (ok(r.avg) && r.avg > 0 ? r.avg : null)), recent = [...rows].reverse().slice(0, 14);
    pages.push(`${header('Annexure B · rising trend of loading', e.name, `${f(all.MW)} MW`, `all-time max · ${f(all.A)} A · ${all.date ? fmtDate(all.date) : ymL(all.ym)}`)}
      <h2>Maximum ${e.kind === 'ict' ? 'MVA' : 'MW'} and average load</h2><div class="box">${lineChart({ labels, series: [{ name: e.kind === 'ict' ? 'Maximum MVA' : 'Maximum MW', v: rows.map(r => e.kind === 'ict' ? mvaOf(r) : r.MW), c: C.blue, fill: true, role: 'max' }, { name: 'Average MW (energy audit)', v: avg, c: C.amb, role: 'avg' }], unit: e.kind === 'ict' ? 'MVA' : 'MW', refs: [{ v: capMW * 0.8, label: `80 % of rating`, c: C.amb }], h: 210 })}</div>
      <h2>Amp, MW and MVAr at the maximum</h2><div class="box">${lineChart({ labels, series: [{ name: 'Amp', v: rows.map(r => r.A), c: C.vio }, { name: 'MW', v: rows.map(r => r.MW), c: C.teal }, { name: 'MVAr', v: rows.map(r => r.MVAr), c: C.amb, dash: true }], unit: 'A · MW', refs: e.kind === 'ict' ? [] : [{ v: R.v * 0.8, label: `80 % of ${R.v} A`, c: C.amb }], h: 190 })}</div>
      <h2>Last ${recent.length} months</h2>
      <table class="mlp"><thead><tr><th class="l">Month</th><th>Amp</th><th>MW</th><th>MVAr</th><th>kV</th><th>MVA</th><th>Date</th><th>Time</th><th>% load</th><th>Avg MW</th><th>LF</th></tr></thead><tbody>
      ${recent.map(r => { const a = auditAvg(e, r.ym)?.mw ?? (ok(r.avg) && r.avg > 0 ? r.avg : null); return `<tr><td class="l ${r === all ? 'pk' : ''}"><b>${ymLong(r.ym)}</b></td><td class="${r === all ? 'pk' : ''}"><b>${f(r.A)}</b></td><td>${f(r.MW)}</td><td>${f(r.MVAr, 1)}</td><td>${f(r.kV)}</td><td>${f(mvaOf(r), 1)}</td><td>${r.date ? sd(r.date) : '–'}</td><td>${esc(r.time || '–')}</td><td>${f(loadPct(e, r))}%</td><td>${f(a, 1)}</td><td>${a && r.MW ? f(100 * a / r.MW) + '%' : '–'}</td></tr>`; }).join('')}
      </tbody></table>`);
  }
  return pages.map((p, i) => `<div class="pg">${p}${foot('Maximum loading · 400 kV Karjat', i + 1, pages.length)}</div>`).join('');
}
function reportXLSX(ym) {
  const H = t => ({ v: t, s: 2 });
  const head = [H('Name of line / ICT'), H('Month'), H('Amp'), H('MW'), H('MVAr'), H('kV'), H('MVA'), H('Date'), H('Time'), H('% loading'), H('Average MW (energy audit)'), H('Load factor %')];
  const line = (e, r, name = e.name) => { const a = r && auditAvg(e, r.ym)?.mw; return [name, r ? ymLong(r.ym) : '', { v: r?.A, s: 5 }, { v: r?.MW, s: 5 }, { v: r?.MVAr, s: 4 }, { v: r?.kV, s: 5 }, { v: mvaOf(r), s: 4 }, r?.date || '', r?.time || '', { v: loadPct(e, r), s: 4 }, { v: a ?? null, s: 4 }, { v: a && r?.MW ? 100 * a / r.MW : null, s: 4 }]; };
  const W = [36, 14, 9, 9, 9, 8, 10, 12, 8, 11, 14, 12];
  const { fys, rows: fr } = fyTable();
  const sheets = [
    { name: 'All-Time Max', widths: W, rows: [[{ v: '400 kV Karjat substation — all-time maximum loading', s: 1 }], [], head, ...MAXEL.map(e => line(e, peak(rowsOf(e.id))))] },
    { name: 'FY Max', widths: [36, ...fys.map(() => 14)], rows: [[{ v: 'Financial-year maximum (April–March) · MW', s: 1 }], [], [H('Element'), ...fys.map(H)], ...fr.map(({ e, cells }) => [e.name, ...cells.map(r => ({ v: r?.MW ?? null, s: 5 }))])] },
    { name: ymL(ym), widths: W, rows: [[{ v: `Maximum loading · ${ymLong(ym)}`, s: 1 }], [], head, ...MAXEL.map(e => line(e, rowAt(e.id, ym))), [], [{ v: 'Checks', s: 6 }], ...MAXEL.flatMap(e => checks(e, rowAt(e.id, ym), ym).map(c => [e.name, c.t]))] },
    ...MAXEL.filter(e => rowsOf(e.id).length).map(e => ({ name: e.name, widths: W, rows: [[{ v: `Rising trend of ${e.name} loading`, s: 1 }], [], head, ...[...rowsOf(e.id)].reverse().map(r => line(e, r, ymLong(r.ym)))] })),
  ];
  return xlsx(sheets);
}
function reportView(main, ym, ms, head, actions, tabs) {
  docStyle(); if (!document.getElementById('mlcss')) { const st = document.createElement('style'); st.id = 'mlcss'; st.textContent = ML_CSS; document.head.append(st); }
  main.innerHTML = head('The register as a report: all-time and yearly maximum, the month with its checks, and each element\'s trend', actions) + tabs +
  `<section class="card dlbar"><label class="f">Month<select id="mlrm">${ms.map(m => `<option value="${m}" ${m === ym ? 'selected' : ''}>${ymLong(m)}</option>`).join('')}</select></label><div class="f lvf"><span>Loading shown</span>${lvToggle('Loading shown in the report')}</div><span class="sp"></span>
    <button class="btn pri" id="mlpdf">${icon('print')}<span>PDF</span></button><button class="btn" id="mlx">${icon('report')}<span>Excel</span></button></section>
   <div class="dlprev"><div class="dd" id="dlpaper">${reportPages(ym)}</div></div>`;
  const name = `Maximum-loading-${ym}`;
  $('#mlrm').onchange = ev => location.hash = '#/maxload/report/' + ev.target.value;
  $('#mlpdf').onclick = async () => { const b = $('#mlpdf'), lab = b.innerHTML; b.disabled = true; b.innerHTML = '<span>Making PDF…</span>';
    try { saveFile(await pdfOf(name), name + '.pdf'); toast('PDF saved.', 'good'); } catch (err) { toast('Could not make the PDF: ' + err.message, 'bad', 6000); } finally { b.disabled = false; b.innerHTML = lab; } };
  $('#mlx').onclick = async () => { saveFile(await reportXLSX(ym), name + '.xlsx'); toast('Excel file saved.', 'good'); };
  bindLv(main);
  fitPaper();
}
document.addEventListener('kea:lv', () => { const p = document.getElementById('dlpaper'), m = document.getElementById('mlrm'); if (p && m && location.hash.startsWith('#/maxload/report')) { p.innerHTML = reportPages(m.value); fitPaper(); } });
addEventListener('resize', () => { if (location.hash.startsWith('#/maxload/report')) fitPaper(); });
