// The editor (engineer) or admin ticks the pages that viewers of this substation see.
import { $, $$, icon, esc, toast } from './ui.js';
import { api } from './api.js';
import { S } from './state.js';
import { top, viewerPages } from './app.js';

export function viewersPage(main) {
  main.innerHTML = top('Viewer pages', 'What a viewer of this substation sees') +
  `<section class="card"><p style="margin-top:0">A ticked page is open to viewers. Overview is always open. Editors and operators see every page.</p>
   <form id="vp"><div class="grid g2">${viewerPages().map(n => `<label class="row" style="gap:10px;min-height:44px"><input type="checkbox" name="${n.id}" ${S.hidden.includes(n.id) ? '' : 'checked'}> ${icon(n.ic)} <span>${esc(n.label)}</span></label>`).join('')}</div>
   <p class="small muted">This closes the page. The figures on pages that stay open are still seen by viewers.</p>
   <div class="row" style="justify-content:flex-end"><button class="btn pri">${icon('check')} Save</button></div></form></section>`;
  $('#vp').onsubmit = async e => { e.preventDefault(); const b = $('#vp .pri'); b.disabled = true;
    try { const r = await api.run('saveViewerPages', { hidden: $$('#vp input').filter(i => !i.checked).map(i => i.name) }); if (r.ok === false) throw new Error(r.error); S.hidden = r.hidden; toast('Saved. Viewers see it when they open the portal again.', 'good'); }
    catch (err) { toast(err.message, 'bad', 7000); } b.disabled = false; };
}
