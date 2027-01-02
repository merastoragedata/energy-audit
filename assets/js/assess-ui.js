// The collapsed "Assessment (MWh)" section of the daily and the monthly page: what was added, the final MU, and the form.
import { api } from './api.js';
import { S, canEdit, today, setAssess } from './state.js';
import { AUDIT_BAYS, CH } from './channels.js';
import { fmtDate } from './engine.js';
import { REASONS, REASON_MAX, wrong, num, onDay, inMonth } from './assess.js';
import { $, esc, icon, toast } from './ui.js';

const KINDS = [['400 kV lines', /^line$/], ['ICTs', /^ict/], ['220 kV feeders', /^feeder$/], ['Coupler and TBC', /^coupler$/]];
const n2 = v => v == null ? '–' : v.toLocaleString('en-IN', { maximumFractionDigits: 2 }), n3 = v => v == null ? '–' : (v / 1000).toFixed(3);
const span = r => r.from === r.to ? fmtDate(r.from) : `${fmtDate(r.from)} to ${fmtDate(r.to)}`;
const opts = sel => KINDS.map(([g, re]) => { const b = AUDIT_BAYS.filter(x => re.test(x.kind)); return b.length ? `<optgroup label="${g}">${b.flatMap(x => ['I', 'E'].map(d => x.bay + d)).filter(k => CH[k]).map(k => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(CH[k].name)}</option>`).join('')}</optgroup>` : ''; }).join('');
const sumRows = sums => sums.map(x => `<tr data-sum="${x.key}"><td>${esc(x.name)}</td><td class="r num" data-l="By reading, MU">${n3(x.reg)}</td><td class="r num" data-l="Assessment, MWh">${n2(x.asm)}</td><td class="r num" data-l="Final, MU"><b>${n3(x.mwh)}</b></td></tr>`).join('');
/** The small table again, when a reading on the page changes. */
export const sumsRefresh = sums => { const t = $('#asmSum'); if (t) t.innerHTML = sumRows(sums); };
let edit = null, keep = false;   // the entry being changed; the section stays open after a save

/** at: a date (daily page) or a month (monthly page). sums: [{ key, name, reg, asm, mwh }] of the registers with an assessment. */
export function assessHtml(at, sums) {
  const day = at.length === 10, list = day ? onDay(S.assess, at) : inMonth(S.assess, at), may = !S.assessError && canEdit(day ? at : `${at}-01`) && at <= today();
  const last = new Date(Date.UTC(+at.slice(0, 4), +at.slice(5, 7), 0)).toISOString().slice(0, 10), e = list.find(r => r.id === edit) || (edit = null), v = e || { from: day ? at : `${at}-01`, to: day ? at : last, k: '', mwh: '', reason: '' };
  const total = list.reduce((t, r) => t + r.mwh, 0), openNow = keep; keep = false;
  return `<details class="card xsec" id="asmSec" data-at="${at}" ${openNow ? 'open' : ''}><summary><h3>${icon('edit')} Assessment (MWh)</h3><span class="small muted">${S.assessError ? '<span class="bad-t">not read: totals are without it</span>' : list.length ? `${list.length} ${list.length === 1 ? 'entry' : 'entries'}, ${n2(total)} MWh in all` : 'none added'}</span></summary>
  <p class="small muted">For energy a meter missed or counted wrongly, such as a PT fuse failure. It is added to the reading difference to give the final MU; the readings stay as read. Use a minus sign to take energy off.</p>
  ${S.assessError ? `<div class="alert" role="alert">${icon('alert')}<div><b>The assessment values could not be read,</b> so the totals on this page are without them. Reload the page. (${esc(S.assessError)})</div></div>` : ''}
  ${list.length ? `<div class="scroll"><table class="tbl stk"><thead><tr><th>Bay</th><th>Dates</th><th class="r">MWh</th><th>Reason</th>${may ? '<th></th>' : ''}</tr></thead><tbody>${list.map(r => `<tr data-asm="${esc(r.id)}"><td><b>${esc(CH[r.k].name)}</b></td><td data-l="Dates"><span>${span(r)}</span></td><td class="r num" data-l="MWh">${n2(r.mwh)}</td><td data-l="Reason"><span>${esc(r.reason)}${r.by ? `<br><small class="muted">${esc(r.by)}</small>` : ''}</span></td>${may ? `<td class="r xsec-b"><button class="btn sm" type="button" data-ae="${esc(r.id)}">Change</button> <button class="btn sm ghost" type="button" data-ax="${esc(r.id)}">Remove</button></td>` : ''}</tr>`).join('')}</tbody></table></div>
  <div class="scroll"><table class="tbl stk"><thead><tr><th>Final energy ${day ? `of ${fmtDate(at)}` : 'of the month'}</th><th class="r">By reading, MU</th><th class="r">Assessment, MWh</th><th class="r">Final, MU</th></tr></thead><tbody id="asmSum">${sumRows(sums)}</tbody></table></div>` : ''}
  ${may ? `<form id="asmF" class="xsec-f" novalidate><h4>${e ? 'Change this assessment' : 'Add an assessment'}</h4>
    <label class="f">Bay<select name="k"><option value="">Choose…</option>${opts(v.k)}</select></label><label class="f">MWh<input name="mwh" inputmode="text" autocomplete="off" value="${v.mwh}" placeholder="e.g. 120.5"></label>
    <label class="f">From<input type="date" name="from" value="${v.from}"></label><label class="f">To<input type="date" name="to" value="${v.to}"></label>
    <label class="f xsec-w">Reason, as it should read in SAP<input name="reason" maxlength="${REASON_MAX}" list="asmR" autocomplete="off" value="${esc(v.reason)}" placeholder="e.g. PT fuse failure"><datalist id="asmR">${REASONS.map(r => `<option value="${esc(r)}">`).join('')}</datalist></label>
    <p class="small muted xsec-w">MWh is the total for these dates; over several days it is shared equally.</p><p class="bad-t xsec-w" id="asmErr" role="alert"></p>
    <div class="row xsec-w"><button class="btn" type="submit">${icon('save')} ${e ? 'Save the change' : 'Add'}</button>${e ? '<button class="btn ghost" type="button" data-ac>Cancel</button>' : ''}</div></form>` : ''}</details>`;
}
/** redraw: draws the page (or only this section) again after a change. */
export function assessWire(redraw) {
  const box = $('#asmSec'); if (!box) return;
  const again = () => { keep = true; redraw(); };
  const send = async (body, done) => { const j = await api.run('saveAssess', body); if (j && j.ok === false) throw new Error(j.error); edit = null; setAssess(j.rows); toast(done, 'good'); again(); };
  box.addEventListener('click', async ev => {
    const a = ev.target.closest('[data-ae],[data-ax],[data-ac]'); if (!a) return;
    if (a.dataset.ae) { edit = a.dataset.ae; again(); $('#asmF')?.scrollIntoView({ block: 'nearest' }); return; }
    if (!a.dataset.ax) { edit = null; return again(); }
    const r = S.assess.find(x => x.id === a.dataset.ax); if (!r || !confirm(`Remove the assessment of ${n2(r.mwh)} MWh for ${CH[r.k].name}, ${span(r)}?`)) return;
    a.disabled = true; try { await send({ del: r.id }, 'Assessment removed.'); } catch (err) { toast(err.message, 'bad', 6000); a.disabled = false; }
  });
  const f = $('#asmF'); if (!f) return;
  f.onsubmit = async ev => {
    ev.preventDefault(); const d = Object.fromEntries(new FormData(f)), item = { ...(edit ? { id: edit } : {}), k: d.k, from: d.from, to: d.to, mwh: num(d.mwh), reason: d.reason.trim() };
    const bad = wrong(item, today()) || (canEdit(item.from) ? '' : 'You can change only this month and the last one.'); $('#asmErr').textContent = bad; if (bad) return;
    const b = f.querySelector('[type=submit]'); b.disabled = true;
    try { await send({ item }, 'Assessment saved.'); } catch (err) { $('#asmErr').textContent = err.message; b.disabled = false; }
  };
}
/** The registers of a day or a month with an assessment, for the small table. */
export const daySums = x => x ? Object.keys(x.asm).filter(k => x.asm[k]).map(k => ({ key: k, name: CH[k].name, reg: x.reg[k], asm: x.asm[k], mwh: x.inc[k] })) : [];
export const monthSums = r => r.rows.filter(x => x.asm);
