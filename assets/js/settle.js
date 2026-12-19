// Settlement plan: every change that would bring each day's balances back into the band,
// worked out day by day in date order, with the effect on the day, the next day and the month.
// Nothing is changed without the operator: each day can be opened in the editor, or its proposed
// changes accepted from here after a confirmation that lists them.
import { fmt, fmtDate, LIM } from './engine.js';
import { CH } from './channels.js';
import { $, esc, icon, toast, modal } from './ui.js';
import { S, canEdit } from './state.js';
import { top, chkSeg, reload, route } from './app.js';
import { api } from './api.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymLabel = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const reg = v => v == null ? '–' : String(Number.isInteger(v) ? v : +v.toFixed(2));
const pc = v => v == null || !isFinite(v) ? '–' : v.toFixed(2) + ' %';
const cls = v => v == null || !isFinite(v) ? 'bad' : Math.abs(v) < LIM.lo ? 'good' : Math.abs(v) < LIM.hi ? 'warn' : 'bad';
const lastDay = ym => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; };

export function settlePage(main, arg) {
  const a = S.audit;
  if (!a.dates.length) { main.innerHTML = top('Reading check') + chkSeg('settle') + '<div class="card empty">No readings yet.</div>'; return; }
  const months = [...new Set(a.dates.map(d => d.slice(0, 7)))].reverse();
  const ym = arg === 'all' ? 'all' : months.includes(arg) ? arg : months[0];
  const from = ym === 'all' ? null : ym + '-01', to = ym === 'all' ? null : lastDay(ym);
  const { plan, ov } = a.settlePlan(from, to);
  const nCh = plan.reduce((t, p) => t + p.changes.length, 0), settled = plan.filter(p => p.settled).length;
  // month totals before and after every proposed change
  const mo = ym === 'all' ? null : (() => { const [y, m] = ym.split('-').map(Number); return { b: a.month(y, m), x: a.month(y, m, ov) }; })();

  main.innerHTML = top('Reading check', `Settlement plan: every change that brings the balances back into the band · ${ym === 'all' ? 'all months' : ymLabel(ym)}`,
    `<div class="row mpick"><select id="smon" aria-label="Month"><option value="all" ${ym === 'all' ? 'selected' : ''}>All months</option>${months.map(x => `<option value="${x}" ${x === ym ? 'selected' : ''}>${ymLabel(x)}</option>`).join('')}</select></div>`) + chkSeg('settle') +
  `<div class="banner">${icon('info')}<span>Days are worked in date order. A day is taken up when the substation, a bus or the ICTs are beyond ±${a.s.alertAbove} %. For each, the readings flagged by the checks are tried with their suggestions (typing slips first, then same-day evidence: own ICT, other ICT, twin circuit, bus balance) and the set that brings <b>this day and the next</b> closest to normal is kept. Changes carry forward to later days. <b>Nothing is saved until you choose</b>: tap <b>Accept changes</b> on a day to save its proposed readings after a confirmation, or open it in the editor to pick them one by one. Work through the days in order, oldest first.</span></div>
  <div class="kpis st-k">
    <div class="kpi"><span>Days outside the band</span><b class="num">${plan.length}</b></div>
    <div class="kpi"><span>Settled by the plan</span><b class="num" style="color:var(--good)">${settled}</b></div>
    <div class="kpi"><span>Readings to change</span><b class="num">${nCh}</b></div>
    <div class="kpi"><span>Left for the log book</span><b class="num" style="color:${plan.length - settled ? 'var(--warn)' : 'inherit'}">${plan.length - settled}</b></div>
  </div>
  ${mo && mo.b && mo.x ? `<section class="card"><h3>${icon('report')} ${ymLabel(ym)} as a whole, before → after</h3><div class="st-m">
    ${[['Substation', 'SS'], ['400 kV bus', 'B4'], ['220 kV bus', 'B2']].map(([l, k]) => `<div class="st-mi"><span>${l}</span><span class="num">${pc(mo.b.bal[k].loss)}</span><span class="arrow">→</span><b class="num lp ${cls(mo.x.bal[k].loss)}">${pc(mo.x.bal[k].loss)}</b></div>`).join('')}
    <div class="st-mi"><span>ICTs</span><span class="num">${pc(mo.b.ict.loss)}</span><span class="arrow">→</span><b class="num lp ${cls(mo.x.ict.loss)}">${pc(mo.x.ict.loss)}</b></div></div>
    <p class="small muted" style="margin:8px 0 0">Month figures run from the last reading of the previous month to the last of this month, so only month-end readings move them.</p></section>` : ''}
  ${plan.length ? plan.slice().reverse().map(dayCard).join('') : `<div class="card empty">${icon('check')} Every day in ${ym === 'all' ? 'the record' : ymLabel(ym)} is within ±${a.s.alertAbove} %. Nothing to settle.</div>`}`;

  $('#smon').onchange = e => { location.hash = '#/settle/' + e.target.value; };
  main.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
    const p = plan.find(x => x.date === b.dataset.open);
    sessionStorage.setItem('kea.settle', JSON.stringify({ date: p.date, changes: p.changes.map(c => ({ k: c.k, v: c.v, how: c.how })) }));
    location.hash = '#/entry/' + p.date;
  });
  main.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => acceptDay(plan.find(x => x.date === b.dataset.acc)));
}

/** Save one day's proposed readings straight from the plan, after the operator confirms the list. */
function acceptDay(p) {
  if (!p || !p.changes.length) return;
  modal(`<h3>${icon('check')} Accept ${p.changes.length} change${p.changes.length > 1 ? 's' : ''} for ${fmtDate(p.date)}?</h3>
    <table class="tbl st-t"><thead><tr><th>Reading</th><th class="r">Now</th><th class="r">New</th></tr></thead><tbody>
    ${p.changes.map(c => `<tr><td>${esc(c.name)}</td><td class="r num">${reg(c.from)}</td><td class="r num"><b>${reg(c.v)}</b></td></tr>`).join('')}</tbody></table>
    <p class="small muted">The readings are saved to the first row for this date and the change log records the reason given in the plan.</p>
    <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn" data-close>Cancel</button><button class="btn pri" id="accGo">${icon('save')} Save these readings</button></div>`, (el, close) => {
    el.querySelector('#accGo').onclick = async () => {
      const b = el.querySelector('#accGo'); b.disabled = true; b.textContent = 'Saving…';
      const values = {}, reasons = {};
      p.changes.forEach(c => { const ch = CH[c.k]; if (!ch) return; values[ch.idx] = c.v; reasons[ch.idx] = 'Settlement plan: ' + (c.how || 'suggested'); });
      try {
        const r = await api.run('save', { date: p.date, values, reasons, flags: [], note: 'Accepted from the settlement plan' });
        close(); toast(`Saved ${fmtDate(p.date)}: ${r.changes ?? Object.keys(values).length} reading${Object.keys(values).length > 1 ? 's' : ''} changed.`, 'good');
        await reload(); route();
      } catch (err) { toast(err.message, 'bad', 6000); b.disabled = false; b.innerHTML = icon('save') + ' Save these readings'; }
    };
  });
}

function dayCard(p) {
  const chip = (l, b, x) => `<span class="st-c"><span>${l}</span><span class="num">${pc(b)}</span><span class="arrow">→</span><b class="num lp ${cls(x)}">${pc(x)}</b></span>`;
  return `<section class="card st-d ${p.settled ? 'ok' : 'open'}">
    <header class="st-h"><div><b>${fmtDate(p.date)}</b> <span class="status ${p.settled ? 'good' : 'warn'}">${p.settled ? 'settled' : p.changes.length ? 'partly settled' : 'not settled by readings'}</span>
      <div class="small muted">Load ${p.before?.load == null ? '–' : fmt(p.before.load, 0)} MW</div></div>
      <div class="row st-b">${p.changes.length && canEdit(p.date) ? `<button class="btn sm pri" data-acc="${p.date}">${icon('check')} Accept changes</button>` : ''}${p.changes.length ? `<button class="btn sm ai" data-open="${p.date}">${icon('edit')} Open in editor</button>` : `<a class="btn sm" href="#/entry/${p.date}">${icon('edit')} Open the day</a>`}</div></header>
    <div class="st-cs">${chip('Substation', p.before.SS, p.after.SS)}${chip('400 kV', p.before.B4, p.after.B4)}${chip('220 kV', p.before.B2, p.after.B2)}${chip('ICTs', p.before.ICT, p.after.ICT)}
      ${p.next && p.nextBefore ? chip(`Next day ${p.next.slice(8)}/${p.next.slice(5, 7)}`, p.nextBefore.SS, p.nextAfter?.SS) : ''}</div>
    ${p.changes.length ? `<table class="tbl st-t"><thead><tr><th>Reading</th><th class="r">Now</th><th class="r">Proposed</th><th>Why</th></tr></thead><tbody>
      ${p.changes.map(c => `<tr><td>${esc(c.name)}<small>column ${esc(CH[c.k] ? colOf(c.k) : '')}</small></td><td class="r num">${reg(c.from)}</td><td class="r num"><b>${reg(c.v)}</b></td><td class="why">${esc(c.how)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${p.note ? `<p class="small st-n">${esc(p.note)}</p>` : ''}</section>`;
}
function colOf(k) { let c = 4 + CH[k].idx, s = ''; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = (c - m - 1) / 26; } return s; }
