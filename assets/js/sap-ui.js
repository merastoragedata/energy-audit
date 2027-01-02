// The "SAP file" section of the monthly page: take the energy audit sheet downloaded from SAP, show what goes where, give it back filled.
// The file is filled in this browser; each filled copy is saved as a version of its month, with the file as SAP gave it.
import { api } from './api.js';
import { S, isViewer } from './state.js';
import { AUDIT_BAYS } from './channels.js';
import { monthName } from './report.js';
import { reasonOf, inMonth } from './assess.js';
import { fmtDT } from './engine.js';
import { readSap, planSap, fillSap, norm, bayName } from './sap.js';
import { saveFile } from './pdf.js';
import { $, esc, icon, toast } from './ui.js';

const NK = 'kea.sapNames', names = () => { try { return JSON.parse(localStorage.getItem(NK) || '{}'); } catch { return {}; } };
let held = null, why = false;   // the file stays while the page is open, so its month can be opened without choosing it again
const label = ym => monthName(+ym.slice(0, 4), +ym.slice(5)), b64 = b => { let t = ''; for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(t); }, un64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0)), v = x => x == null ? '<span class="muted">–</span>' : x;

export const sapHtml = () => `<details class="card xsec" id="sapSec" ${held && !isViewer() ? 'open' : ''}><summary><h3>${icon('down')} SAP energy audit file</h3><span class="small muted" id="sapN">${isViewer() ? 'saved copies' : 'upload, fill, download'}</span></summary>
  ${isViewer() ? '' : `<p class="small muted">Choose the energy audit sheet downloaded from SAP. Each bay is found by its name, in any order. Only the current readings and the assessment are filled; everything else stays as SAP gave it. The file you download is also saved here as a new version.</p>
  <div class="row"><input type="file" id="sapFile" class="vh" accept=".xlsx,.xlsm,.xls,.csv,.txt,.tsv"><label class="btn" for="sapFile">${icon('plus')} Choose the SAP file</label><span class="small muted" id="sapName">${held ? esc(held.name) : ''}</span></div>`}<div id="sapOut" aria-live="polite"></div><div id="sapOld"></div></details>`;

export function sapWire(r, months) {
  const ym = r.end.slice(0, 7), out = $('#sapOut'), by = Object.fromEntries(r.rows.map(x => [x.key, x]));
  const plan = () => planSap(held.f, r, { names: names(), reasons: Object.fromEntries(AUDIT_BAYS.map(b => [b.bay, reasonOf(S.assess, b.bay, ym)])) });
  // the saved versions of this month: never removed, the newest first
  const olds = (L, err) => { const box = $('#sapOld'); if (!box) return; $('#sapN').textContent = L?.length ? `${L.length} saved ${L.length === 1 ? 'copy' : 'copies'}` : isViewer() ? 'no saved copy' : 'upload, fill, download';
    box.innerHTML = err ? `<p class="small bad-t">The saved copies could not be read: ${esc(err)}</p>` : !L.length ? (isViewer() ? '<p class="small muted">No filled file is saved for this month.</p>' : '') : `<h4>Saved copies of ${esc(label(ym))}</h4><div class="scroll"><table class="tbl stk"><thead><tr><th>Version</th><th>Saved</th><th>File</th><th class="r">Bays filled</th><th class="r">Assessment, MWh</th><th></th></tr></thead><tbody>${L.map(x => `<tr data-sv="${x.v}"><td><b>Version ${x.v}</b></td><td data-l="Saved"><span>${fmtDT(x.at)}<br><small class="muted">${esc(x.by || '')}</small></span></td><td data-l="File"><span>${esc(x.name)}</span></td><td class="r num" data-l="Bays filled">${x.info?.filled ?? '–'}</td><td class="r num" data-l="Assessment, MWh">${x.info?.mwh ? +(+x.info.mwh).toFixed(3) : '–'}</td><td class="r xsec-b"><button class="btn sm" type="button" data-sg="filled" data-id="${x.id}">Filled file</button> <button class="btn sm ghost" type="button" data-sg="sap" data-id="${x.id}">As from SAP</button></td></tr>`).join('')}</tbody></table></div>`;
    box.onclick = async e => { const b = e.target.closest('[data-sg]'); if (!b) return; const x = L.find(z => String(z.id) === b.dataset.id); b.disabled = true;
      try { const j = await api.run('sapFile', { id: x.id, which: b.dataset.sg }); if (j.ok === false) throw new Error(j.error); const dot = x.name.lastIndexOf('.'), n = dot > 0 ? [x.name.slice(0, dot), x.name.slice(dot)] : [x.name, '']; saveFile(new Blob([un64(j.data)], { type: 'application/octet-stream' }), `${n[0]} - ${label(ym)} - ${b.dataset.sg === 'sap' ? 'from SAP, ' : ''}version ${x.v}${n[1]}`); } catch (err) { toast(err.message, 'bad', 6000); } b.disabled = false; }; };
  api.run('sapList', { ym }).then(j => j.ok === false ? olds([], j.error) : olds(j.rows), e => olds([], e.message));
  if (isViewer()) return;
  const draw = () => {
    if (!held) { out.innerHTML = ''; return; }
    if (held.err) { out.innerHTML = `<div class="alert" role="alert">${icon('alert')}<div>${esc(held.err)}</div></div>`; return; }
    const p = plan(), filled = p.rows.filter(x => Object.keys(x.set).length), asm = filled.some(x => x.reason), warn = p.rows.filter(x => x.notes.length).length;
    if (p.stop) {
      const has = months.includes(p.fileYm); out.innerHTML = `<div class="alert" role="alert">${icon('alert')}<div><b>This file is for ${esc(label(p.fileYm))}, and the page shows ${esc(label(ym))}.</b> Nothing was filled. ${has ? '' : 'The portal has no month-end readings for that month.'}${has ? `<div style="margin-top:10px"><button class="btn" type="button" id="sapMonth">Open ${esc(label(p.fileYm))}</button></div>` : ''}</div></div>`;
      if (has) $('#sapMonth').onclick = () => { location.hash = '#/report/' + p.fileYm; }; return;
    }
    out.innerHTML = `<p><b>${filled.length} of ${p.rows.length} rows will be filled.</b>${warn ? ` <span class="warn-t">${warn} to check.</span>` : ''}</p>
      ${[...p.notes, p.absent.length ? `Not in this file: ${p.absent.map(bayName).join(', ')}.` : ''].filter(Boolean).map(t => `<p class="small warn-t">${esc(t)}</p>`).join('')}
      <div class="scroll"><table class="tbl sapt stk"><thead><tr><th>Name in SAP</th><th>Bay</th><th class="r">Import current</th><th class="r">Import assessment</th><th class="r">Export current</th><th class="r">Export assessment</th></tr></thead><tbody>${p.rows.map(x => `<tr><td><b>${esc(x.name)}</b>${x.notes.map(t => `<small class="warn-t">${esc(t)}</small>`).join('')}</td>
        <td data-l="Bay">${x.bay && !names()[norm(x.name)] ? esc(bayName(x.bay)) : `<select data-sn="${esc(x.name)}" aria-label="Bay of ${esc(x.name)}"><option value="">Leave blank</option>${AUDIT_BAYS.filter(b => by[b.bay + 'I']).map(b => `<option value="${b.bay}" ${b.bay === x.bay ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>`}</td>
        ${[['Import-Curr', 'Import current'], ['Import-Assm', 'Import assessment'], ['Export-Curr', 'Export current'], ['Export-Assm', 'Export assessment']].map(([h, l]) => `<td class="r num" data-l="${l}">${v(x.set[h])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${asm ? `<label class="row sw xsec-c"><input type="checkbox" id="sapWhy" ${why ? 'checked' : ''}> Also write the reason for the assessment (SAP's own column, 40 characters)</label>` : ''}
      <div class="row" style="margin-top:12px"><button class="btn pri" type="button" id="sapGo" ${filled.length ? '' : 'disabled'}>${icon('down')} Download the filled file</button></div>`;
    out.querySelectorAll('[data-sn]').forEach(s => { s.onchange = () => { const n = names(); s.value ? n[norm(s.dataset.sn)] = s.value : delete n[norm(s.dataset.sn)]; localStorage.setItem(NK, JSON.stringify(n)); draw(); }; });
    if ($('#sapWhy')) $('#sapWhy').onchange = e => { why = e.target.checked; };
    $('#sapGo').onclick = async ev => {
      const go = ev.currentTarget; go.disabled = true;
      try {
        const b = await fillSap(held.f, p, { reason: why }); let msg, bad;
        const A = inMonth(S.assess, ym), info = { filled: filled.length, of: p.rows.length, mwh: A.reduce((t, x) => t + x.mwh, 0), assess: A.map(({ k, from, to, mwh, reason }) => ({ k, from, to, mwh, reason })) };
        try { const j = await api.run('sapSave', { ym, name: held.name, info, filled: b64(b), sap: b64(held.raw) }); if (j.ok === false) throw new Error(j.error); olds(j.rows); msg = j.same ? `It is the same as version ${j.v}, already saved.` : `Saved as version ${j.v}.`; }
        catch (e) { bad = true; msg = `It could NOT be saved in the portal: ${e.message}`; }
        saveFile(new Blob([b], { type: held.type || 'application/octet-stream' }), held.name); toast(`${held.name} is filled. ${msg}`, bad ? 'bad' : 'good', bad ? 9000 : 6000);
      } catch (e) { toast('Could not fill the file: ' + e.message, 'bad', 6000); } go.disabled = false;
    };
  };
  $('#sapFile').onchange = async e => {
    const x = e.target.files[0]; if (!x) return; held = { name: x.name, type: x.type }; $('#sapName').textContent = x.name; out.innerHTML = '<p class="small muted">Reading the file…</p>';
    try { held.raw = new Uint8Array(await x.arrayBuffer()); held.f = await readSap(held.raw); } catch (err) { held.err = err.message; } e.target.value = ''; draw();
  };
  draw();
}
