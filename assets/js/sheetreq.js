// Changes made by hand in the maximum-loading Google Sheet. They wait here until the admin accepts them, corrects them
// or refuses them; until then the master database, and so every page and report, keeps the earlier value.
// Each one is run through the register's own checks (maxload.js): a check that can work out a better value offers it, and
// it goes into the "Accept as" box only when the admin presses it.
import { fmtDate, fmtDT } from './engine.js';
import { MAXEL } from './channels.js';
import { $, $$, esc, icon, toast } from './ui.js';
import { S, isAdmin } from './state.js';
import { api } from './api.js';
import { top, reload, route } from './app.js';
import { checks, withRows } from './maxload.js';
import { FIELDS, parse, ymL } from './maxreg.js';

const EL = Object.fromEntries(MAXEL.map(e => [e.id, e])), ok = v => v != null && v !== '' && Number.isFinite(+v);
const F7 = [...FIELDS, { k: 'avg', h: 'Average MW', u: 'MW', dp: 1 }];
const T = {};   // T[request id] = { field: text typed in "Accept as" }
const txt = (r, k) => !r ? '' : k === 'date' ? (r.date ? fmtDate(r.date) : '') : k === 'time' ? r.time || '' : ok(r[k]) ? String(+(+r[k]).toFixed(2)) : '';
const same = (a, b, k) => txt(a, k) === txt(b, k);

/** The month as it would be accepted: the sheet's values with the admin's corrections over them. */
function asOf(q) {
  const r = { ...(q.new || {}), el: q.el, ym: q.ym }, err = {}, d = T[q.id] || {}, fix = {};
  for (const k in d) { const p = parse(k, d[k], q.ym); if (p.err) err[k] = p.err; else { r[k] = p.v; if (!same({ [k]: p.v }, q.new, k)) fix[k] = p.v; } }
  return { r, err, fix };
}
const list = () => (S.sheetReq || []).map(q => { const [el, ym] = q.ref.split('|'); return { ...q, el, ym, e: EL[el] }; }).filter(q => q.e);
/** All waiting rows together: a new month is typed for every element at once, and pairs and buses are checked within it. */
const waiting = () => new Map(list().map(q => [q.ref, q.act === 'delete' ? null : asOf(q).r]));
/** The register's checks. In a changed month only the cells changed in the sheet are suspect, so a correction is offered for those alone:
 *  where MW was changed and it is the amps that disagree, the MW that fits the amps is offered. */
function find(q) {
  if (q.act === 'delete') return [];
  const { r } = asOf(q), cs = withRows(waiting(), () => checks(q.e, r, q.ym)); if (q.act === 'new') return cs;
  const chg = k => !same(q.old, q.new, k) || k in (T[q.id] || {});
  return cs.map(c => {
    if (!c.fix || Object.keys(c.fix).every(chg)) return c;
    if ('A' in c.fix && chg('MW') && ok(r.A) && ok(r.kV)) { const s = Math.sqrt(3) * r.kV * r.A / 1000, mw = Math.sqrt(Math.max(0, s * s - (+r.MVAr || 0) ** 2)); return { ...c, fix: { MW: +mw.toFixed(1) }, fixL: null }; }
    return { ...c, fix: null };
  });
}
const WHAT = { change: ['info', 'Changed'], new: ['good', 'New month'], delete: ['bad', 'Emptied'] };
const fixText = c => c.fixL || 'Use ' + Object.entries(c.fix).map(([k, v]) => k === 'date' ? fmtDate(v) : `${v} ${F7.find(x => x.k === k)?.u || ''}`).join(', ').trim();

function ckHtml(q, cs) {
  const L = cs.filter(c => c.lv !== 'info');
  if (q.act === 'delete') return `<div class="mr-ck warn"><div class="mr-ckt">The month was emptied in the sheet. Accepting removes it from the register; refusing writes it back into the sheet.</div></div>`;
  if (!L.length) return `<div class="sq-ok">${icon('check')} No remark: it agrees electrically, and with the energy audit, the rating, its pair and its bus.</div>`;
  return L.map(c => `<div class="mr-ck ${c.lv}"><div class="mr-ckt"><span class="status ${c.lv}">${c.lv === 'bad' ? 'Correct' : 'Look at'}</span> ${esc(c.t)}</div>${c.fix ? `<button class="btn sm ai" data-fix='${esc(JSON.stringify(c.fix))}' data-id="${q.id}">${icon('wand')} ${esc(fixText(c))}</button>` : ''}</div>`).join('');
}
function card(q) {
  const adm = isAdmin(), del = q.act === 'delete', d = T[q.id] || {}, [cl, lab] = WHAT[q.act];
  const rows = F7.filter(x => x.k !== 'avg' || !same(q.old, q.new, 'avg'));
  return `<section class="card sq" data-id="${q.id}"><header class="sq-h"><span class="status ${cl}">${lab}</span><b>${esc(q.e.name)}</b><a class="sq-m" href="#/maxsheet/m/${q.ym}">${ymL(q.ym)}</a><span class="sp"></span><span class="small muted">seen ${esc(fmtDT(q.seen))}</span></header>
    <div class="sq-b"><table class="sq-t"><thead><tr><th></th><th>Register<span class="sq-lg"> now</span></th><th><span class="sq-lg">In the s</span><span class="sq-sm">S</span>heet</th>${adm && !del ? '<th>Accept as</th>' : ''}</tr></thead><tbody>
    ${rows.map(x => { const ch = !same(q.old, q.new, x.k); return `<tr class="${ch ? 'ch' : ''}${x.k === 'date' ? ' sq-dt' : ''}"><th scope="row">${x.h}</th><td class="num">${esc(txt(q.old, x.k)) || '–'}</td><td class="num">${esc(txt(q.new, x.k)) || '–'}</td>${adm && !del ? `<td><input class="mr-in" data-k="${x.k}" value="${esc(x.k in d ? d[x.k] : txt(q.new, x.k))}" inputmode="${x.k === 'date' || x.k === 'time' ? 'numeric' : 'decimal'}" autocomplete="off" aria-label="${x.h}, accept as"></td>` : ''}</tr>`; }).join('')}</tbody></table>
    <div class="sq-c" aria-live="polite">${ckHtml(q, find(q))}</div></div>
    ${adm ? `<div class="sq-f"><span class="small bad-t" data-err></span><span class="sp"></span><button class="btn sm" data-no="${q.id}">${icon('undo')} <span>Refuse<span class="sq-lg">, put the sheet back</span></span></button><button class="btn pri sm" data-yes="${q.id}">${icon('check')} <span data-lab>${Object.keys(asOf(q).fix).length ? 'Accept corrected' : 'Accept'}</span></button></div>` : ''}</section>`;
}

export function sheetReqPage(main) {
  const L = list(), adm = isAdmin(), clean = L.filter(q => q.act !== 'delete' && !find(q).some(c => c.lv !== 'info'));
  main.innerHTML = top('Sheet approvals', 'Changes made in the maximum-loading Google Sheet, waiting for the admin') +
    (L.length ? `<section class="card sq-top"><div><b>${L.length} change${L.length > 1 ? 's' : ''} waiting.</b> <span class="muted">${adm ? 'The register keeps its value until you decide. A corrected value is written back into the sheet.' : 'The admin decides. Until then the register keeps its value.'}</span></div>
      ${adm && clean.length ? `<button class="btn sm" id="sqAll">${icon('check')} Accept the ${clean.length} without remarks</button>` : ''}</section>${L.map(card).join('')}`
      : `<section class="card empty">${icon('check')} Nothing is waiting. A change made by hand in the maximum-loading Google Sheet appears here; a change made on the portal goes to the sheet by itself.</section>`);
  const by = id => L.find(q => q.id === +id);
  const paint = q => { const c = $(`.sq[data-id="${q.id}"]`, main), a = asOf(q); $('.sq-c', c).innerHTML = ckHtml(q, find(q)); $('[data-lab]', c).textContent = Object.keys(a.fix).length ? 'Accept corrected' : 'Accept';
    const k = Object.keys(a.err)[0]; $('[data-err]', c).textContent = k ? `${F7.find(x => x.k === k).h}: ${a.err[k]}` : ''; $('[data-yes]', c).disabled = !!k;
    $$('.mr-in', c).forEach(i => { i.classList.toggle('sq-e', !!a.err[i.dataset.k]); i.classList.toggle('sq-x', i.dataset.k in a.fix); }); };
  const send = async (qs, yes, btn) => {
    const values = {}; for (const q of qs) { const a = asOf(q); if (yes && Object.keys(a.err).length) return; if (yes && Object.keys(a.fix).length) values[q.id] = a.fix; }
    btn.disabled = true;
    try { const j = await api.run('sheetDecide', { ids: qs.map(q => q.id), ok: yes, values }); if (j.ok === false) throw new Error(j.error); qs.forEach(q => delete T[q.id]);
      const n = j.n ?? qs.length; toast(!n ? 'Already decided, or undone in the sheet.' : yes ? `${n} change${n > 1 ? 's' : ''} accepted into the register.${j.kept ? ' Where the portal had changed the same value since, the portal value stays.' : ''}` : `Refused. The sheet is put back within a minute.`, n ? 'good' : 'info', 5000);
      await reload(); route(); }
    catch (err) { toast(err.message, 'bad', 7000); btn.disabled = false; } };
  main.oninput = ev => { const i = ev.target.closest('.sq .mr-in'); if (!i) return; const q = by(i.closest('.sq').dataset.id), d = T[q.id] || (T[q.id] = {});
    if (i.value.trim() === txt(q.new, i.dataset.k)) delete d[i.dataset.k]; else d[i.dataset.k] = i.value; paint(q); };
  main.onclick = ev => {
    const f = ev.target.closest('[data-fix]'); if (f) { const q = by(f.dataset.id), d = T[q.id] || (T[q.id] = {}), fx = JSON.parse(f.dataset.fix);
      for (const k in fx) { d[k] = txt(fx, k); const i = $(`.sq[data-id="${q.id}"] .mr-in[data-k="${k}"]`, main); if (i) i.value = d[k]; } paint(q); return; }
    const b = ev.target.closest('[data-yes],[data-no]'); if (b) send([by(b.dataset.yes || b.dataset.no)], !!b.dataset.yes, b); };
  const all = $('#sqAll'); if (all) all.onclick = () => send(L.filter(q => q.act !== 'delete' && !find(q).some(c => c.lv !== 'info')), true, all);
}
