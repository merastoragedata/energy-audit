// The monthly Max-Min on the screen and in the report, laid out as the MPR's "Load record statement for the month".
import { MAXEL } from './channels.js';
import { esc, icon } from './ui.js';
import { S } from './state.js';
import { rowAt, rowsOf, atDT, hrs } from './maxload.js';
import { fmtDate } from './engine.js';
import { header } from './download.js';
import { inSpan, spanLabel } from './lv.js';
import { asMin, hasMin, hasMM, lowest, topMVAr } from './maxmin.js';

const ok = v => v != null && Number.isFinite(v), f = (v, dp = 0) => ok(v) ? v.toFixed(dp) : '–', f1 = v => ok(v) ? String(+v.toFixed(1)) : '–';
const long = ym => new Date(+ym.slice(0, 4), +ym.slice(5) - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const dt = d => d ? fmtDate(d).replace(/-20(\d\d)$/, '-$1') : '–', tm = t => t ? esc(hrs(t).replace(' hrs', '')) : '–', ctx = r => r?.ct ? esc(r.ct) : '–';
export const minTxt = r => hasMin(r) ? `${f(r.mnA)} A / ${f1(r.mnMW)} MW` : '–';
export const hiTxt = r => ok(r?.hiMVAr) ? `${f1(r.hiMVAr)} MVAr` : '–';
const grpRow = (e, prev, n) => e.grp !== prev ? `<tr class="grp"><td colspan="${n}">${esc(e.grp)}</td></tr>` : '';
const name = e => `<td class="l"><a href="#/maxload/el/${e.id}"><b>${esc(e.name)}</b></a></td>`;

/** Month page: every element, maximum and minimum side by side. */
export function monthMM(ym, staff) {
  let g = ''; const n = MAXEL.filter(e => hasMin(rowAt(e.id, ym))).length;
  return `<section class="card" id="mmMonth"><h3>${icon('report')} Load record statement · ${long(ym)}<span class="sp"></span><span class="small muted">minimum entered for ${n} of ${MAXEL.length}</span></h3>
  ${n ? '' : `<p class="muted">The minimum is not entered for ${long(ym)} yet.${staff ? ' Press <b>Enter a month</b>, or open <a href="#/maxsheet/m/' + ym + '">Edit register</a> and choose Minimum.' : ''}</p>`}
  <div class="scroll"><table class="tbl mlt mmt"><thead><tr><th class="l" rowspan="2">Line / ICT</th><th colspan="6">Maximum load</th><th colspan="6" class="mn">Minimum load</th><th colspan="2">Highest MVAr of the month</th><th rowspan="2">CT ratio</th></tr>
    <tr>${['', 'mn'].map(c => ['MW', 'Amp', 'Date', 'Time', 'MVAr', 'kV'].map(h => `<th class="${c}">${h}</th>`).join('')).join('')}<th>MVAr</th><th>Date</th></tr></thead><tbody>
  ${MAXEL.map(e => { const r = rowAt(e.id, ym), h = grpRow(e, g, 16); g = e.grp;
    return h + `<tr data-el="${e.id}">${name(e)}<td class="num"><b>${f1(r?.MW)}</b></td><td class="num">${f(r?.A)}</td><td class="num">${dt(r?.date)}</td><td class="num">${tm(r?.time)}</td><td class="num">${f1(r?.MVAr)}</td><td class="num">${f(r?.kV)}</td>
      <td class="num mn"><b>${f1(r?.mnMW)}</b></td><td class="num mn">${f(r?.mnA)}</td><td class="num mn">${dt(r?.mnDate)}</td><td class="num mn">${tm(r?.mnTime)}</td><td class="num mn">${f1(r?.mnMVAr)}</td><td class="num mn">${f(r?.mnKV)}</td>
      <td class="num">${f1(r?.hiMVAr)}</td><td class="num">${dt(r?.hiDate)}</td><td class="num">${ctx(r)}</td></tr>`; }).join('')}
  </tbody></table></div></section>`;
}
/** All-time page: the lowest load and the highest MVAr inside the chosen span. */
export function allMM() {
  let g = '';
  return `<section class="card" id="mmAll"><h3>${icon('report')} Lowest load and highest MVAr · ${spanLabel()}</h3><div class="scroll"><table class="tbl mlt"><thead><tr><th class="l">Element</th><th>Lowest MW</th><th>Amp</th><th>MVAr</th><th>kV</th><th>When</th><th>Highest MVAr</th><th>On</th><th>CT ratio</th></tr></thead><tbody>
  ${MAXEL.map(e => { const rows = inSpan(rowsOf(e.id)), r = lowest(rows), q = topMVAr(rows), h = grpRow(e, g, 9); g = e.grp;
    return h + `<tr>${name(e)}<td class="num"><b>${f1(r?.mnMW)}</b></td><td class="num">${f(r?.mnA)}</td><td class="num">${f1(r?.mnMVAr)}</td><td class="num">${f(r?.mnKV)}</td><td class="num">${r ? atDT(asMin(r)) : '–'}</td><td class="num">${f1(q?.hiMVAr)}</td><td class="num">${q ? (q.hiDate ? dt(q.hiDate) : long(q.ym)) : '–'}</td><td class="num">${ctx([...rows].reverse().find(x => x.ct))}</td></tr>`; }).join('')}
  </tbody></table></div></section>`;
}
/** One element: month by month, newest first. */
export function elMM(e) {
  const rows = rowsOf(e.id).filter(hasMM).reverse();
  return `<section class="card" id="mmEl"><h3>${icon('report')} Minimum load and highest MVAr, month by month</h3>${!rows.length ? '<p class="muted">No minimum entered for this element yet.</p>' : `<div class="scroll"><table class="tbl mlt"><thead><tr><th class="l">Month</th><th>Min MW</th><th>Amp</th><th>MVAr</th><th>kV</th><th>When</th><th>Max MW</th><th>Highest MVAr</th><th>On</th><th>CT ratio</th></tr></thead><tbody>
  ${rows.map(r => `<tr><td class="l"><b>${long(r.ym)}</b></td><td class="num"><b>${f1(r.mnMW)}</b></td><td class="num">${f(r.mnA)}</td><td class="num">${f1(r.mnMVAr)}</td><td class="num">${f(r.mnKV)}</td><td class="num">${atDT(asMin(r), false)}</td><td class="num">${f1(r.MW)}</td><td class="num">${f1(r.hiMVAr)}</td><td class="num">${dt(r.hiDate)}</td><td class="num">${ctx(r)}</td></tr>`).join('')}</tbody></table></div>`}</section>`;
}
/** The report's page (PDF and Excel): the statement in two tables, so that it stays readable on A4. */
export function pageMM(ym) {
  const body = tds => MAXEL.map(e => { const r = rowAt(e.id, ym); return `<tr><td class="l"><b>${esc(e.short)}</b></td>${tds(r).map(x => `<td>${x}</td>`).join('')}</tr>`; }).join('');
  const th = a => `<thead><tr><th class="l">Line / ICT</th>${a.map(x => `<th>${x}</th>`).join('')}</tr></thead>`;
  return `${header('Monthly Max-Min', 'Load record statement', long(ym), 'maximum and minimum load of ICTs and lines')}
    <h2>Maximum load</h2><table class="mlp mmp">${th(['MW', 'Amp', 'Date', 'Time', 'MVAr', 'kV', 'CT ratio'])}<tbody>${body(r => [`<b>${f1(r?.MW)}</b>`, f(r?.A), dt(r?.date), tm(r?.time), f1(r?.MVAr), f(r?.kV), ctx(r)])}</tbody></table>
    <h2>Minimum load, and the highest MVAr of the month</h2><table class="mlp mmp">${th(['MW', 'Amp', 'Date', 'Time', 'MVAr', 'kV', 'Max MVAr', 'On'])}<tbody>${body(r => [`<b>${f1(r?.mnMW)}</b>`, f(r?.mnA), dt(r?.mnDate), tm(r?.mnTime), f1(r?.mnMVAr), f(r?.mnKV), f1(r?.hiMVAr), dt(r?.hiDate)])}</tbody></table>`;
}
export const anyMin = ym => MAXEL.some(e => hasMM(rowAt(e.id, ym)));
