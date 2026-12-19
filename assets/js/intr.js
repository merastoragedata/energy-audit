// Interruptions: the form used on Enter readings and on the Interruptions page.
// One record per bay and day (the date the interruption started), with the start and end as date and time,
// a type from a ready list, and a cause from a ready list or typed. Hours out are worked out from the times.
import { AUDIT_BAYS } from './channels.js';
import { $, esc, icon, modal, toast } from './ui.js';
import { fmtDate, addDays } from './engine.js';

export const TYPES = [
  'Planned shutdown', 'Emergency shutdown', 'Tripping (relay operated)', 'Hand tripped',
  'Tripped and auto-reclosed', 'Breaker / isolator problem', 'Bay on TBC', 'Bus split',
  'Line idle charged (no load)', 'Meter / CT / PT problem', 'Load shedding / grid instruction', 'Other',
];
export const CAUSES = {
  'Relay / protection': ['Distance protection Zone-1', 'Distance protection Zone-2', 'Distance protection Zone-3', 'Earth fault (E/F)', 'Over current (O/C)', 'Differential protection', 'Buchholz', 'PRV / OTI / WTI', 'Busbar protection', 'LBB / breaker failure', 'Over-voltage', 'Over-flux', 'Under-frequency'],
  'Line and equipment': ['Conductor snapping', 'Insulator failure / flashover', 'Jumper / clamp failure', 'Tree contact', 'Bird / animal fault', 'Lightning / bad weather', 'CT / PT failure', 'Breaker problem'],
  'Work': ['Maintenance under PTW', 'Testing / commissioning', 'CT / PT replacement', 'Meter replacement', 'Shutdown on request of other agency'],
};
const ALLC = Object.values(CAUSES).flat();
export const TYPE_TONE = t => /trip|emergency|fail|problem/i.test(t) ? 'bad' : /planned|work|ptw|tbc|idle|shed/i.test(t) ? 'info' : 'warn';

const pad = n => String(n).padStart(2, '0');
/** "2026-12-07T10:30" | "10:30" (on date d) → { d: "2026-12-07", t: "10:30" } */
export function split(v, d) {
  const s = String(v || '');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return { d: s.slice(0, 10), t: s.slice(11, 16) };
  if (/^\d{1,2}:\d{2}$/.test(s)) return { d, t: s.padStart(5, '0') };
  return { d, t: '' };
}
export function hoursOf(from, to) {
  if (!from || !to || from.length < 16 || to.length < 16) return '';
  const h = (new Date(to) - new Date(from)) / 36e5;
  return h > 0 ? (Math.round(h * 100) / 100).toFixed(2) : '';
}
export const span = (x, d) => { const a = split(x.from, d), b = split(x.to, d);
  if (!a.t && !b.t) return x.hours ? `${x.hours} h` : 'times not entered';
  const da = a.d !== d ? fmtDate(a.d).slice(0, 6) + ' ' : '', db = b.d !== a.d ? fmtDate(b.d).slice(0, 6) + ' ' : '';
  return `${da}${a.t || '–'} → ${db}${b.t || 'not restored'}`; };

/** One interruption as a card. actions: html for the buttons. */
export function card(bayName, x, d, actions = '') {
  const tone = TYPE_TONE(x.type || '');
  return `<div class="ir ${tone}"><div class="ir-h"><b>${esc(bayName)}</b><span class="status ${tone}">${esc(x.type)}</span></div>
    <div class="ir-b"><span class="ir-t num">${icon('clock')} ${esc(span(x, d))}</span>${x.hours ? `<span class="ir-hr num"><b>${esc(x.hours)}</b> h out</span>` : ''}</div>
    ${x.relay || x.ptw || x.remarks ? `<div class="ir-c">${x.relay ? `<span>${esc(x.relay)}</span>` : ''}${x.ptw ? `<span>PTW ${esc(x.ptw)}</span>` : ''}${x.remarks ? `<span class="muted">${esc(x.remarks)}</span>` : ''}</div>` : ''}
    ${actions ? `<div class="ir-a">${actions}</div>` : ''}</div>`;
}

/**
 * The form. x: the record ({} for a new one); opt: { date, bay, bays (allowed), fixedDate, title, onSave(it) , onDelete() }.
 * it = { date, bay, type, from, to, hours, relay, ptw, remarks }
 */
export function intrForm(x, opt) {
  const d = opt.date, a = split(x.from, d), b = split(x.to, x.from ? a.d : d), bays = opt.bays || AUDIT_BAYS;
  const isPreset = !x.relay || ALLC.includes(x.relay);
  modal(`<h3>${icon('flash')} ${esc(opt.title || (x.type ? 'Edit the interruption' : 'Record an interruption'))}</h3>
  <form id="fi" class="irf" autocomplete="off">
    <div class="irf-g2">
      <label class="f">Bay<select name="bay" required ${opt.bay && x.type ? 'disabled' : ''}>${bays.map(y => `<option value="${y.bay}" ${y.bay === (opt.bay || x.bay) ? 'selected' : ''}>${esc(y.name)}</option>`).join('')}</select></label>
      <label class="f">Type<select name="type" required>${TYPES.map(t => `<option ${t === x.type ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    </div>
    <fieldset class="irf-w"><legend>Out of service from</legend><div class="irf-g2"><label class="f">Date<input type="date" name="fd" value="${a.d}" ${opt.fixedDate ? `min="${d}" max="${d}"` : ''} required></label><label class="f">Time<input type="time" name="ft" value="${a.t}" required></label></div></fieldset>
    <fieldset class="irf-w"><legend>Back in service</legend><div class="irf-g2"><label class="f">Date<input type="date" name="td" value="${b.d}" min="${a.d}" max="${addDays(d, 10)}"></label><label class="f">Time<input type="time" name="tt" value="${b.t}"></label></div>
      <div class="irf-q"><button type="button" class="btn sm ghost" data-q="24">Whole day</button><button type="button" class="btn sm ghost" data-q="1">+1 h</button><button type="button" class="btn sm ghost" data-q="4">+4 h</button><button type="button" class="btn sm ghost" data-q="8">+8 h</button><button type="button" class="btn sm ghost" data-q="open">Not restored yet</button></div>
      <div class="irf-h">Hours out: <b class="num" id="irh">${x.hours || '–'}</b></div></fieldset>
    <label class="f">Cause / relay<select name="cause"><option value="">— choose —</option>${Object.entries(CAUSES).map(([g, l]) => `<optgroup label="${g}">${l.map(c => `<option ${c === x.relay ? 'selected' : ''}>${c}</option>`).join('')}</optgroup>`).join('')}<option value="__other" ${!isPreset ? 'selected' : ''}>Other (type it)</option></select></label>
    <label class="f irf-o" ${isPreset ? 'hidden' : ''}>Cause in your words<input name="other" value="${isPreset ? '' : esc(x.relay || '')}" placeholder="e.g. jumper hot spot attended"></label>
    <div class="irf-g2"><label class="f">PTW / permit no.<input name="ptw" value="${esc(x.ptw || '')}" placeholder="optional"></label><label class="f">Remarks<input name="remarks" value="${esc(x.remarks || '')}" placeholder="optional"></label></div>
    <div class="row irf-btn">${opt.onDelete ? `<button class="btn ghost" type="button" id="irdel">${icon('trash')} Remove</button>` : ''}<span class="sp"></span><button class="btn" type="button" data-close>Cancel</button><button class="btn pri">${icon('check')} ${opt.saveLabel || 'Done'}</button></div>
  </form>`, (cardEl, close) => {
    const f = $('#fi', cardEl), H = $('#irh', cardEl);
    const val = () => { const fd = f.fd.value, ft = f.ft.value, td = f.td.value, tt = f.tt.value;
      return { from: fd && ft ? `${fd}T${ft}` : '', to: td && tt ? `${td}T${tt}` : '' }; };
    const upd = () => { const v = val(); f.td.min = f.fd.value; const h = hoursOf(v.from, v.to); H.textContent = h || (v.from && !v.to ? 'still out' : '–'); H.classList.toggle('bad-t', !!(v.to && v.from && !h)); };
    f.addEventListener('input', upd); f.addEventListener('change', upd);
    f.cause.onchange = () => { const o = f.cause.value === '__other'; $('.irf-o', cardEl).hidden = !o; if (o) f.other.focus(); };
    cardEl.querySelectorAll('[data-q]').forEach(btn => btn.onclick = () => {
      const q = btn.dataset.q;
      if (q === 'open') { f.td.value = ''; f.tt.value = ''; upd(); return; }
      if (q === '24') { f.fd.value = f.fd.value || d; f.ft.value = '00:00'; f.td.value = addDays(f.fd.value, 1); f.tt.value = '00:00'; upd(); return; }
      if (!f.fd.value || !f.ft.value) { toast('Enter the start time first.'); f.ft.focus(); return; }
      const t = new Date(`${f.fd.value}T${f.ft.value}`); t.setHours(t.getHours() + +q);
      f.td.value = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; f.tt.value = `${pad(t.getHours())}:${pad(t.getMinutes())}`; upd(); });
    const del = $('#irdel', cardEl); if (del) del.onclick = () => { opt.onDelete(); close(); };
    f.onsubmit = async e => {
      e.preventDefault(); const v = val();
      if (v.to && v.from && !hoursOf(v.from, v.to)) { toast('Back in service must be after the start.', 'bad'); return; }
      const relay = f.cause.value === '__other' ? f.other.value.trim() : f.cause.value;
      const it = { date: f.fd.value, bay: f.bay.value, type: f.type.value, from: v.from, to: v.to, hours: hoursOf(v.from, v.to), relay, ptw: f.ptw.value.trim(), remarks: f.remarks.value.trim() };
      try { const r = await opt.onSave(it); if (r !== false) close(); } catch (err) { toast(err.message, 'bad'); }
    };
    upd();
  });
}
