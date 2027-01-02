// Review queue, monthly report, interruptions register, outage planning, admin.
import { api, store, journal, account } from './api.js';
import { fmt, fmtDate, fmtDT, addDays, iso, DEFAULTS } from './engine.js';
import { CHANNELS, BAYS, AUDIT_BAYS, BALANCES, INTERRUPTION_TYPES } from './channels.js';
import { $, $$, esc, icon, toast, modal, download, sparkline } from './ui.js';
import { S, isStaff, isAdmin, today } from './state.js';
import { top, reload, route, repSeg, chkSeg, valueQueries } from './app.js';
import { loadReport, fillReport, sheetHTML, reportXLSX, sheetsPDF, TAB_ORDER, TAB_LABEL, monthName, VIEW, saveView } from './report.js';
import { assessHtml, assessWire, monthSums } from './assess-ui.js';
import { sapHtml, sapWire } from './sap-ui.js';
import { saveFile } from './pdf.js';
import { sldPrintHTML, sldAll } from './sldprint.js';
import { lvToggle, bindLv } from './lv.js';
import { epmUsersPanel } from './accounts.js';

const bayName = b => BAYS.find(x => x.bay === b)?.name || b;
const status = s => `<span class="status ${s === 'Open' || s === 'Requested' ? 'warn' : s === 'Accepted' || s === 'Approved' || s === 'Completed' ? 'good' : s === 'Rejected' ? 'bad' : 'info'}">${esc(s)}</span>`;
const when = t => t ? fmtDT(t) : '';

// a strip of figures at the top of a page (shared look with the report cards hub)
const strip = items => `<div class="hstrip">${items.filter(Boolean).map(([lab, v, ft, cls = '', href]) => `<${href ? `a href="${href}"` : 'div'} class="hs"><span class="lab">${lab}</span><b class="${cls}">${v}</b><span class="ft">${ft || ''}</span></${href ? 'a' : 'div'}>`).join('')}</div>`;
const dayList = (end, n) => Array.from({ length: n }, (_, i) => addDays(end, i - n + 1));

// ---------- review ----------
/** The values that do not fit, each with the reason and the place to correct it. */
function askHtml() {
  const Q = valueQueries(), nb = Q.filter(q => q.lv === 'bad').length, MAX = 12;
  const line = q => `<div class="mr-ck ${q.lv}"><div class="mr-ckh"><span class="status ${q.lv}">${q.lv === 'bad' ? 'Correct' : 'Look at'}</span><b>${esc(q.name)}</b><span class="muted">${q.kind === 'max' ? `${q.min ? 'Minimum' : q.max ? 'Maximum' : 'Maximum and minimum'}, ${monthName(...q.ym.split('-').map(Number)).replace(' - ', ' ')}` : q.dates.length > 1 ? `${fmtDate(q.dates[0])} to ${fmtDate(q.dates.at(-1))}` : fmtDate(q.dates[0])}</span></div>
    ${q.t.split('\n').map(t => `<div class="mr-ckt">${esc(t)}</div>`).join('')}<div class="row" style="margin-top:8px"><a class="btn sm" href="${q.kind === 'max' ? '#/maxsheet/m/' + q.ym : '#/entry/' + q.dates[0]}">${icon('edit')} Open</a>${isAdmin() ? `<button class="btn ghost sm" data-okq="${esc(q.key)}">${icon('check')} Value is right</button>` : ''}</div></div>`;
  return `<section class="card" id="askList" style="margin-bottom:16px"><h3>${icon('alert')} Values to check <span class="status ${nb ? 'bad' : Q.length ? 'warn' : 'good'}">${Q.length || 'none'}</span></h3>
    <p class="muted" style="margin:0 0 12px">Readings of the last 62 days and the maximum and minimum of the last three months, from the portal, the form, the sheet or an upload. Nothing is changed by itself.</p>
    ${Q.length ? Q.slice(0, MAX).map(line).join('') + (Q.length > MAX ? `<details><summary class="btn sm">Show the other ${Q.length - MAX}</summary><div style="margin-top:10px">${Q.slice(MAX).map(line).join('')}</div></details>` : '') : '<div class="empty">Every value fits.</div>'}</section>`;
}
export function reviewPage(main) {
  const a = S.audit, open = S.flags.filter(f => f.Status === 'Open'), done = S.flags.filter(f => f.Status !== 'Open').slice(-30).reverse();
  const days = a.dates.slice(-90).map(d => a.day(d)).filter(x => x && (x.bal.SS.loss == null || Math.abs(x.bal.SS.loss) >= a.s.ignoreBelow)).reverse();
  const flagRow = f => `<tr><td>${esc(fmtDate(String(f.Date).slice(0, 10)))}</td><td>${esc(f.Channel)}</td><td class="r num">${fmt(+f.Value, 2)}</td><td class="small">${esc(f.Check)}</td><td class="small">${esc(f.Reason)}<div class="muted">${esc(f.User)} · ${when(f.Time)}</div></td><td>${status(f.Status)}</td>
    <td>${f.Status === 'Open' && isStaff() ? `<div class="row"><button class="btn sm" data-fl="${f._row}" data-s="Accepted">${icon('check')} Accept</button><button class="btn sm" data-fl="${f._row}" data-s="Rejected">${icon('x')} Reject</button></div>` : `<a class="btn ghost sm" href="#/entry/${String(f.Date).slice(0, 10)}">Open</a>`}</td></tr>`;
  const last = a.dates.at(-1) || today(), span = dayList(last, 90), inBand = span.filter(d => { const x = a.has(d) && a.day(d); return x && x.bal.SS.loss != null && Math.abs(x.bal.SS.loss) < a.s.ignoreBelow; }).length;
  const entered = span.filter(d => a.has(d)).length;
  const lc = l => l == null ? 'miss' : Math.abs(l) < a.s.ignoreBelow ? 'good' : Math.abs(l) < a.s.alertAbove ? 'warn' : 'bad';
  const ymOf = d => d.slice(0, 7), shiftYm = (ym, n) => { const [y, m] = ym.split('-').map(Number), t = new Date(y, m - 1 + n, 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`; };
  const monthCal = ym => {
    const [y, m] = ym.split('-').map(Number), n = new Date(y, m, 0).getDate(), pad = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    let h = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="h">${d}</div>`).join('') + '<div></div>'.repeat(pad), out = 0, got = 0;
    for (let k = 1; k <= n; k++) {
      const d = `${ym}-${String(k).padStart(2, '0')}`, fut = d > last, x = !fut && a.has(d) ? a.day(d) : null, l = x ? x.bal.SS.loss : null;
      if (x) { got++; if (lc(l) === 'bad' || lc(l) === 'miss') out++; }
      h += fut ? `<span class="d fut">${k}</span>` : `<a class="d ${x ? lc(l) : 'miss'}${d === (S.sel && a.has(S.sel) ? S.sel : last) ? ' sel' : ''}" href="#/entry/${d}" title="${fmtDate(d)} · ${x ? (l == null ? 'no balance' : l.toFixed(2) + ' %') : 'not entered'}" aria-label="${fmtDate(d)}, ${x ? (l == null ? 'no balance' : 'loss ' + l.toFixed(2) + ' %') : 'not entered'}"><b>${k}</b>${x && l != null ? `<small>${Math.abs(l) >= 100 ? (l > 0 ? '>99' : '<\u221299') : Math.abs(l) >= 10 ? l.toFixed(1) : l.toFixed(2)}</small>` : ''}</a>`;
    }
    return `<div class="mo"><div class="mh"><b>${monthName(y, m)}</b><span class="small muted">${got} entered${out ? ` · <span class="bad-t">${out} outside</span>` : ''}</span></div><div class="cal rv-cal">${h}</div></div>`;
  };
  const lastYm = ymOf(last), mons = [shiftYm(lastYm, -2), shiftYm(lastYm, -1), lastYm];
  const selD = S.sel && a.has(S.sel) ? S.sel : last, sx = a.has(selD) ? a.day(selD) : null, sl = sx ? sx.bal.SS.loss : null;
  const outN = mons.reduce((n, ym) => n + a.dates.filter(d => d.startsWith(ym)).map(d => a.day(d)).filter(x => x && ['bad', 'miss'].includes(lc(x.bal.SS.loss))).length, 0);
  const calOpen = sessionStorage.getItem('kea.rvcal') === '1';
  const heat = `<details class="card rv-det" id="rvcal" style="margin-bottom:16px" ${calOpen ? 'open' : ''}><summary>
      <span class="rv-sel ${sx ? lc(sl) : 'miss'}">${icon('cal')}<b>${fmtDate(selD)}</b><span class="muted">${new Date(selD + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short' })}</span></span>
      <span class="rv-sum">Substation loss <b class="num">${sl == null ? '–' : sl.toFixed(2) + ' %'}</b>${outN ? ` · <span class="bad-t">${outN} day${outN > 1 ? 's' : ''} outside</span> in 3 months` : ' · all days in the band'}</span>
      <span class="sp"></span><a class="btn sm" href="#/entry/${selD}" data-open>Open day</a><span class="rv-tg small"><span class="o">Show calendar</span><span class="c">Hide calendar</span> ▾</span></summary>
    <div class="rv-cals">${mons.map(monthCal).join('')}</div>
    <div class="calkey small muted"><span><i class="hc g"></i>under ${a.s.ignoreBelow} %</span><span><i class="hc w"></i>${a.s.ignoreBelow}–${a.s.alertAbove} %</span><span><i class="hc b"></i>${a.s.alertAbove} % or more</span><span><i class="hc na"></i>not entered</span></div></details>`;
  main.innerHTML = top('Reading check', 'Review: readings saved with a reason, and days outside the band') + chkSeg('review') +
  strip([['Waiting for review', open.length, open.length ? 'an engineer decides' : 'nothing waiting'], ['Days outside the band', days.length, 'last 90 days', days.length ? 'warn-t' : ''], ['Days in the band', inBand, `of ${entered} entered`], ['Reviewed', S.flags.length - open.length, 'all time']]) + heat +
  askHtml() + `<section class="card" style="margin-bottom:16px"><h3>${icon('review')} Waiting for review <span class="status warn">${open.length}</span><span class="sp"></span><span class="small muted">${isStaff() ? 'Accept keeps the value. Reject: open the date and correct it.' : 'An engineer reviews these.'}</span>${isStaff() && open.length > 1 ? `<button class="btn pri sm" id="accAll" style="margin-left:10px">${icon('check')} Accept all ${open.length}</button>` : ''}</h3>
   ${open.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Date</th><th>Reading</th><th class="r">Value</th><th>Check</th><th>Reason</th><th>Status</th><th></th></tr></thead><tbody>${open.map(flagRow).join('')}</tbody></table></div>` : '<div class="empty">Nothing waiting. Calm waters.</div>'}</section>
  <section class="card" style="margin-bottom:16px"><h3>${icon('alert')} Days outside ±${a.s.ignoreBelow} % · last 90 days <span class="sp"></span><span class="small muted">days under ${a.s.ignoreBelow} % are not listed</span></h3>
   <div class="scroll"><table class="tbl"><thead><tr><th>Date</th><th class="r">Substation</th><th class="r">400 kV bus</th><th class="r">220 kV bus</th><th class="r">Loading</th><th>Assistant</th></tr></thead><tbody>
   ${days.map(x => `<tr><td><a href="#/entry/${x.date}">${fmtDate(x.date)}</a></td><td class="r num">${x.bal.SS.loss == null ? '–' : x.bal.SS.loss.toFixed(2) + ' %'}</td><td class="r num">${x.bal.B4.loss == null ? '–' : x.bal.B4.loss.toFixed(2) + ' %'}</td><td class="r num">${x.bal.B2.loss == null ? '–' : x.bal.B2.loss.toFixed(2) + ' %'}</td><td class="r num">${x.loadMW.toFixed(0)} MW</td><td class="small">${esc(a.explain(x.date))}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Every day is within the band.</td></tr>'}</tbody></table></div></section>
  ${done.length ? `<section class="card"><h3>${icon('check')} Reviewed</h3><div class="scroll"><table class="tbl"><tbody>${done.map(flagRow).join('')}</tbody></table></div></section>` : ''}`;
  const rc = $('#rvcal'); if (rc) rc.ontoggle = () => sessionStorage.setItem('kea.rvcal', rc.open ? '1' : '0');
  main.onclick = async e => {
    const all = e.target.closest('#accAll');
    if (all) { if (!confirm(`Accept all ${open.length} readings waiting for review? Each keeps its value as entered.`)) return; all.disabled = true; all.textContent = 'Accepting…';
      try { const j = await api.run('resolveFlags', { rows: open.map(f => +f._row), status: 'Accepted' }); if (j && j.ok === false) throw new Error(j.error); toast(`Accepted ${open.length} readings.`, 'good'); await reload(); route(); } catch (err) { toast(err.message, 'bad'); all.disabled = false; } return; }
    const okb = e.target.closest('[data-okq]');
    if (okb) { if (!confirm('Keep this value as it is and stop asking about it? It is asked again if the value changes.')) return; okb.disabled = true;
      try { const j = await api.run('saveSettings', { settings: { [okb.dataset.okq]: JSON.stringify({ by: S.user.name, on: today() }) } }); if (j && j.ok === false) throw new Error(j.error); toast('Marked as right.', 'good'); await reload(); route(); } catch (err) { toast(err.message, 'bad'); okb.disabled = false; } return; }
    const b = e.target.closest('[data-fl]'); if (!b) return;
    b.disabled = true;
    try { await api.run('resolveFlag', { row: +b.dataset.fl, status: b.dataset.s }); toast(`Marked ${b.dataset.s.toLowerCase()}.`, 'good'); await reload(); route(); } catch (err) { toast(err.message, 'bad'); b.disabled = false; }
  };
}

const PHONE = () => matchMedia('(max-width: 760px)').matches;
// ---------- monthly report: the workbook's five report tabs ----------
const SLD = 'SLD'; let REDRAW = null;
document.addEventListener('kea:lv', () => { if (location.hash.startsWith('#/report')) REDRAW?.(); });
export async function reportPage(main, ym, tab) {
  const a = S.audit, months = [];
  for (const d of a.dates) { const m = d.slice(0, 7); if (!months.includes(m)) months.push(m); }
  const ok = months.filter(m => { const [y, mo] = m.split('-').map(Number); return a.month(y, mo); }).reverse();
  ym = ym && ok.includes(ym) ? ym : ok[0];
  if (!ym) { main.innerHTML = top('Monthly energy audit') + '<div class="card empty">A month needs readings on its last day and on the last day of the month before.</div>'; return; }
  const [y, m] = ym.split('-').map(Number);
  main.innerHTML = top('Monthly energy audit', 'Loading the report…') + '<div class="card"><div class="skeleton" style="height:420px"></div></div>';
  let rep; try { rep = await loadReport(); } catch (e) { main.innerHTML = top('Monthly energy audit') + `<div class="card empty">${esc(e.message)}</div>`; return; }
  let meters = S.settings?.meters; try { if (typeof meters === 'string') meters = JSON.parse(meters); } catch { meters = null; }
  const F = fillReport(rep.layout, a, y, m, { preparedBy: S.settings?.preparedBy || S.user?.name || '', meters: meters || {} }), r = F.r;
  const TABS = [...TAB_ORDER, SLD], T = TABS.includes(tab) ? tab : (TABS.includes(localStorage.getItem('kea.reptab')) ? localStorage.getItem('kea.reptab') : TAB_ORDER[0]);
  const sldFull = () => localStorage.getItem('kea.sldpdf') !== '0';
  main.innerHTML = top('Monthly energy audit', `${F.label} · readings of ${fmtDate(r.start)} and ${fmtDate(r.end)}`, `<select id="ym" aria-label="Month">${ok.map(x => `<option ${x === ym ? 'selected' : ''} value="${x}">${monthName(+x.slice(0, 4), +x.slice(5))}</option>`).join('')}</select>
    <button class="btn sm" id="xls">${icon('down')} Excel</button><button class="btn sm" id="pdf">${icon('print')} PDF, all tabs</button>`) + repSeg('report') +
  `<section class="card rep-head"><div class="rchips">${(() => { const dd = a.dates.filter(d => d > r.start && d <= r.end).map(d => a.day(d)).filter(x => x && x.full && Number.isFinite(x.loadMW)), pk = dd.reduce((p, q) => !p || q.loadMW > p.loadMW ? q : p, null);
    const lf = pk && pk.loadMW > 0 ? 100 * r.loadMW / pk.loadMW : null, ch = (lab, v, sub = '') => `<span class="rchip"><small>${lab}</small><b class="num">${v}</b>${sub ? `<small>${sub}</small>` : ''}</span>`;
    return ch('Energy in', r.bal.SS.I.toFixed(3) + ' MU') + ch('Energy out', r.bal.SS.E.toFixed(3) + ' MU') + ch('Through the ICTs', r.ict.E.toFixed(3) + ' MU') + ch('Average loading', r.loadMW.toFixed(0) + ' MW') + (pk ? ch('Peak day', pk.loadMW.toFixed(0) + ' MW', fmtDate(pk.date)) : '') + (lf != null ? ch('Load factor', lf.toFixed(0) + ' %') : ''); })()}</div>
    ${F.notes.length ? `<div class="small muted" style="margin-top:10px">${F.notes.map(esc).join('<br>')}</div>` : ''}</section>
  ${assessHtml(ym, monthSums(r))}${sapHtml()}
  <div class="rep-tabs" role="tablist">${TABS.map(n => `<button role="tab" aria-selected="${n === T}" data-t="${esc(n)}">${esc(TAB_LABEL[n] || n)}</button>`).join('')}<span class="sp"></span>
    <div class="vopts" id="vopts"><span data-on="sld">${lvToggle('Loading shown on the diagram')}</span><button class="tg" data-sldall data-on="sld" aria-pressed="${sldAll()}" title="Print the all-time maximum too">All-time max</button><button class="tg" data-sldpdf data-on="sld" aria-pressed="${sldFull()}" title="Add this page at the end of PDF, all tabs">${icon('print')} In the full PDF</button><button class="tg" data-v="spare" data-on="main" aria-pressed="${VIEW.spare}">${icon('eye')} Spare bays</button><button class="tg" data-v="meter" data-on="main" aria-pressed="${VIEW.meter}">${icon('eye')} Meter info</button></div>
    <div class="seg" aria-label="Zoom"><button data-z="fit" aria-selected="${!PHONE()}">Fit</button><button data-z="1" aria-selected="${PHONE()}">100 %</button></div><button class="btn ghost sm" id="pone">${icon('print')} This tab</button></div>
  <section class="paper-wrap"><div class="paper" id="paper"></div></section>
  `;
  // on a phone the sheet opens at full size and scrolls sideways; fitting a whole A4 sheet makes it unreadable
  let zoom = PHONE() ? '1' : 'fit', cur = T;
  // the sheet is scaled with a transform (not CSS zoom), so thin and dotted lines stay as fine as in the PDF
  const fit = () => { const p = $('#paper'), t = p && p.firstElementChild; if (!t) return;
    const w = t.offsetWidth, h = t.offsetHeight, avail = p.parentElement.clientWidth - 32, z = zoom === 'fit' ? Math.min(1.6, avail / (w + 40)) : 1;
    t.style.transformOrigin = '0 0'; t.style.transform = `scale(${z})`; p.style.width = `${Math.ceil(w * z) + 40}px`; p.style.height = `${Math.ceil(h * z) + 36}px`; };
  const show = n => {
    cur = n; localStorage.setItem('kea.reptab', n);
    $$('.rep-tabs [data-t]').forEach(b => b.setAttribute('aria-selected', b.dataset.t === n));
    const s = n === SLD ? { html: sldPrintHTML(ym), width: 1400 } : sheetHTML(rep.layout, n, F.vals[n]), p = $('#paper');
    const on = n === SLD ? 'sld' : n === 'Monthly Overview' ? 'ov' : rep.layout.sheets.find(x => x.name === n)?.opts ? 'main' : '';
    $$('#vopts [data-on]').forEach(b => { b.hidden = b.dataset.on !== on; }); $('#vopts').hidden = !on;
    p.innerHTML = s.html; p.dataset.w = s.width; p.classList.remove('in'); void p.offsetWidth; p.classList.add('in');
    fit();
  };
  const printSet = async names => {
    const b = names.length > 1 ? $('#pdf') : $('#pone'), lab = b.innerHTML; b.disabled = true; b.innerHTML = '<span>Making PDF…</span>';
    try { const all = names.length > 1, sld = all ? sldFull() : names[0] === SLD; names = names.filter(n => n !== SLD);
      const blob = await sheetsPDF(rep.layout, names, F.vals, `Energy Audit ${F.label} - 400kV Karjat`, VIEW, sld ? [sldPrintHTML(ym)] : []); if (sld) names.push(SLD); saveFile(blob, `Energy Audit ${monthName(y, m)}${all ? '' : ' - ' + (TAB_LABEL[names[0]] || names[0])} - 400kV Karjat.pdf`); toast(`PDF saved: ${names.length} page${names.length > 1 ? 's' : ''}, one tab per page.`, 'good'); }
    catch (err) { toast('Could not make the PDF: ' + err.message, 'bad', 6000); }
    finally { b.disabled = false; b.innerHTML = lab; }
  };
  show(T); bindLv(main);
  REDRAW = () => { if (cur === SLD && $('#paper')) show(SLD); };
  window.onresize = fit;
  main.onclick = e => {
    const t = e.target.closest('[data-t]'); if (t) return show(t.dataset.t);
    const v = e.target.closest('[data-v]'); if (v) { VIEW[v.dataset.v] = !VIEW[v.dataset.v]; saveView(); v.setAttribute('aria-pressed', VIEW[v.dataset.v]); return show(cur); }
    const at = e.target.closest('[data-sldall]'); if (at) { const on = !sldAll(); localStorage.setItem('kea.sldall', on ? '1' : '0'); at.setAttribute('aria-pressed', on); return show(SLD); }
    const q = e.target.closest('[data-sldpdf]'); if (q) { const on = !sldFull(); localStorage.setItem('kea.sldpdf', on ? '1' : '0'); q.setAttribute('aria-pressed', on); return; }
    const z = e.target.closest('[data-z]'); if (z) { zoom = z.dataset.z; $$('[data-z]').forEach(b => b.setAttribute('aria-selected', b === z)); fit(); }
  };
  assessWire(() => { const y0 = scrollY; reportPage(main, ym, cur).then(() => scrollTo(0, y0)); }); sapWire(r, ok);
  $('#ym').onchange = e => location.hash = '#/report/' + e.target.value;
  $('#pdf').onclick = () => printSet(TAB_ORDER);
  $('#pone').onclick = () => printSet([cur]);
  $('#xls').onclick = async () => {
    try {
      const blob = await reportXLSX(rep, F), u = URL.createObjectURL(blob), l = document.createElement('a');
      l.href = u; l.download = `Energy Audit ${monthName(y, m)} - 400kV Karjat.xlsx`; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
      toast('Excel ready: the five report tabs, laid out as your workbook, with formulas.', 'good');
    } catch (err) { toast('Could not make the Excel file: ' + err.message, 'bad'); }
  };
}

// ---------- interruptions ----------
export function intrPage(main, ym) {
  const months = [...new Set(S.intrRows.map(r => String(r.Date).slice(0, 7)))].sort().reverse();
  const rows = S.intrRows.filter(r => !ym || String(r.Date).startsWith(ym)).sort((p, q) => String(q.Date).localeCompare(String(p.Date)));
  const a = S.audit;
  // every bay's last 90 days from the register the energy audit uses
  const last = a.dates.at(-1) || today(), span = dayList(last, 90), bays = AUDIT_BAYS;
  const recs = S.intrRows.filter(r => String(r.Date).slice(0, 10) >= span[0]);
  const hrs = rows.reduce((t, r) => t + (+r['Hours out'] || 0), 0);
  const per = bays.map(b => { const mine = recs.filter(r => r.Bay === b.bay); return { b, n: mine.length, h: mine.reduce((t, r) => t + (+r['Hours out'] || 0), 0), days: new Set(mine.map(r => String(r.Date).slice(0, 10))) }; });
  const most = per.slice().sort((p, q) => q.n - p.n || q.h - p.h)[0], trips = rows.filter(r => /trip/i.test(r.Type)).length;
  const grid = `<section class="card"><h3>${icon('flash')} Each bay · last 90 days<span class="sp"></span><span class="small muted">a mark is a day with an interruption</span></h3><div class="bayrec">${per.map(({ b, n, h, days }) =>
    `<div class="br"><div class="br-n"><b>${esc(b.name)}</b><small>${b.volt} kV</small></div><div class="br-s">${span.map(d => `<i class="${days.has(d) ? 'on' : ''}" title="${fmtDate(d)}"></i>`).join('')}</div><div class="br-v">${n ? `<b>${n}</b> · ${h.toFixed(1)} h` : '<span class="muted">clear</span>'}</div></div>`).join('')}</div></section>`;
  main.innerHTML = top('Interruptions', 'Outages, trippings and other interruptions, by bay', `<select id="im"><option value="">All months</option>${months.map(m => `<option ${m === ym ? 'selected' : ''}>${m}</option>`).join('')}</select><button class="btn pri sm" id="add">${icon('plus')} Record</button>`) +
  strip([['Recorded', rows.length, ym ? ym : 'all months'], ['Hours out', hrs.toFixed(1), 'total'], ['Trippings', trips, 'relay operated', trips ? 'warn-t' : ''], ['Most affected · 90 days', most && most.n ? esc(most.b.name) : 'None', most && most.n ? `${most.n} time${most.n > 1 ? 's' : ''}, ${most.h.toFixed(1)} h` : 'every bay clear']]) +
  `<section class="card" style="margin-bottom:16px"><div class="scroll"><table class="tbl"><thead><tr><th>Date</th><th>Bay</th><th>Type</th><th>From – to</th><th class="r">Hours</th><th>Relay / reason</th><th class="r">MW that day</th><th class="r">7-day MW</th><th>By</th></tr></thead><tbody>
  ${rows.map(r => { const d = String(r.Date).slice(0, 10), x = a.day(d), l7 = a.has(d) ? a.loading7(d) : null, k = ['I', 'E'].map(s => r.Bay + s).sort((p, q) => ((l7?.mw[q]) || 0) - ((l7?.mw[p]) || 0))[0];
    return `<tr><td><a href="#/entry/${d}">${fmtDate(d)}</a></td><td>${esc(bayName(r.Bay))}</td><td>${status(r.Type)}</td><td class="small num">${esc(String(r.From || '').slice(-5))} – ${esc(String(r.To || '').slice(-5))}</td><td class="r num">${esc(r['Hours out'])}</td><td class="small">${esc(r['Relay / reason'])}</td><td class="r num">${fmt(x?.mw[k], 1)}</td><td class="r num muted">${fmt(l7?.mw[k], 1)}</td><td class="small muted">${esc(r.User)}</td></tr>`; }).join('') || '<tr><td colspan="9" class="empty">No interruptions recorded. Record them here or on the Enter readings page.</td></tr>'}
  </tbody></table></div></section>
  ${grid}
  <p class="small muted">The same register feeds the energy audit: an outage tells the checks why a bay and its twin carried different energy.</p>`;
  $('#im').onchange = e => location.hash = '#/interruptions/' + e.target.value;
  $('#add').onclick = () => modal(`<h3>${icon('flash')} Record an interruption</h3><form id="fi" style="display:grid;gap:10px">
    <div class="grid g2"><label class="f">Date<input type="date" name="date" value="${addDays(today(), -1)}" max="${today()}" required></label><label class="f">Bay<select name="bay">${AUDIT_BAYS.map(b => `<option value="${b.bay}">${esc(b.name)}</option>`).join('')}</select></label></div>
    <label class="f">Type<select name="type">${INTERRUPTION_TYPES.slice(1).map(t => `<option>${t}</option>`).join('')}</select></label>
    <div class="grid g3"><label class="f">From<input type="time" name="from"></label><label class="f">To<input type="time" name="to"></label><label class="f">Hours out<input name="hours" class="num"></label></div>
    <div class="grid g2"><label class="f">Relay / reason<input name="relay"></label><label class="f">PTW / permit<input name="ptw"></label></div>
    <label class="f">Remarks<input name="remarks"></label>
    <div class="row" style="justify-content:flex-end"><button class="btn" type="button" data-close>Cancel</button><button class="btn pri">Save</button></div></form>`, (card, close) => {
    $('#fi', card).onsubmit = async e => {
      e.preventDefault(); const it = Object.fromEntries(new FormData(e.target));
      if (!it.hours && it.from && it.to) { const [a1, b1] = it.from.split(':').map(Number), [a2, b2] = it.to.split(':').map(Number); let h = (a2 * 60 + b2 - a1 * 60 - b1) / 60; if (h < 0) h += 24; it.hours = h.toFixed(2); }
      const items = S.intrRows.filter(r => String(r.Date).slice(0, 10) === it.date && r.Bay !== it.bay).map(r => ({ bay: r.Bay, type: r.Type, from: r.From, to: r.To, hours: r['Hours out'], relay: r['Relay / reason'], ptw: r['PTW / permit'], remarks: r.Remarks }));
      items.push(it);
      try { await api.run('saveInterruptions', { date: it.date, items }); close(); toast('Interruption saved.', 'good'); await reload(); route(); } catch (err) { toast(err.message, 'bad'); }
    };
  });
}

// ---------- outage planning ----------
export function planPage(main) {
  const rows = [...S.plan].sort((p, q) => String(q.From).localeCompare(String(p.From)));
  const t0 = today(), next = Array.from({ length: 30 }, (_, i) => addDays(t0, i)), live = rows.filter(p => p.Status === 'Approved' || p.Status === 'Requested');
  const on = (p, d) => String(p.From).slice(0, 10) <= d && String(p.To).slice(0, 10) >= d;
  const upcoming = live.filter(p => String(p.To).slice(0, 10) >= t0).sort((p, q) => String(p.From).localeCompare(String(q.From)))[0];
  const tl = `<section class="card"><h3>${icon('cal')} Next 30 days<span class="sp"></span><span class="small muted">approved and requested shutdowns, by bay</span></h3><div class="scroll"><div class="otl" style="--n:${next.length}">
    <div class="otl-h"><span></span>${next.map(d => `<span class="${[0, 6].includes(new Date(d + 'T00:00').getDay()) ? 'we' : ''}">${+d.slice(8)}<small>${new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'narrow' })}</small></span>`).join('')}</div>
    ${AUDIT_BAYS.map(b => `<div class="otl-r"><span class="otl-n">${esc(b.name)}</span>${next.map(d => { const p = live.find(x => x.Bay === b.bay && on(x, d)); return `<i class="${p ? (p.Status === 'Approved' ? 'ap' : 'rq') : ''}" ${p ? `title="${esc(p.Purpose)} · ${esc(p.Status)}"` : ''}></i>`; }).join('')}</div>`).join('')}
  </div></div><div class="calkey small muted"><span><i class="otk ap"></i>approved</span><span><i class="otk rq"></i>requested</span></div></section>`;
  main.innerHTML = top('Outage planning', 'Request, approve and track planned shutdowns', `<button class="btn pri sm" id="req">${icon('plus')} Request an outage</button>`) +
  strip([['Waiting for approval', rows.filter(p => p.Status === 'Requested').length, 'requests', rows.some(p => p.Status === 'Requested') ? 'warn-t' : ''], ['Approved', rows.filter(p => p.Status === 'Approved').length, 'to be taken'], ['Completed', rows.filter(p => p.Status === 'Completed').length, 'all time'],
    ['Next shutdown', upcoming ? esc(bayName(upcoming.Bay)) : 'None planned', upcoming ? esc(String(upcoming.From).replace('T', ' ')) : 'in the register']]) +
  `<section class="card" style="margin-bottom:16px"><div class="scroll"><table class="tbl"><thead><tr><th>Bay</th><th>From</th><th>To</th><th>Purpose</th><th>Agency</th><th>Status</th><th>Requested by</th><th></th></tr></thead><tbody>
  ${rows.map(p => `<tr><td>${esc(bayName(p.Bay))}</td><td class="small num">${esc(String(p.From).replace('T', ' '))}</td><td class="small num">${esc(String(p.To).replace('T', ' '))}</td><td>${esc(p.Purpose)}</td><td class="small">${esc(p.Agency)}</td><td>${status(p.Status)}</td><td class="small muted">${esc(p['Requested by'])}</td>
    <td>${isStaff() && p.Status === 'Requested' ? `<div class="row"><button class="btn sm" data-p="${p.Id}" data-s="Approved">Approve</button><button class="btn sm" data-p="${p.Id}" data-s="Rejected">Reject</button></div>` : p.Status === 'Approved' ? `<button class="btn sm" data-p="${p.Id}" data-s="Completed">Mark completed</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">No planned outages yet.</td></tr>'}
  </tbody></table></div></section>
  ${tl}
  <p class="small muted">Approved outages appear on the overview. When the outage happens, record it in Interruptions so the energy audit knows.</p>`;
  $('#req').onclick = () => modal(`<h3>${icon('cal')} Request an outage</h3><form id="fp" style="display:grid;gap:10px">
    <label class="f">Bay<select name="Bay">${AUDIT_BAYS.map(b => `<option value="${b.bay}">${esc(b.name)}</option>`).join('')}</select></label>
    <div class="grid g2"><label class="f">From<input type="datetime-local" name="From" required></label><label class="f">To<input type="datetime-local" name="To" required></label></div>
    <label class="f">Purpose<input name="Purpose" required placeholder="e.g. CT tan-delta testing"></label><label class="f">Agency<input name="Agency"></label><label class="f">Remarks<input name="Remarks"></label>
    <div class="row" style="justify-content:flex-end"><button class="btn" type="button" data-close>Cancel</button><button class="btn pri">Send request</button></div></form>`, (card, close) => {
    $('#fp', card).onsubmit = async e => { e.preventDefault(); const it = Object.fromEntries(new FormData(e.target)); if (it.To <= it.From) return toast('End must be after start.', 'bad');
      try { await api.run('savePlan', { item: it }); close(); toast('Request sent.', 'good'); await reload(); route(); } catch (err) { toast(err.message, 'bad'); } };
  });
  main.onclick = async e => { const b = e.target.closest('[data-p]'); if (!b) return; const it = { ...S.plan.find(p => p.Id === b.dataset.p), Status: b.dataset.s };
    try { await api.run('savePlan', { item: it }); toast(`Outage ${b.dataset.s.toLowerCase()}.`, 'good'); await reload(); route(); } catch (err) { toast(err.message, 'bad'); } };
}

// ---------- admin ----------
export async function adminPage(main) {
  if (!isAdmin()) { main.innerHTML = top('Admin') + '<div class="card empty">Admin only.</div>'; return; }
  const s = { ...DEFAULTS, ...S.settings };
  const SET = [['ssAvgLoss', 'Substation loss before any readings, %'], ['b4AvgLoss', '400 kV bus loss before any readings, %'], ['b2AvgLoss', '220 kV bus loss before any readings, %'], ['ignoreBelow', 'Ignore days with loss under, %'], ['alertAbove', 'Alert above, %'], ['ictRatingMVA', 'ICT rating, MVA'], ['pf', 'Power factor, only where the register has no MVAr'], ['rollover', 'Meter rollover constant'], ['ratingA400', 'Line rating, 400 kV Girawali / Lonikand, A'], ['ratingA220', 'Line rating, 220 kV lines, A']];
  main.innerHTML = top('Admin', 'Users, settings, data service and the change log') +
  `<div class="grid g2" style="margin-bottom:16px"><section class="card" style="grid-column:1/-1;min-width:0"><h3>${icon('users')} Users<span class="sp"></span><button class="btn sm" id="nu">${icon('plus')} Add user</button></h3><div id="epmu"></div>
     <details class="loc-u" style="margin-top:12px"><summary class="small"><b>Portal-only PINs and role overrides</b> <span class="muted">(Engineer role, backup sign-in)</span></summary>
     <div class="row" style="margin:8px 0"><span class="small muted">A row with the same name as an EPM user sets their role here; disabling it blocks them here only.</span><span class="sp"></span><button class="btn sm" id="nu2">${icon('plus')} Add</button></div>
     <div id="users"><div class="skeleton" style="height:120px"></div></div></details></section>
   <section class="card"><h3>${icon('cog')} Audit settings</h3><form id="fs" class="grid g2">${SET.map(([k, l]) => `<label class="f">${l}<input class="num" name="${k}" value="${s[k]}"></label>`).join('')}
     <div class="row" style="grid-column:1/-1;justify-content:flex-end"><button class="btn pri">Save settings</button></div></form></section></div>
  <section class="card" style="margin-bottom:16px"><h3>${icon('bolt')} Data service</h3>
    <p class="small muted">${store.demo ? 'Demo data in this browser.' : `Connected. The link is kept in the database (Supabase, table kea_config) and reaches every device by itself. Writing to: <b>${esc(S.target)}</b>.`} After a new Apps Script deployment with a new link, change it there.</p></section>
  ${store.demo ? '' : `<section class="card" style="margin-bottom:16px"><h3>${icon('report')} Master database and Google Sheet backup</h3>
    ${S.master ? `<p><span class="status good">On</span> The portal reads and writes the <b>Supabase master database</b>. Every change is copied to the Google Sheet within a minute (at once after each save). Form submissions and hand edits in the sheet (readings, interruptions, flags, outage plan, settings) come into Supabase at once. Changes made by hand in the maximum-loading sheet wait for your approval: <a href="#/approvals">Sheet approvals</a>${(S.sheetReq || []).length ? ` (${S.sheetReq.length})` : ''}.</p>
      <p class="small muted">Last copied to the sheet: <b>${S.lastSync ? esc(fmtDT(S.lastSync)) : 'not yet'}</b>${S.pending ? ` · <span class="warn-t">${S.pending} change${S.pending > 1 ? 's' : ''} waiting</span>` : ' · nothing waiting'}.</p>
      ${account.isEpmAdmin ? `<div class="row" style="gap:8px"><button class="btn sm" id="syncNow">${icon('check')} Copy to the sheet now</button><button class="btn ghost sm" id="syncSetup">Import the sheet again</button></div>` : ''}
`
    : `<p>The portal reads the Google Sheet through the data service, which is slow. Connect the <b>Supabase master database</b> for fast loading: the whole sheet is imported once, then the portal works on Supabase and every change is copied back to the sheet as a backup.</p>
      ${account.isEpmAdmin ? `<button class="btn pri sm" id="syncSetup">${icon('check')} Connect the master database</button><p class="small muted">Needs the latest Code.gs deployed as a new version. It takes about a minute.</p>` : '<p class="small muted">The EPM admin connects it here.</p>'}`}
    <h4 style="margin:14px 0 4px">Maximum loading workbook</h4>
    <p class="small">${!S.maxFile || S.maxFile.none ? 'Not linked: set the Script property MAX_FILE_ID and deploy a new version.' : S.maxFile.live ? `<span class="status good">Both ways</span> “${esc(S.maxFile.name)}” is a Google Sheet. Months entered on the portal are written into its element tabs${S.master ? '; a change made there comes into Supabase after your approval' : ''}.` : S.maxFile.live === false ? `<span class="status warn">Read only</span> “${esc(S.maxFile.name)}” is an .xlsx file. Apps Script can read it but cannot write into it.` : `“${esc(S.maxFile.name)}”.`}</p>
    ${account.isEpmAdmin && S.maxFile && !S.maxFile.none && S.maxFile.live === false ? `<button class="btn sm" id="maxConv">${icon('report')} Make it a Google Sheet</button><p class="small muted">Makes a Google Sheet copy beside the .xlsx and links the copy; the .xlsx is not changed and stays as the archive. Enter future months in the Google Sheet.</p>` : ''}</section>
  <section class="card" style="margin-bottom:16px"><h3>${icon('lock')} What the portal shows and where changes go</h3>
    <label class="row" style="gap:10px;margin:6px 0"><input type="checkbox" id="mo" ${store.original ? 'checked' : ''}> <span><b>Original data.</b> Read the readings as they were before the portal's corrections${S.original ? ` (from the untouched copy "${esc(S.original)}")` : ''}. Days added since come from the live tab.</span></label>
    <label class="row" style="gap:10px;margin:6px 0"><input type="checkbox" id="ml" ${store.localOnly ? 'checked' : ''}> <span><b>Keep changes in this browser (testing only).</b> Off by default: every save is written to the Google Sheet at once. When on, saves stay on this device and the sheet is not written.</span></label>
    <div class="row" style="margin-top:8px"><span class="small muted">${journal.get().length} change${journal.get().length === 1 ? '' : 's'} kept on this device.</span><span class="sp"></span><button class="btn sm" id="mx" ${journal.get().length ? '' : 'disabled'}>Discard them</button></div></section>`}
  <section class="card"><h3>${icon('clock')} Change log<span class="sp"></span><span class="small muted">last 500 entries</span></h3><div id="log"><div class="skeleton" style="height:160px"></div></div></section>`;
  if (!store.demo) {
    const ss = $('#syncSetup'); if (ss) ss.onclick = async () => { if (S.master && !confirm('Import the whole Google Sheet into Supabase again? Portal changes still waiting are copied to the sheet first; then Supabase takes the sheet as it stands, the maximum-loading sheet included, without asking for approval.')) return;
      ss.disabled = true; ss.textContent = 'Importing… about a minute';
      try { const j = await api.run('syncSetup'); if (!j.ok) throw new Error(j.error); store.master = true; const c = j.counts || {}; toast(`Imported ${c.form || 0} form rows, ${c.hist || 0} older rows, ${c.flags || 0} flags, ${c.intr || 0} interruptions, ${c.maxload || 0} maximum-loading rows. The portal now uses the master database.`, 'good', 9000); await reload(); route(); }
      catch (err) { toast(err.message, 'bad', 9000); ss.disabled = false; ss.textContent = 'Connect the master database'; } };
    const mc = $('#maxConv'); if (mc) mc.onclick = async () => { if (!confirm('Make a Google Sheet copy of the maximum-loading workbook and use it from now on? The .xlsx file is left as it is.')) return; mc.disabled = true; mc.textContent = 'Copying…';
      try { const j = await api.run('maxConvert'); if (!j.ok) throw new Error(j.error); toast(`Linked the Google Sheet “${j.name}” (${j.rows || 0} rows). Enter new months there or on the portal.`, 'good', 9000); if (j.url) window.open(j.url, '_blank', 'noopener'); await reload(); route(); } catch (err) { toast(err.message, 'bad', 7000); mc.disabled = false; mc.textContent = 'Make it a Google Sheet'; } };
    const sn = $('#syncNow'); if (sn) sn.onclick = async () => { sn.disabled = true; try { const j = await api.run('syncNow'); if (j.ok === false) throw new Error(j.error); toast(j.busy ? 'A copy is already running.' : `Copied to the sheet${j.sent ? `: ${j.sent} reading row${j.sent > 1 ? 's' : ''}` : ''}.`, 'good'); await reload(); route(); } catch (err) { toast(err.message, 'bad'); sn.disabled = false; } };
    $('#mo').onchange = async e => { store.original = e.target.checked; await reload(); route(); };
    $('#ml').onchange = async e => { if (!e.target.checked && !confirm(`Write to the Google Sheet?\n\nFrom now on, saves from this browser go to the sheet. The ${journal.get().length} change(s) kept on this device are not sent; they stay here until discarded.`)) { e.target.checked = true; return; } store.localOnly = e.target.checked; await reload(); route(); };
    $('#mx').onclick = async () => { if (!confirm('Discard the changes kept on this device? The portal goes back to the readings in the sheet.')) return; journal.clear(); await reload(); route(); };
  }
  $('#fs').onsubmit = async e => { e.preventDefault(); const v = Object.fromEntries([...new FormData(e.target)].map(([k, x]) => [k, +x]));
    if (Object.values(v).some(x => !Number.isFinite(x))) return toast('Every setting must be a number.', 'bad');
    try { await api.run('saveSettings', { settings: v }); toast('Settings saved.', 'good'); await reload(); } catch (err) { toast(err.message, 'bad'); } };
  $('#nu2').onclick = () => userForm();
  epmUsersPanel($('#epmu'), $('#nu'));
  const users = async () => {
    const j = await api.run('users', { op: 'list' });
    $('#users').innerHTML = `<table class="tbl"><thead><tr><th>Name</th><th>Role</th><th>Active</th><th></th></tr></thead><tbody>${j.users.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.role)}</td><td>${u.active ? status('Active') : status('Disabled')}</td>
      <td><button class="btn ghost sm" data-u="${esc(u.name)}">Edit</button></td></tr>`).join('')}</tbody></table>`;
    $('#users').onclick = e => { const b = e.target.closest('[data-u]'); if (b) userForm(j.users.find(u => u.name === b.dataset.u)); };
  };
  const userForm = u => modal(`<h3>${u ? 'Edit ' + esc(u.name) : 'Add user'}</h3><form id="fu" style="display:grid;gap:10px">
    <label class="f">Name<input name="name" value="${esc(u?.name || '')}" ${u ? 'readonly' : 'required'}></label>
    <label class="f">Role<select name="role">${['Viewer', 'Operator', 'Engineer', 'Admin'].map(r => `<option ${u?.role === r ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
    <label class="f">${u ? 'New PIN (leave blank to keep)' : 'PIN'}<input name="pin" type="password" inputmode="numeric" minlength="4" ${u ? '' : 'required'}></label>
    ${u ? `<label class="row small"><input type="checkbox" name="active" ${u.active ? 'checked' : ''} style="min-height:auto"> Active</label>` : ''}
    <p class="small muted">Operators enter and correct readings for last month and this month. Engineers change any date, review flags and approve outages. Viewers only look. EPM users sign in with their EPM user ID and password; a row here overrides their EPM role.</p>
    <div class="row" style="justify-content:flex-end"><button class="btn" type="button" data-close>Cancel</button><button class="btn pri">Save</button></div></form>`, (card, close) => {
    $('#fu', card).onsubmit = async e => { e.preventDefault(); const fd = new FormData(e.target), user = { name: fd.get('name'), role: fd.get('role') };
      if (fd.get('pin')) user.pin = fd.get('pin'); if (u) user.active = fd.get('active') === 'on';
      try { await api.run('users', { op: 'save', user }); close(); toast('User saved.', 'good'); users(); } catch (err) { toast(err.message, 'bad'); } };
  });
  try { await users(); } catch (err) { $('#users').innerHTML = `<p class="small">${esc(err.message)}</p>`; }
  try {
    const j = await api.run('log'); const rows = (j.rows || []).slice().reverse();
    $('#log').innerHTML = `<div class="scroll"><table class="tbl"><thead><tr><th>Time</th><th>User</th><th>Action</th><th>Date</th><th>Cell</th><th class="r">Old</th><th class="r">New</th><th>Reason</th></tr></thead><tbody>${rows.map(r => `<tr><td class="small">${when(r.Time)}</td><td>${esc(r.User)}</td><td>${esc(r.Action)}</td><td class="small">${esc(String(r.Date || '').slice(0, 10))}</td><td class="num small">${esc(r.Cell)}</td><td class="r num small">${esc(r['Old value'])}</td><td class="r num small">${esc(r['New value'])}</td><td class="small">${esc(r.Reason)}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">No changes yet.</td></tr>'}</tbody></table></div>`;
  } catch (err) { $('#log').innerHTML = `<p class="small">${esc(err.message)}</p>`; }
}
