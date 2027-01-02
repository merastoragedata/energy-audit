// DMS accounts: the same user list, roles and passwords as the DMS (Supabase epm.users).
// A change made here shows in DMS at once, and a change made in DMS shows here.
import { account, store } from './api.js';
import { $, esc, icon, toast, modal } from './ui.js';

const ROLE = { admin: 'Admin', user: 'User', viewer: 'Viewer' };
const PORTAL = { admin: 'Admin', user: 'Operator', viewer: 'View only' };
const badge = s => `<span class="status ${s === 'approved' ? 'good' : s === 'pending' ? 'warn' : 'bad'}">${esc(s === 'approved' ? 'Approved' : s === 'pending' ? 'Waiting' : 'Rejected')}</span>`;

/** Change my password: available to every DMS user. */
export function changePasswordDialog() {
  if (!account.linked) return toast('This sign-in uses a portal PIN, not a DMS account. Ask the admin to change it.', 'info', 5000);
  modal(`<h3>${icon('lock')} Change my password</h3><p class="small muted" style="margin:0 0 6px">The same password works in DMS and every portal.</p>
    <form id="cp" style="display:grid;gap:10px">
      <label class="f">Current password<input name="o" type="password" autocomplete="current-password" required></label>
      <label class="f">New password<input name="n" type="password" autocomplete="new-password" minlength="4" required></label>
      <label class="f">Confirm new password<input name="c" type="password" autocomplete="new-password" required></label>
      <p class="small" id="cp-e" style="color:var(--bad);margin:0;display:none"></p>
      <div class="row" style="justify-content:flex-end"><button class="btn" type="button" data-close>Cancel</button><button class="btn pri">Update password</button></div></form>`, (card, close) => {
    $('#cp', card).onsubmit = async e => {
      e.preventDefault(); const f = new FormData(e.target), er = $('#cp-e', card), b = e.target.querySelector('.pri');
      const show = m => { er.textContent = m; er.style.display = ''; };
      if (f.get('n') !== f.get('c')) return show('The new passwords do not match.');
      if (f.get('n') === f.get('o')) return show('The new password is the same as the current one.');
      b.disabled = true;
      try { await account.changePassword(f.get('o'), f.get('n')); close(); toast('DMS password updated.', 'good'); }
      catch (err) { show(err.message); } finally { b.disabled = false; }
    };
  });
}

/** Admin → Users: the DMS user list with add, role, approve/reject, reset password and delete. */
export async function epmUsersPanel(box, addBtn) {
  if (!account.isEpmAdmin) {
    box.innerHTML = `<p class="small muted">Users are managed with DMS accounts. Sign in with a DMS admin account to add users, change roles or reset passwords.</p>`;
    addBtn.style.display = 'none'; return;
  }
  const me = String(store.user?.id || '').toLowerCase();
  const draw = async () => {
    box.innerHTML = '<div class="skeleton" style="height:120px"></div>';
    let L;
    try { L = await account.users(); } catch (err) { box.innerHTML = `<p class="small">${esc(err.message)}</p>`; return; }
    const pend = L.filter(u => u.status === 'pending').length;
    box.innerHTML = `${pend ? `<p class="small" style="margin:0 0 8px"><b>${pend}</b> waiting for approval.</p>` : ''}
      <div class="tbl-wrap"><table class="tbl acc"><thead><tr><th>User ID</th><th>Name</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>
      ${L.map(u => { const fixed = u.id === 'admin' || u.id.toLowerCase() === me; return `<tr data-id="${esc(u.id)}">
        <td class="mono">${esc(u.id)}</td><td>${esc(u.name || '')}</td>
        <td><select data-role aria-label="Role of ${esc(u.id)}" ${fixed ? 'disabled' : ''}>${Object.keys(ROLE).map(r => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${ROLE[r]}</option>`).join('')}</select>
          <div class="small muted">here: ${PORTAL[u.role] || 'View only'}</div></td>
        <td>${u.status === 'pending' && !fixed ? `<button class="btn sm pri" data-st="approved">Approve</button> <button class="btn sm" data-st="rejected">Reject</button>`
          : u.status === 'rejected' && !fixed ? `${badge(u.status)} <button class="btn ghost sm" data-st="approved">Approve</button>` : badge(u.status)}</td>
        <td style="white-space:nowrap"><button class="btn ghost sm" data-reset>Reset password</button>${fixed ? '' : ` <button class="btn ghost sm" data-del aria-label="Delete ${esc(u.id)}">Delete</button>`}</td></tr>`; }).join('')}
      </tbody></table></div><p class="small muted" style="margin-top:8px">These are the DMS logins: a change here shows in every portal, and a change made elsewhere shows here. Roles here: DMS Admin = Admin, User = Operator, Viewer = view only.</p>`;
  };
  const act = async (fn, ok) => { try { await fn(); toast(ok, 'good'); } catch (err) { toast(err.message, 'bad'); } draw(); };
  box.onchange = e => { const s = e.target.closest('[data-role]'); if (!s) return; const id = s.closest('tr').dataset.id; act(() => account.save({ id, role: s.value }), `Role of ${id} changed.`); };
  box.onclick = e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return; const id = tr.dataset.id;
    const st = e.target.closest('[data-st]');
    if (st) return act(() => account.save({ id, status: st.dataset.st }), st.dataset.st === 'approved' ? `${id} approved.` : `${id} rejected.`);
    if (e.target.closest('[data-del]')) { if (confirm(`Delete user "${id}"?\n\nThe account is removed from every portal. This cannot be undone.`)) act(() => account.remove(id), `${id} deleted.`); return; }
    if (e.target.closest('[data-reset]')) modal(`<h3>Reset password: ${esc(id)}</h3><form id="rp" style="display:grid;gap:10px">
        <label class="f">New password<input name="p" type="password" autocomplete="new-password" minlength="4" required></label>
        <p class="small muted" style="margin:0">Tell the person the new password. It works in DMS and every portal; their open sessions end.</p>
        <div class="row" style="justify-content:flex-end"><button class="btn" type="button" data-close>Cancel</button><button class="btn pri">Reset</button></div></form>`, (card, close) => {
        $('#rp', card).onsubmit = e2 => { e2.preventDefault(); const p = new FormData(e2.target).get('p'); close(); act(() => account.save({ id, password: p }), `Password of ${id} reset.`); };
      });
  };
  addBtn.onclick = () => modal(`<h3>Add user</h3><form id="au" style="display:grid;gap:10px">
      <label class="f">User ID<input name="id" autocomplete="off" required></label>
      <label class="f">Name<input name="name" required></label>
      <label class="f">Password<input name="p" type="password" autocomplete="new-password" minlength="4" required></label>
      <label class="f">Role<select name="role">${Object.keys(ROLE).map(r => `<option value="${r}" ${r === 'user' ? 'selected' : ''}>${ROLE[r]} (here: ${PORTAL[r]})</option>`).join('')}</select></label>
      <p class="small muted" style="margin:0">This creates a DMS login that can sign in at once.</p>
      <div class="row" style="justify-content:flex-end"><button class="btn" type="button" data-close>Cancel</button><button class="btn pri">Add</button></div></form>`, (card, close) => {
      $('#au', card).onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target), id = String(f.get('id')).trim();
        try { const L = await account.users(); if (L.some(u => u.id.toLowerCase() === id.toLowerCase())) return toast(`User ID "${id}" already exists.`, 'bad'); } catch { }
        close(); act(() => account.save({ id, name: f.get('name'), role: f.get('role'), status: 'approved', password: f.get('p') }), `${id} added.`); };
    });
  await draw();
}
