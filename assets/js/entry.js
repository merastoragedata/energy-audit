// Enter or edit one day's readings. An existing date opens with its saved values.
// Every suggestion shows its effect on loss and on average loading, for this day and
// the next, before it is applied. Nothing changes until the operator chooses.
import { api } from './api.js';
import { Audit, fmt, fmtDate, addDays, iso } from './engine.js';
import { CHANNELS, CH, BAYS, AUDIT_BAYS, BALANCES, colLetter, INTERRUPTION_TYPES, AUX, N_VALS } from './channels.js';
import { $, $$, esc, icon, toast, modal } from './ui.js';
import { S, canEdit, isAdmin, today } from './state.js';
import { top, reload, route } from './app.js';

const GROUPS = [
  ['400 kV lines', ['404', '407', '410', '413']],
  ['ICT 400 kV side', ['H1', 'H2']],
  ['ICT 220 kV side', ['L1', 'L2']],
  ['220 kV feeders', ['205', '206', '209', '210', '211', '212']],
  ['Bus coupler and TBC', ['BC', 'TBC']],
  ['Spare bays', BAYS.filter(b => b.kind === 'spare').map(b => b.bay)],
];
const KEYS = [...CHANNELS.map(c => c.key), 'AUX'];   // every value of a form row
const SHORT = ['400 kV lines', 'ICT HV', 'ICT LV', '220 kV feeders', 'Coupler, TBC'];
let E = null;                 // editor state
const same = (a, b) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) < 1e-9);
const reg = v => v == null ? '–' : String(Number.isInteger(v) ? v : +v.toFixed(2));
const num = s => { s = String(s ?? '').replace(/,/g, '').trim(); if (s === '') return null; const v = +s; return Number.isFinite(v) ? v : NaN; };

function defaultDate() {
  const a = S.audit, miss = a.missingDates().filter(d => d >= addDays(today(), -45));
  if (miss.length) return miss[0];
  const y = addDays(today(), -1);
  return a.has(y) ? y : (a.dates.at(-1) && a.dates.at(-1) < y ? addDays(a.dates.at(-1), 1) : y);
}

export function entryPage(main, d) {
  d = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : defaultDate();
  const a = S.audit, ent = a.entry(d), exists = !!ent;
  const base = {}, vals = exists ? ent.first.vals : Array(N_VALS).fill(null);
  CHANNELS.forEach(c => { base[c.key] = vals[c.idx]; }); base.AUX = vals[AUX.idx] ?? null;
  // a private copy of the engine, so unsaved edits never leak into other pages
  const ea = new Audit(exists ? S.rows : [...S.rows, { date: d, row: null, vals: Array(N_VALS).fill(null) }], { settings: a.s, interruptions: S.intr });
  ea._norms = a.norms();
  const intr = {};
  AUDIT_BAYS.forEach(b => { const x = (S.intr[d] || {})[b.bay]; intr[b.bay] = x ? { ...x } : { type: 'No interruption' }; });
  ea.intr = { ...S.intr, [d]: intr };
  E = { d, ea, exists, ent, base, work: { ...base }, hist: [], fut: [], reapply: {}, reasons: {}, intr, intr0: JSON.stringify(intr), showSpare: false,
    readonly: !canEdit(d) || d > today() };
  render(main);
}

function render(main) {
  const { d, exists, ent, readonly } = E;
  const prev = addDays(d, -1), next = addDays(d, 1);
  const who = exists ? `${esc(ent.first.by || 'form')}${ent.first.ts ? ' · ' + new Date(ent.first.ts).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : ''}` : '';
  main.innerHTML = top(exists ? 'Edit readings' : 'Enter readings', `${fmtDate(d)} · ${exists ? `row ${ent.first.row} in Form Responses 2` : 'new date'}`,
    `<div class="row"><a class="btn sm" href="#/entry/${prev}" aria-label="Previous day">‹</a><input type="date" id="dpick" value="${d}" max="${today()}" aria-label="Date"><a class="btn sm" href="#/entry/${next}" aria-label="Next day">›</a></div>`) +
  (readonly ? `<div class="alert">${icon('alert')}<div><b>Read only.</b> ${d > today() ? 'This date is in the future.' : 'Only Admin can change dates before last month. You can still view the checks and suggestions.'}</div></div>` : '') +
  (exists ? `<div class="banner">${icon('info')}<span><b>Readings for ${fmtDate(d)} are already saved</b> (${who}). The saved values are shown below; edit any of them, or use a suggestion. Revert puts the saved value back.${ent.all.length > 1 ? ` This date has ${ent.all.length} rows in the form; the first row is used.` : ''}</span></div>`
          : `<div class="banner">${icon('info')}<span>New date. Type the readings from the panel. Checks run as you go; suggestions appear only where a reading looks wrong.${isAdmin() ? ' As Admin you can enter any date.' : ''}</span></div>`) +
  pendingHtml() + formBanner() +
  `<nav class="gnav" aria-label="Sections">${GROUPS.slice(0, 5).map(([g], gi) => `<button type="button" data-go="g-${gi}"><i class="gd" data-gd="${gi}"></i>${SHORT[gi]}</button>`).join('')}<button type="button" data-go="g-intr"><i class="gd"></i>Interruptions</button></nav>
   <div class="actbar" id="actbar" role="toolbar" aria-label="Save and editing tools">
     <div class="ab-st"><div class="ab-p"><span class="small"><b id="prog" class="num">–</b> entered</span><div class="bar"><i id="progb" style="width:0"></i></div></div>
       <button type="button" class="ab-loss" id="abloss" title="Impact before you save">SS <b class="num">–</b></button></div>
     <button class="btn ghost sm ic" id="undo" title="Undo (Ctrl+Z)" aria-label="Undo">${icon('undo')}</button>
     <button class="btn ghost sm ic" id="redo" title="Redo (Ctrl+Y)" aria-label="Redo">${icon('redo')}</button>
     <div class="ab-tools" id="abtools">
       <button class="btn sm ai" id="applyAll" title="Use the best suggestion for every reading marked red">${icon('wand')} Use all suggestions</button>
       <button class="btn sm" id="revertAll" title="Put every saved value back">${icon('revert')} Revert all</button>
       <button class="btn sm" id="reapplyAll" title="Apply again what Revert all took back">${icon('redo')} Re-apply all</button>
       <label class="small row sw"><input type="checkbox" id="spare"> Spare bays</label></div>
     <button class="btn ghost sm ic ab-more" id="abmore" aria-label="More tools" aria-expanded="false" aria-controls="abtools">${icon('dots')}</button>
     <span class="sp"></span><span class="small muted ab-chg" id="chg"></span>
     <button class="btn pri" id="save">${icon('save')}<span>Save</span></button></div>
   <div class="entry"><div id="fields"></div>
   <aside class="impact"><section class="card ai-card"><h3><span class="orb"></span>Impact before you save</h3><div id="impact"></div></section>
   <section class="card" style="margin-top:12px"><h3>${icon('info')} How suggestions are made</h3><ol class="small muted" style="margin:0;padding-left:18px;display:grid;gap:4px">
     <li>Same day, same ICT (HV and LV side of one transformer)</li><li>Same day, twin circuit, if both were in service</li><li>Two-day total split the way the partner meter split it</li>
     <li>Same-day bus balance at the average loss</li><li>Outage hours entered below</li><li>Neighbouring days, last</li></ol>
     <p class="small muted" style="margin:8px 0 0">If a suggestion matches a typing slip of the typed value (one digit, a digit missing or extra, two digits swapped, decimal point), the exact digits are offered first. A value that would make a register run backwards on either day is never offered.</p></section></aside></div>`;
  const f = $('#fields');
  // one card per section; inside it one row per bay, its import and export readings side by side
  f.innerHTML = GROUPS.map(([g, bays], gi) => `<section class="group egrp card" id="g-${gi}" data-g="${gi}" ${gi === 5 ? 'hidden' : ''}><header class="eg-h"><i class="gd" data-gd2="${gi}"></i><h2>${g}</h2><span class="eg-n">${bays.length} bay${bays.length > 1 ? 's' : ''} · import and export</span></header>
    ${bays.map(b => { const B = BAYS.find(x => x.bay === b) || { name: b }; return `<div class="ebay"><div class="eb-n"><b>${esc(B.name)}</b>${/^\d+$/.test(b) ? `<small>bay ${esc(b)}</small>` : ''}</div><div class="eb-f">${[b + 'I', b + 'E'].map(fieldHtml).join('')}</div></div>`; }).join('')}</section>`).join('') + auxHtml() + intrHtml() +
    `<div class="card" style="margin-top:12px"><label class="f">Note for this save (optional)<input id="note" placeholder="e.g. corrected from log book"></label></div>`;
  wire(main); refresh();
}

// the Google Form's own guidance for a column, matched by the question title (= sheet header)
function formHelp(k) {
  const t = String(S.header[CH[k].idx] || '').trim(); if (!t || !S.form) return '';
  const it = S.form.items.find(i => String(i.title).trim() === t);
  return it && it.help ? it.help : '';
}
function formBanner() {
  const f = S.form; if (!f || !(f.description || '').trim()) return '';
  return `<details class="banner formnote" open><summary>${icon('info')}<b>From the Google Form · ${esc(f.title || '')}</b></summary><div class="fn-b">${esc(f.description).replace(/\n/g, '<br>')}</div></details>`;
}
function fieldHtml(k) {
  const c = CH[k], v = E.work[k], help = formHelp(k);
  return `<div class="field" id="row-${k}" data-k="${k}">
    <div class="nm"><span class="io ${/I$/.test(k) ? 'i' : 'e'}">${/I$/.test(k) ? 'Import' : 'Export'}</span><small>column ${colLetter(c.idx)}${E.exists ? ' · row ' + E.ent.first.row : ''}</small>${help ? `<small class="fh">${esc(help)}</small>` : ''}</div>
    <input class="num" id="f-${k}" inputmode="decimal" autocomplete="off" value="${v == null ? '' : v}" aria-label="${esc(c.name)}" ${E.readonly ? 'readonly' : ''}>
    <div class="calc" id="c-${k}"></div><div class="live" id="l-${k}" aria-live="polite"></div><div class="msgs" id="m-${k}"></div><div class="tools" id="t-${k}"></div></div>`;
}
function auxHtml() {
  return `<div class="group" id="g-aux"><header>Station supply (MSEDCL) <span class="muted small" style="font-weight:400">· kWh meter, column AZ of the form. Checked on its own; not part of any balance.</span></header>${fieldHtml('AUX')}</div>`;
}
function pendingHtml() {
  let p = null; try { p = JSON.parse(sessionStorage.getItem('kea.settle') || 'null'); } catch { }
  if (!p || p.date !== E.d || !p.changes?.length || E.readonly) return '';
  E.pending = p.changes;
  return `<div class="banner ai" id="pend">${icon('wand')}<span><b>Settlement plan: ${p.changes.length} change${p.changes.length > 1 ? 's' : ''} proposed for this date</b> (${p.changes.map(c => esc(CH[c.k].name)).join(', ')}). Nothing is changed until you choose.</span>
    <span class="row"><button class="btn sm ai" id="pendGo">Review the changes</button><button class="btn ghost sm" id="pendX">Dismiss</button></span></div>`;
}
function intrRow(b) {
  const x = E.intr[b.bay], on = x.type !== 'No interruption', dis = E.readonly ? 'disabled' : '';
  return `<tr data-bay="${b.bay}"><td>${esc(b.name)}</td>
    <td><select data-f="type" ${dis} aria-label="Interruption on ${esc(b.name)}">${INTERRUPTION_TYPES.map(t => `<option ${t === x.type ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
    ${on ? `<td><input data-f="from" type="time" value="${esc((x.from || '').slice(-5))}" ${dis} aria-label="From"> <input data-f="to" type="time" value="${esc((x.to || '').slice(-5))}" ${dis} aria-label="To"></td>
    <td><input data-f="hours" class="num" style="width:72px" value="${esc(x.hours || '')}" ${dis} aria-label="Hours out"></td>
    <td><input data-f="relay" value="${esc(x.relay || '')}" ${dis} placeholder="relay / reason" aria-label="Relay or reason"></td>`
    : '<td colspan="3" class="muted small">in service all day</td>'}</tr>`;
}
function intrHtml() {
  return `<div class="group" id="g-intr"><header>${icon('flash')} Interruptions on this day <span class="muted small" style="font-weight:400">· default: no interruption. An outage tells the checks why a bay and its twin differ.</span></header>
  <div class="card" style="padding:6px 12px"><table class="tbl intr"><thead><tr><th>Bay</th><th>Interruption</th><th>From – to</th><th>Hours</th><th>Relay / reason</th></tr></thead><tbody>
  ${AUDIT_BAYS.map(intrRow).join('')}</tbody></table></div></div>`;
}

// ---------- changes, undo / redo ----------
function apply(changes, label) {
  changes = changes.filter(c => !same(c.from, c.to));
  if (!changes.length) return;
  E.hist.push({ changes, label }); E.fut = [];
  changes.forEach(c => { E.work[c.k] = c.to; if (c.reason !== undefined) E.reasons[c.k] = c.reason; });
  refresh(changes.map(c => c.k));
}
const set = (k, v, label, reason) => apply([{ k, from: E.work[k], to: v, reason }], label);
function undo() { const h = E.hist.pop(); if (!h) return; h.changes.forEach(c => E.work[c.k] = c.from); E.fut.push(h); refresh(h.changes.map(c => c.k)); toast('Undone: ' + h.label); }
function redo() { const h = E.fut.pop(); if (!h) return; h.changes.forEach(c => E.work[c.k] = c.to); E.hist.push(h); refresh(h.changes.map(c => c.k)); toast('Redone: ' + h.label); }

function wire(main) {
  main.append($('#actbar'));   // last in the page, so it rests at the bottom of the screen
  $('#dpick').onchange = e => { if (e.target.value) location.hash = '#/entry/' + e.target.value; };
  $('#undo').onclick = undo; $('#redo').onclick = redo;
  $$('.gnav [data-go]').forEach(b => b.onclick = () => document.getElementById(b.dataset.go)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  const more = $('#abmore'), bar = $('#actbar');
  more.onclick = () => { const o = bar.classList.toggle('open'); more.setAttribute('aria-expanded', o); };
  $('#abtools').addEventListener('click', e => { if (e.target.closest('button')) { bar.classList.remove('open'); more.setAttribute('aria-expanded', false); } });
  $('#abloss').onclick = () => {
    if (matchMedia('(min-width: 1201px)').matches) { $('#impact')?.closest('.card').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    modal(`<h3 style="margin-top:0">Impact before you save</h3><div class="impact-m">${$('#impact').innerHTML}</div><div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-close>Close</button></div>`);
  };
  $('#spare').onchange = e => { $('[data-g="5"]').hidden = !e.target.checked; };
  $('#applyAll').onclick = applyAll;
  $('#revertAll').onclick = () => {
    const ch = KEYS.filter(k => !same(E.work[k], E.base[k])).map(k => ({ k, from: E.work[k], to: E.base[k] }));
    if (!ch.length) return toast('Nothing to revert.');
    ch.forEach(c => E.reapply[c.k] = { v: c.from, reason: E.reasons[c.k] });
    apply(ch, `revert ${ch.length} value${ch.length > 1 ? 's' : ''}`); toast(`Reverted ${ch.length} value${ch.length > 1 ? 's' : ''} to the saved readings.`);
  };
  $('#reapplyAll').onclick = () => {
    const ch = Object.entries(E.reapply).filter(([k, r]) => !same(E.work[k], r.v)).map(([k, r]) => ({ k, from: E.work[k], to: r.v, reason: r.reason }));
    if (!ch.length) return toast('Nothing to re-apply.');
    apply(ch, `re-apply ${ch.length}`); toast(`Re-applied ${ch.length} value${ch.length > 1 ? 's' : ''}.`);
  };
  $('#save').onclick = save;
  if ($('#pend')) {
    $('#pendX').onclick = () => { sessionStorage.removeItem('kea.settle'); $('#pend').remove(); };
    $('#pendGo').onclick = () => reviewSet(E.pending.map(c => ({ k: c.k, from: E.work[c.k], to: c.v, reason: `Settlement plan: ${c.how}` })), 'settlement plan', () => { sessionStorage.removeItem('kea.settle'); $('#pend')?.remove(); });
  }
  let liveT = 0;
  $('#fields').addEventListener('input', e => {
    const inp = e.target.closest('input.num[id^="f-"]'); if (!inp) return;
    clearTimeout(liveT); liveT = setTimeout(() => live(inp.id.slice(2), num(inp.value)), 140);
  });
  const f = $('#fields');
  f.addEventListener('change', e => {
    const inp = e.target.closest('input.num[id^="f-"]'); if (!inp) return;
    const k = inp.id.slice(2), v = num(inp.value);
    if (Number.isNaN(v)) { toast('Enter a number, e.g. 1530956 or 2546527.61', 'bad'); inp.value = E.work[k] ?? ''; return; }
    set(k, v, `${CH[k].name} typed`, E.exists ? '' : undefined);
  });
  f.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.matches('input.num[id^="f-"]')) return;
    e.preventDefault(); const all = $$('input.num[id^="f-"]', f).filter(x => x.offsetParent); const i = all.indexOf(e.target); (all[i + 1] || all[i]).focus();
  });
  f.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b || E.readonly) return;
    const k = b.dataset.k;
    if (b.dataset.act === 'puse') { set(k, +b.dataset.v, `${CH[k].name}: from ${b.dataset.lab}`, `Same day ${b.dataset.lab}`); return; }
    if (b.dataset.act === 'use') { const s = E.sugs[k][+b.dataset.i]; set(k, s.v, `${CH[k].name}: suggestion`, s.how); toast(`${CH[k].name} set to ${reg(s.v)}. Undo with Ctrl+Z.`, 'good'); }
    if (b.dataset.act === 'revert') { E.reapply[k] = { v: E.work[k], reason: E.reasons[k] }; set(k, E.base[k], `${CH[k].name}: revert`); }
    if (b.dataset.act === 'reapply') { const r = E.reapply[k]; set(k, r.v, `${CH[k].name}: re-apply`, r.reason); }
  });
  const hov = e => { const b = e.target.closest('.sug[data-act=use]'); if (b) { const s = E.sugs[b.dataset.k]?.[+b.dataset.i]; if (s && b.dataset.k !== 'AUX') preview(b.dataset.k, s); } };
  const unhov = e => { if (e.target.closest('.sug[data-act=use]') && E._imp) impact(...E._imp); };
  f.addEventListener('mouseover', hov); f.addEventListener('focusin', hov); f.addEventListener('mouseout', unhov); f.addEventListener('focusout', unhov);
  f.addEventListener('input', e => { const r = e.target.closest('[data-reason]'); if (r) E.reasons[r.dataset.reason] = r.value; });
  f.addEventListener('change', e => {
    const tr = e.target.closest('tr[data-bay]'); if (!tr) return;
    const x = E.intr[tr.dataset.bay], fld = e.target.dataset.f; x[fld] = e.target.value;
    if (fld === 'type') { if (x.type === 'No interruption') Object.assign(x, { hours: '', from: '', to: '', relay: '' }); else if (!x.hours) x.hours = '24'; tr.outerHTML = intrRow(AUDIT_BAYS.find(b => b.bay === tr.dataset.bay)); }
    if ((fld === 'from' || fld === 'to') && x.from && x.to) { const [h1, m1] = x.from.split(':').map(Number), [h2, m2] = x.to.split(':').map(Number); let h = (h2 * 60 + m2 - h1 * 60 - m1) / 60; if (h < 0) h += 24; x.hours = h.toFixed(2); tr.querySelector('[data-f="hours"]').value = x.hours; }
    refresh();
  });
  document.onkeydown = e => {
    if (!location.hash.startsWith('#/entry') || !E) return;
    const inField = e.target.matches('input,textarea,select');
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !inField && (k === 'z' && !e.shiftKey)) { e.preventDefault(); undo(); }
    if ((e.ctrlKey || e.metaKey) && !inField && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); save(); }
  };
}

// ---------- checks, suggestions, impact ----------
const ov = () => ({ [E.d]: E.work });
function refresh(touched = []) {
  const a = E.ea, o = ov(), l7 = a.loading7(E.d), x = a.day(E.d, o);
  E.sugs = {}; E.checks = {};
  for (const c of CHANNELS) {
    const k = c.key, v = E.work[k], row = $('#row-' + k); if (!row) continue;
    const inp = $('#f-' + k); if (document.activeElement !== inp) inp.value = v == null ? '' : v;
    const checks = v == null && (c.kind === 'spare' || !E.exists) ? [] : a.checkReading(E.d, k, o);
    E.checks[k] = checks;
    const bad = checks.some(z => z.level === 'bad'), warn = checks.some(z => z.level === 'warn');
    const sugs = (bad || warn) && c.kind !== 'spare' ? a.suggestions(E.d, k, o).filter(s => !same(s.v, v)) : [];
    E.sugs[k] = sugs;
    const changed = !same(v, E.base[k]);
    row.classList.toggle('changed', changed); row.classList.toggle('flag-bad', bad); row.classList.toggle('flag-warn', !bad && warn);
    if (touched.includes(k)) { row.animate?.([{ boxShadow: '0 0 0 4px rgba(99,102,241,.25)' }, { boxShadow: '0 0 0 0 rgba(99,102,241,0)' }], { duration: 700, easing: 'ease-out' }); }
    const mw = x ? x.mw[k] : null, ref = l7.mw[k];
    $('#c-' + k).innerHTML = v == null ? '<span class="muted">–</span>' :
      `<b>${mw == null ? '–' : fmt(mw, 1)}</b> MW avg<br><span class="muted">7-day ${ref == null ? '–' : fmt(ref, 1)} MW · ${x && x.inc[k] != null ? fmt(x.inc[k], 2) + ' MWh' : ''}</span>${changed && E.exists ? `<br><span class="muted">saved ${E.base[k] == null ? 'blank' : reg(E.base[k])}</span>` : ''}`;
    $('#m-' + k).innerHTML = checks.map(z => `<div class="m"><span class="status ${z.level}">${z.level === 'bad' ? 'Check' : 'Note'}</span><span>${esc(z.text)}</span></div>`).join('') +
      (checks.length && v != null ? parHtml(k, x) : '') +
      (sugs.length && !E.readonly ? `<div class="sugs">${sugs.map((s, i) => sugChip(k, s, i)).join('')}</div>` : '') +
      (changed && E.exists && !E.readonly ? `<input data-reason="${k}" placeholder="Reason for the change" value="${esc(E.reasons[k] || '')}" style="min-height:30px;font-size:15px">` : '');
    $('#t-' + k).innerHTML = E.readonly ? '' :
      (changed && E.exists ? `<button class="btn ghost sm" data-act="revert" data-k="${k}" title="Put the saved value back" aria-label="Revert ${esc(c.name)}">${icon('revert')}</button>` : '') +
      (E.reapply[k] && !same(E.reapply[k].v, v) ? `<button class="btn ghost sm" data-act="reapply" data-k="${k}" title="Apply ${reg(E.reapply[k].v)} again" aria-label="Re-apply">${icon('redo')}</button>` : '');
  }
  auxRefresh();
  KEYS.forEach(k => { const l = $('#l-' + k); if (l) l.innerHTML = ''; });
  impact(x, l7);
  const n = KEYS.filter(k => !same(E.work[k], E.base[k])).length;
  $('#chg').textContent = n ? `${n} change${n > 1 ? 's' : ''} not saved` : (E.exists ? 'No changes' : '');
  $('#undo').disabled = !E.hist.length; $('#redo').disabled = !E.fut.length;
  $('#reapplyAll').disabled = !Object.keys(E.reapply).length; $('#revertAll').disabled = !E.exists || !n;
  $('#applyAll').disabled = E.readonly || !Object.entries(E.sugs).some(([k, s]) => s.length && E.checks[k].some(z => z.level === 'bad'));
  $('#save').disabled = E.readonly || (!n && JSON.stringify(E.intr) === E.intr0);
  // action bar: progress, live substation loss, a dot per section
  const need = CHANNELS.filter(c => c.kind !== 'spare' && c.kind !== 'coupler'), have = need.filter(c => E.work[c.key] != null).length;
  $('#prog').textContent = `${have}/${need.length}`; $('#progb').style.width = (100 * have / need.length) + '%';
  const L = x && have === need.length ? x.bal.SS.loss : null, lb = $('#abloss');
  lb.className = 'ab-loss ' + (L == null ? '' : Math.abs(L) < 1 ? 'good' : Math.abs(L) < 2 ? 'warn' : 'bad');
  lb.innerHTML = `SS loss <b class="num">${L == null ? '–' : L.toFixed(2) + ' %'}</b>`;
  const sv = $('#save span'); if (sv) sv.textContent = n ? `Save ${n}` : 'Save';
  GROUPS.slice(0, 5).forEach(([, bays], gi) => { const ks = bays.flatMap(b => [b + 'I', b + 'E']), dot = $(`[data-gd="${gi}"]`), d2 = $(`[data-gd2="${gi}"]`); if (!dot) return; if (d2) queueMicrotask(() => { d2.className = dot.className; });
    dot.className = 'gd ' + (ks.some(k => (E.checks[k] || []).some(z => z.level === 'bad')) ? 'bad' : ks.some(k => (E.checks[k] || []).some(z => z.level === 'warn')) ? 'warn' : ks.every(k => E.work[k] != null) ? 'good' : ''); });
}
const pct = v => v == null ? '–' : v.toFixed(2) + ' %';
const arrow = (a, b, dp = 2, u = ' %') => `<span class="num">${a == null ? '–' : a.toFixed(dp) + u}</span><span class="arrow">→</span><b class="num">${b == null ? '–' : b.toFixed(dp) + u}</b>`;
const inBal = (b, k) => BALANCES[b].imp.includes(k) || BALANCES[b].exp.includes(k);
const balKey = k => inBal('SS', k) ? 'ss' : inBal('B4', k) ? 'b4' : 'b2';
const balLab = k => ({ ss: 'SS', b4: '400 kV', b2: '220 kV' })[balKey(k)];
function sugChip(k, s, i) {
  const e = s.effect, ld = e.d ? e.d.mw : null, ln = e.n ? e.n.mw : null, ref = s.ref;
  const ok = v => ref == null || v == null || Math.abs(v - ref) <= Math.max(0.3 * ref, 10);
  const loadTxt = `${ld == null ? '–' : ld.toFixed(0)}${e.n ? ' / ' + (ln == null ? '–' : ln.toFixed(0)) : ''} MW`;
  return `<button class="sug" data-act="use" data-k="${k}" data-i="${i}" title="${esc(s.how)}">${s.exact ? icon('check') : icon('spark')}<b>${reg(s.v)}</b>
    <span class="how">${esc(s.how)}</span><span class="eff">${balLab(k)} ${pct(e.d0?.[balKey(k)])}→${pct(e.d?.[balKey(k)])} · load ${loadTxt}${ok(ld) && ok(ln) ? '' : ' <span style="color:var(--warn)">(7-day ' + ref.toFixed(0) + ')</span>'}</span></button>`;
}
export function changeSetHTML(cs) {
  const v = (x, dp, u) => x == null || !isFinite(x) ? '–' : x.toFixed(dp) + (u === '%' ? ' %' : ' ' + u);
  return `<div class="cset"><div class="small muted">Readings that change</div>${cs.readings.map(r => `<div class="row cs-r"><span>${esc(r.name)}</span><span><span class="num">${reg(r.from)}</span><span class="arrow">→</span><b class="num">${reg(r.v)}</b></span></div>`).join('')}
    ${cs.days.map(dd => `<div class="small muted" style="margin-top:10px">${fmtDate(dd.date)}${dd.next ? ' · next day, closed by the same reading' : ''}</div>
    ${dd.rows.filter(r => r.moved).map(r => `<div class="row cs-r ${r.loss ? (Math.abs(r.b ?? 99) < 1 ? 'good' : Math.abs(r.b ?? 99) < 2 ? 'warn' : 'bad') : ''}"><span>${esc(r.lab)}${r.ref != null ? ` <small class="muted">(7-day ${r.ref.toFixed(0)})</small>` : ''}</span><span><span class="num">${v(r.a, r.dp, r.u)}</span><span class="arrow">→</span><b class="num">${v(r.b, r.dp, r.u)}</b></span></div>`).join('') || '<div class="small muted">Nothing else moves.</div>'}`).join('')}</div>`;
}
function preview(k, s) {
  const el = $('#impact'); if (!el) return;
  el.innerHTML = `<div class="small" style="margin-bottom:6px"><b>If you use ${reg(s.v)}</b> <span class="muted">· ${esc(s.how)}</span></div>` + changeSetHTML(E.ea.changeSet(E.d, [{ k, v: s.v }], ov()));
}
function impact(x, l7) {
  E._imp = [x, l7];
  const a = E.ea, d0 = E.exists ? a.day(E.d) : null, nx = a.nextDate(E.d);
  const n0 = nx ? a.day(nx) : null, n1 = nx ? a.day(nx, ov()) : null;
  const el = $('#impact');
  const need = CHANNELS.filter(c => c.kind !== 'spare' && c.kind !== 'coupler'), have = need.filter(c => E.work[c.key] != null).length;
  if (!x || have < need.length) { el.innerHTML = `<p class="small muted">${!x ? 'The previous day must be entered first.' : `${have} of ${need.length} readings entered. The balance and loading appear when all are in.`}</p><div class="bar"><i style="width:${100 * have / need.length}%"></i></div>`; return; }
  const r = (lab, p, q, dp, u) => `<div class="row" style="justify-content:space-between;flex-wrap:nowrap"><span>${lab}</span><span>${arrow(p, q, dp, u)}</span></div>`;
  const ok = l => l == null ? 'bad' : Math.abs(l) < 1 ? 'good' : Math.abs(l) < 2 ? 'warn' : 'bad';
  el.innerHTML = `<div class="small muted" style="margin-bottom:6px">${E.exists ? 'Saved → with your changes' : 'With the values entered'} · ${fmtDate(E.d)}</div>
   <div class="impact">${r('Substation loss', d0?.bal.SS.loss, x.bal.SS.loss, 2, ' %')}${r('400 kV bus loss', d0?.bal.B4.loss, x.bal.B4.loss, 2, ' %')}${r('220 kV bus loss', d0?.bal.B2.loss, x.bal.B2.loss, 2, ' %')}${r('ICT loss', d0?.ict.loss, x.ict.loss, 2, ' %')}
   ${r('Average loading', d0?.loadMW, x.loadMW, 0, ' MW')}${r('ICT-1 loading', d0?.ictPct[0], x.ictPct[0], 0, ' %')}${r('ICT-2 loading', d0?.ictPct[1], x.ictPct[1], 0, ' %')}</div>
   <div class="row" style="margin:8px 0"><span class="status ${ok(x.bal.SS.loss)}">Substation ${ok(x.bal.SS.loss) === 'good' ? 'within band' : 'outside band'}</span>${l7.loadMW ? `<span class="small muted">7-day loading ${l7.loadMW.toFixed(0)} MW</span>` : ''}</div>
   ${nx ? `<div class="small muted" style="margin:10px 0 6px">Next day · ${fmtDate(nx)} (this reading closes it too)</div>${r('Substation loss', n0?.bal.SS.loss, n1?.bal.SS.loss, 2, ' %')}${r('Average loading', n0?.loadMW, n1?.loadMW, 0, ' MW')}` : ''}`;
}

function applyAll() {
  const ch = [];
  for (const [k, sugs] of Object.entries(E.sugs)) {
    if (k === 'AUX' || !sugs.length || !E.checks[k].some(z => z.level === 'bad')) continue;
    const s = sugs[0], e = s.effect, bk = balKey(k), gain = (v0, v1) => Math.abs(v1 ?? 99) <= Math.abs(v0 ?? 99) + 0.05;
    const better = Math.abs(e.d?.[bk] ?? 99) <= Math.abs(e.d0?.[bk] ?? 99) - 0.2 || s.exact;
    if (better && gain(e.d0?.[bk], e.d?.[bk]) && (!e.n || gain(e.n0?.[bk], e.n?.[bk]) || Math.abs(e.n[bk]) < 1)) ch.push({ k, from: E.work[k], to: s.v, reason: s.how });
  }
  if (!ch.length) return toast('No suggestion improves the balance on its own. Choose one by hand, or save with a reason.');
  reviewSet(ch, 'suggestion');
}
function reviewSet(ch, what, done) {
  const cs = E.ea.changeSet(E.d, ch.map(c => ({ k: c.k, v: c.to })), ov());
  modal(`<h3>${icon('wand')} Full set of changes</h3><p class="small muted" style="margin-top:-6px">Nothing is changed until you choose Use these. Every figure that moves is listed, for ${fmtDate(E.d)} and the day after.</p>
    <div style="max-height:56vh;overflow:auto">${changeSetHTML(cs)}${ch.map(c => `<div class="small muted" style="margin-top:6px">${esc(CH[c.k].name)}: ${esc(c.reason)}</div>`).join('')}</div>
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-close>Cancel</button><button class="btn pri" id="csok">${icon('check')} Use these ${ch.length}</button></div>`, (box, close) => {
    box.querySelector('#csok').onclick = () => { close(); apply(ch, `use ${ch.length} ${what}${ch.length > 1 && what === 'suggestion' ? 's' : ''}`); done?.(); toast(`Used ${ch.length} change${ch.length > 1 ? 's' : ''}. Revert all or Undo takes them back.`, 'good'); };
  });
}

// ---------- parallel elements, live effect, station supply ----------
function parHtml(k, x) {
  if (k === 'AUX') return '';
  const a = E.ea, o = ov(), pes = a.parallels(E.d, k, o); if (!pes.length) return '';
  const mine = x?.inc[k], f3 = v => v == null ? '–' : (v / 1000).toFixed(3);
  return `<div class="par"><div class="par-h">Same day · parallel elements <span class="muted">(this reading ${f3(mine)} MU)</span></div>${pes.map(pe => {
    const diff = pe.exp != null && mine != null ? mine - pe.exp : null, tol = pe.exp != null ? Math.max(pe.tolAbs, pe.tolRel * pe.exp) : 0;
    const st = !pe.usable ? `<span class="muted">${esc(pe.why)}</span>` : Math.abs(diff) <= tol ? '<span class="status good">agrees</span>' : `<span class="status warn">${diff > 0 ? '+' : ''}${f3(diff)} MU</span>`;
    const pv = a.val(a.prevDate(E.d), k, o), use = pe.usable && pe.exp != null && pv != null && !E.readonly && Math.abs(diff) > tol
      ? `<button class="btn ghost sm" data-act="puse" data-k="${k}" data-v="${+(pv + pe.exp).toFixed(2)}" data-lab="${esc(pe.label.toLowerCase())}" title="Use the value this element implies">Use ${reg(+(pv + pe.exp).toFixed(2))}</button>` : '';
    return `<div class="par-r"><span class="par-l"><b>${esc(pe.label)}</b><small>${esc(CH[pe.key].name)} · ${f3(pe.mu)} MU${pe.ratio ? ` × ${pe.ratio.toFixed(4)}` : ''}</small></span><span class="num">${pe.exp == null ? '–' : f3(pe.exp)}</span>${st}${use}</div>`;
  }).join('')}</div>`;
}
// as the value is typed: every loss that this register feeds, before → after, for this day and the next
function live(k, v) {
  const l = $('#l-' + k); if (!l) return;
  if (v == null || Number.isNaN(v) || same(v, E.work[k])) { l.innerHTML = ''; if (E._imp) impact(...E._imp); return; }
  if (k === 'AUX') { const pv = E.ea.val(E.ea.prevDate(E.d), 'AUX', ov()); l.innerHTML = pv == null ? '' : `<span class="lv">Use ${fmt(v - pv, 0)} kWh since the last reading</span>`; return; }
  const cs = E.ea.changeSet(E.d, [{ k, v }], ov());
  const chip = (r, nx) => { const cls = r.loss ? (Math.abs(r.b ?? 99) < 1 ? 'good' : Math.abs(r.b ?? 99) < 2 ? 'warn' : 'bad') : '';
    return `<span class="lv ${cls}">${nx ? '<i>next day</i> ' : ''}${esc(r.lab.replace(' loss', ''))} <span class="num">${r.a == null ? '–' : r.a.toFixed(r.dp)}</span>→<b class="num">${r.b == null ? '–' : r.b.toFixed(r.dp)}</b>${r.u === '%' ? ' %' : ' ' + r.u}</span>`; };
  l.innerHTML = cs.days.map(dd => dd.rows.filter(r => r.moved && (r.loss || (r.u === 'MW' && /average$/.test(r.lab)))).map(r => chip(r, dd.next)).join('')).join('');
  preview(k, { v, how: 'as typed' });
}
function auxRefresh() {
  const row = $('#row-AUX'); if (!row) return;
  const k = 'AUX', v = E.work[k], o = ov(), r = E.ea.auxCheck(E.d, o), inp = $('#f-AUX');
  if (document.activeElement !== inp) inp.value = v == null ? '' : v;
  const bad = r.checks.some(z => z.level === 'bad'), changed = !same(v, E.base[k]);
  row.classList.toggle('changed', changed); row.classList.toggle('flag-bad', bad);
  E.checks[k] = r.checks; E.sugs[k] = r.sugs.filter(s => !same(s.v, v)).map(s => ({ ...s, effect: {} }));
  $('#c-AUX').innerHTML = v == null ? '<span class="muted">–</span>' : `<b>${r.inc == null ? '–' : fmt(r.inc, 0)}</b> kWh<br><span class="muted">normal ${r.typ == null ? '–' : fmt(r.typ, 0)} kWh/day</span>`;
  $('#m-AUX').innerHTML = r.checks.map(z => `<div class="m"><span class="status ${z.level}">Check</span><span>${esc(z.text)}</span></div>`).join('') +
    (E.sugs[k].length && !E.readonly ? `<div class="sugs">${E.sugs[k].map((s, i) => `<button class="sug" data-act="use" data-k="AUX" data-i="${i}" title="${esc(s.how)}">${s.exact ? icon('check') : icon('spark')}<b>${reg(s.v)}</b><span class="how">${esc(s.how)}</span></button>`).join('')}</div>` : '') +
    (changed && E.exists && !E.readonly ? `<input data-reason="AUX" placeholder="Reason for the change" value="${esc(E.reasons.AUX || '')}" style="min-height:30px;font-size:15px">` : '');
  $('#t-AUX').innerHTML = E.readonly || !(changed && E.exists) ? '' : `<button class="btn ghost sm" data-act="revert" data-k="AUX" title="Put the saved value back" aria-label="Revert">${icon('revert')}</button>`;
}

// ---------- save ----------
async function save() {
  if (E.readonly) return;
  const changed = KEYS.filter(k => !same(E.work[k], E.base[k])).map(k => CH[k]);
  const intrChanged = JSON.stringify(E.intr) !== E.intr0;
  if (!changed.length && !intrChanged) return toast('Nothing to save.');
  if (!E.exists && CHANNELS.some(c => c.kind !== 'spare' && E.work[c.key] == null)) {
    const blanks = CHANNELS.filter(c => c.kind !== 'spare' && E.work[c.key] == null).map(c => c.name);
    if (!confirm(`${blanks.length} reading${blanks.length > 1 ? 's are' : ' is'} blank (${blanks.slice(0, 4).join(', ')}${blanks.length > 4 ? '…' : ''}). Save anyway?`)) return;
  }
  const open = KEYS.map(k => CH[k]).filter(c => (E.checks[c.key] || []).some(z => z.level === 'bad'));
  const go = async flagReasons => {
    const values = {}, reasons = {};
    (E.exists ? changed : KEYS.map(k => CH[k])).forEach(c => { values[c.idx] = E.work[c.key]; if (E.reasons[c.key]) reasons[c.idx] = E.reasons[c.key]; });
    const flags = open.map(c => ({ ch: c.name, value: E.work[c.key], check: E.checks[c.key].filter(z => z.level === 'bad').map(z => z.text).join('; '), reason: flagReasons[c.key] || '' }));
    const b = $('#save'); b.disabled = true; b.innerHTML = '<span>Saving…</span>';
    try {
      if (changed.length || !E.exists) { const r = await api.run('save', { date: E.d, values, reasons, flags, note: $('#note').value }); toast(`Saved ${fmtDate(E.d)}: ${r.changes} value${r.changes === 1 ? '' : 's'} written.`, 'good'); if (S.form?.confirmation) toast(S.form.confirmation, 'good', 6000); }
      if (intrChanged) { await api.run('saveInterruptions', { date: E.d, items: Object.entries(E.intr).filter(([, x]) => x.type !== 'No interruption').map(([bay, x]) => ({ bay, ...x })) }); toast('Interruptions saved.', 'good'); }
      await reload(); route();
    } catch (err) { toast(err.message, 'bad', 6000); b.disabled = false; b.innerHTML = icon('save') + '<span>Save</span>'; }
  };
  if (!open.length) return go({});
  modal(`<h3>${icon('alert')} ${open.length} reading${open.length > 1 ? 's' : ''} still look${open.length > 1 ? '' : 's'} wrong</h3>
    <p class="small muted">You can save them as entered. Give a reason for each; an engineer will review them in Review.</p>
    <form id="fr" style="display:grid;gap:10px">${open.map(c => `<label class="f">${esc(c.name)} · ${reg(E.work[c.key])}<span class="small muted">${esc(E.checks[c.key].filter(z => z.level === 'bad').map(z => z.text).join('; '))}</span><input name="${c.key}" required placeholder="Reason, e.g. checked on panel twice"></label>`).join('')}
    <div class="row" style="justify-content:flex-end"><button class="btn" type="button" data-close>Back to editing</button><button class="btn pri" type="submit">Save with reasons</button></div></form>`,
    (card, close) => { $('#fr', card).onsubmit = e => { e.preventDefault(); const fd = new FormData(e.target); close(); go(Object.fromEntries(fd)); }; });
}
