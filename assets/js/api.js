// Data service client. Live mode talks to the Apps Script web app; demo mode keeps
// everything in this browser. The service URL is entered once and kept in localStorage.
import { demoRows, demoMax, demoMeters, demoForm } from './demo.js';
import { N_VALS, CHANNELS, AUX } from './channels.js';
import { SUPABASE } from './config.js';

const LS = { url: 'kea.serviceUrl', token: 'kea.token', user: 'kea.user', demo: 'kea.demo' };
export const store = {
  get url() { return localStorage.getItem(LS.url) || ''; }, set url(v) { localStorage.setItem(LS.url, v); },
  // signed in: kept for this tab only, or on this device when "Remember me" was ticked
  get remember() { return localStorage.getItem('kea.remember') === '1'; }, set remember(v) { v ? localStorage.setItem('kea.remember', '1') : localStorage.removeItem('kea.remember'); },
  get token() { return (this.remember ? localStorage : sessionStorage).getItem(LS.token) || ''; },
  set token(v) { const s = this.remember ? localStorage : sessionStorage; if (v) s.setItem(LS.token, v); else { localStorage.removeItem(LS.token); sessionStorage.removeItem(LS.token); } },
  get user() { try { return JSON.parse((this.remember ? localStorage : sessionStorage).getItem(LS.user)); } catch { return null; } },
  set user(v) { const s = this.remember ? localStorage : sessionStorage; if (v) s.setItem(LS.user, JSON.stringify(v)); else { localStorage.removeItem(LS.user); sessionStorage.removeItem(LS.user); } },
  get lastName() { return localStorage.getItem('kea.lastName') || ''; }, set lastName(v) { v ? localStorage.setItem('kea.lastName', v) : localStorage.removeItem('kea.lastName'); },
  get demo() { return sessionStorage.getItem(LS.demo) === '1'; }, set demo(v) { sessionStorage.setItem(LS.demo, v ? '1' : '0'); },
  // Until the user says otherwise: show the sheet's original readings, and keep every change in this browser only.
  get localOnly() { return localStorage.getItem('kea.keepLocal') === '1'; }, set localOnly(v) { localStorage.setItem('kea.keepLocal', v ? '1' : '0'); localStorage.removeItem('kea.localOnly'); },
  // Supabase is the master database once the first import from the sheet has finished
  get master() { return localStorage.getItem('kea.master') === '1'; }, set master(v) { v ? localStorage.setItem('kea.master', '1') : localStorage.removeItem('kea.master'); },
  get original() { return localStorage.getItem('kea.showOriginal') === '1'; }, set original(v) { localStorage.setItem('kea.showOriginal', v ? '1' : '0'); localStorage.removeItem('kea.original'); },
};
const JK = 'kea.localJournal';
/** Send the changes kept on this device to the sheet, oldest first. Stops at the first refusal; what was sent is removed. */
export async function sendJournal() {
  const J = journal.get(); let n = 0;
  for (const e of J) {
    try { const r = store.master && store.user?.sess ? await sb(e.action, e.body) : await call(e.action, e.body); if (r && r.ok === false) throw new Error(r.error); n++; }
    catch (err) { localStorage.setItem(JK, JSON.stringify(J.slice(n))); throw new Error(`${n} of ${J.length} sent. Stopped at a change for ${e.body?.date || e.action}: ${err.message}`); }
  }
  journal.clear(); return n;
}
export const journal = {
  get() { try { return JSON.parse(localStorage.getItem(JK)) || []; } catch { return []; } },
  add(e) { const j = this.get(); j.push(e); localStorage.setItem(JK, JSON.stringify(j)); },
  clear() { localStorage.removeItem(JK); },
};
const WRITES = new Set(['save', 'saveInterruptions', 'resolveFlag', 'resolveFlags', 'saveSettings', 'saveMaxLoad', 'savePlan']);

async function call(action, body = {}) {
  if (!store.url) throw new Error('Data service is not connected.');
  const res = await fetch(store.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: store.token, sess: store.user?.sess || '', ...body }) });
  const j = await res.json();
  if (!j.ok) { const e = new Error(j.error || 'Request failed'); e.auth = j.auth; throw e; }
  return j;
}

// ----- demo backend (browser only) -----
const demo = {
  db: null,
  init() {
    if (this.db) return;
    const saved = sessionStorage.getItem('kea.demoDb');
    this.db = saved ? JSON.parse(saved) : { rows: demoRows(), log: [], flags: [], intr: [], plan: [], settings: demoMeters(), users: [{ name: 'Admin', role: 'Admin', active: true }, { name: 'Operator', role: 'Operator', active: true }, { name: 'Engineer', role: 'Engineer', active: true }] };
  },
  persist() { if (!this.ext) sessionStorage.setItem('kea.demoDb', JSON.stringify(this.db)); },
  async handle(action, b, ext, user) {
    if (ext) this.ext = true; else { this.ext = false; this.init(); await new Promise(r => setTimeout(r, 250)); }
    const db = ext || this.db, u = user || store.user || { name: 'Admin', role: 'Admin' };
    const stamp = () => new Date().toISOString();
    switch (action) {
      case 'data': if (!db.maxload) { const own = !ext && localStorage.getItem('kea.demoMax'); db.maxload = own ? JSON.parse(own) : demoMax(db.rows); db.maxSrc = own ? 'imported' : 'demo'; this.persist(); } return { ok: true, user: u, maxload: db.maxload, maxSrc: db.maxSrc || 'demo', rows: db.rows, settings: { rows: db.settings }, interruptions: { rows: db.intr }, flags: { rows: db.flags }, plan: { rows: db.plan }, target: 'Demo data (this browser only)', header: CHANNELS.map(c => c.name).concat(AUX.name), form: demoForm() };
      case 'save': {
        let r = db.rows.find(x => x.date === b.date), changes = 0;
        if (!r) { r = { row: db.rows.length + 2, ts: stamp(), by: u.name, date: b.date, vals: Array(N_VALS).fill(null) }; db.rows.push(r); db.rows.sort((a, z) => a.date.localeCompare(z.date)); }
        for (const [i, v] of Object.entries(b.values)) if (r.vals[i] !== v) { db.log.push({ Time: stamp(), User: u.name, Action: 'edit', Date: b.date, Cell: 'col ' + i, 'Old value': r.vals[i], 'New value': v, Reason: (b.reasons || {})[i] || b.note || '' }); r.vals[i] = v; changes++; }
        (b.flags || []).forEach(f => db.flags.push({ _row: db.flags.length + 2, Time: stamp(), User: u.name, Date: b.date, Channel: f.ch, Value: f.value, Check: f.check, Reason: f.reason, Status: 'Open' }));
        this.persist(); return { ok: true, row: r.row, changes };
      }
      case 'saveInterruptions': db.intr = db.intr.filter(x => x.Date !== b.date).concat(b.items.map(it => ({ Id: Math.random().toString(36).slice(2, 8), Date: b.date, Bay: it.bay, Type: it.type, From: it.from, To: it.to, 'Hours out': it.hours, 'Relay / reason': it.relay, 'PTW / permit': it.ptw, Remarks: it.remarks, User: u.name }))); this.persist(); return { ok: true };
      case 'resolveFlags': { for (const f of db.flags) if (b.rows.includes(f._row)) { f.Status = b.status; f['Reviewed by'] = u.name; } this.persist(); return { ok: true }; }
      case 'resolveFlag': { const f = db.flags.find(x => x._row === b.row); if (f) { f.Status = b.status; f['Reviewed by'] = u.name; } this.persist(); return { ok: true }; }
      case 'users': if (b.op === 'list') return { ok: true, users: db.users }; { const x = db.users.find(z => z.name.toLowerCase() === b.user.name.toLowerCase()); if (x) Object.assign(x, { role: b.user.role || x.role, active: b.user.active ?? x.active }); else db.users.push({ name: b.user.name, role: b.user.role || 'Operator', active: true }); this.persist(); return { ok: true }; }
      case 'log': return { ok: true, rows: db.log.slice(-500) };
      case 'saveSettings': for (const [k, v] of Object.entries(b.settings)) { const x = db.settings.find(z => z.Key === k); x ? (x.Value = v) : db.settings.push({ Key: k, Value: v }); } this.persist(); return { ok: true };
      case 'saveMaxLoad': if (b.replace) { if (u.role !== 'Admin') return { ok: false, error: 'Only the admin can import the whole register.' }; db.maxload = []; }
        for (const it of b.items) { const i = db.maxload.findIndex(z => z.el === it.el && z.ym === it.ym); const row = { ...it, by: u.name }; i >= 0 ? (db.maxload[i] = row) : db.maxload.push(row); }
        if (!ext) { db.maxSrc = 'imported'; try { localStorage.setItem('kea.demoMax', JSON.stringify(db.maxload)); } catch {} }
        this.persist(); return { ok: true, n: b.items.length };
      case 'savePlan': { const it = b.item; if (!it.Id) { it.Id = Math.random().toString(36).slice(2, 8); it.Status = 'Requested'; it['Requested by'] = u.name; db.plan.push(it); } else Object.assign(db.plan.find(z => z.Id === it.Id) || {}, it); this.persist(); return { ok: true, id: it.Id }; }
    }
    return { ok: false, error: 'Unknown action' };
  },
};

// The data service link, from Supabase (so nobody has to type it). Only an Apps Script /exec link is accepted.
const SVC_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;
export async function serviceUrl() {
  try {
    const r = await fetch(`${SUPABASE.url}/rest/v1/kea_config?key=eq.service_url&select=value`, { headers: { apikey: SUPABASE.key }, cache: 'no-store' });
    if (r.ok) { const v = ((await r.json())[0] || {}).value; if (v && SVC_RE.test(v.trim())) { store.url = v.trim(); return store.url; } }
  } catch { }
  return store.url;   // offline or not set yet: the link this browser used last
}

// ----- DMS accounts (Supabase, shared with the DMS) -----
/** The password fingerprint the DMS uses; both portals must compute it the same way. */
export function epmHash(p) { let h = 0; for (let i = 0; i < p.length; i++) { h = ((h << 5) - h) + p.charCodeAt(i); h |= 0; } return 'h' + Math.abs(h).toString(36); }
export async function rpc(fn, args) {
  let r;
  try { r = await fetch(`${SUPABASE.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SUPABASE.key, 'Content-Type': 'application/json' }, body: JSON.stringify(args) }); }
  catch { throw new Error('Cannot reach the account service. Check the internet connection.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) { const e = new Error(j.error || j.message || `Account service error (${r.status}).`); e.auth = !!j.auth; throw e; }
  return j;
}
let DEMO_USERS = null;
const demoUsers = () => DEMO_USERS ||= [{ id: 'admin', name: 'Admin', role: 'admin', status: 'approved' }, { id: 'operator', name: 'Operator', role: 'user', status: 'approved' }, { id: 'viewer1', name: 'Viewer One', role: 'viewer', status: 'approved' }, { id: 'newjoin', name: 'New Joinee', role: 'user', status: 'pending' }];
export const account = {
  /** True when the signed-in person has a DMS account this portal can manage. */
  get linked() { return !!(store.user && (store.user.sess || store.demo)); },
  get isEpmAdmin() { return store.demo ? store.user?.role === 'Admin' : store.user?.epmRole === 'admin'; },
  async register(id, name, password) { if (!password || password.length < 4) throw new Error('Password: at least 4 characters.'); const j = await rpc('kea_register', { p_id: id, p_name: name, p_hash: epmHash(password) }); if (j && j.ok === false) throw new Error(j.error); return j; },
  async users() { if (store.demo) return demoUsers().map(u => ({ ...u })); return (await rpc('kea_users', { p_session: store.user.sess })).users; },
  async save({ id, name = null, role = null, status = null, password = null }) {
    if (store.demo) { const L = demoUsers(), u = L.find(x => x.id.toLowerCase() === String(id).toLowerCase());
      if (u) Object.assign(u, ...[name && { name }, role && { role }, status && { status }].filter(Boolean)); else { if (!password) throw new Error('Set a password for the new user.'); L.push({ id, name: name || id, role: role || 'user', status: status || 'approved' }); } return; }
    await rpc('kea_user_save', { p_session: store.user.sess, p_id: id, p_name: name, p_role: role, p_status: status, p_hash: password ? epmHash(password) : null });
  },
  async setServiceUrl(url) { await rpc('kea_set_service_url', { p_session: store.user.sess, p_url: url }); store.url = url.trim(); },
  async remove(id) { if (store.demo) { DEMO_USERS = demoUsers().filter(u => u.id !== id); return; } await rpc('kea_user_delete', { p_session: store.user.sess, p_id: id }); },
  async changePassword(oldP, newP) { if (store.demo) return; await rpc('kea_change_password', { p_session: store.user.sess, p_old_hash: epmHash(oldP), p_new_hash: epmHash(newP) }); },
};

/** Whether the Supabase master is on (read once per page load; the last answer is kept on this device). */
export async function masterState() {
  try { const r = await fetch(`${SUPABASE.url}/rest/v1/rpc/kea_master_state`, { method: 'POST', headers: { apikey: SUPABASE.key, 'Content-Type': 'application/json' }, body: '{}' });
    if (r.ok) { const j = await r.json(); store.master = !!j.on; } } catch { }
  return store.master;
}
const EPM_ROLE = { admin: 'Admin', user: 'Operator', viewer: 'Viewer' };
let pokeT = 0;
/** Ask the data service to copy the changes to the Google Sheet now (it also does so each minute). */
function pokeBackup() { clearTimeout(pokeT); pokeT = setTimeout(() => { if (store.url) call('syncNow').catch(() => { }); }, 400); }
async function sb(action, b) {
  const s = store.user.sess;
  switch (action) {
    case 'data': return rpc('kea_data', { p_session: s });
    case 'log': return rpc('kea_log_read', { p_session: s });
    case 'save': { const j = await rpc('kea_save', { p_session: s, p_date: b.date, p_values: b.values || {}, p_reasons: b.reasons || {}, p_flags: b.flags || [], p_note: b.note || '' }); pokeBackup(); return j; }
    case 'saveInterruptions': { const j = await rpc('kea_save_intr', { p_session: s, p_date: b.date, p_items: b.items || [] }); pokeBackup(); return j; }
    case 'resolveFlag': { const j = await rpc('kea_resolve_flags', { p_session: s, p_ids: [b.row], p_status: b.status }); pokeBackup(); return j; }
    case 'resolveFlags': { const j = await rpc('kea_resolve_flags', { p_session: s, p_ids: b.rows, p_status: b.status }); pokeBackup(); return j; }
    case 'saveSettings': { const j = await rpc('kea_save_settings', { p_session: s, p_settings: b.settings || {} }); pokeBackup(); return j; }
    case 'savePlan': { const j = await rpc('kea_save_plan', { p_session: s, p_item: b.item || {} }); pokeBackup(); return j; }
    case 'sheetDecide': { const j = await rpc('kea_sheet_decide', { p_session: s, p_ids: b.ids || [], p_ok: !!b.ok, p_values: b.values || {} }); pokeBackup(); return j; }
    case 'saveMaxLoad': { const j = await rpc('kea_save_maxload', { p_session: s, p_items: b.items || [], p_replace: !!b.replace }); pokeBackup(); return j; }
  }
  return call(action, b);   // maximum-loading workbook, backup, portal users: the data service
}
export const api = {
  async login(name, pin, useDemo, remember = false) {
    if (useDemo) { store.remember = false; store.demo = true; const role = /engineer/i.test(name) ? 'Engineer' : /operator/i.test(name) ? 'Operator' : 'Admin'; store.user = { name: name || 'Admin', role }; store.token = 'demo'; return store.user; }
    store.demo = false;
    store.remember = false; store.token = ''; store.user = null;
    if (store.master && !store.localOnly) {   // straight to Supabase: one quick request instead of the Apps Script round trip
      let e = null;
      try { e = await rpc('kea_epm_login', { p_id: String(name), p_hash: epmHash(String(pin)), p_days: remember ? 30 : 1 }); } catch (err) { e = { ok: false, error: err.message }; }
      if (e.ok) { store.remember = !!remember; store.token = ''; store.user = { name: e.name, role: EPM_ROLE[String(e.role).toLowerCase()] || 'Viewer', id: e.id, epmRole: e.role, sess: e.session }; store.lastName = name;
        try { this.pre = await rpc('kea_data', { p_session: e.session }); store.user = { ...store.user, role: this.pre.user.role }; } catch { this.pre = null; }
        return store.user; }
      if (!store.url || /not approved|Too many/i.test(e.error || '')) throw new Error(e.error || 'Wrong user ID or password.');
    }
    const j = await call('login', { name, pin, remember: !!remember, withData: !store.localOnly, original: store.original }); this.pre = j.data && j.data.ok ? j.data : null; store.remember = !!remember; store.token = j.token; store.user = j.user; store.lastName = name; return j.user;
  },
  /** Use the DMS sign-in of this browser, if there is one and it is not the one already in use. */
  async fromDms() {
    let t = null; try { t = JSON.parse(localStorage.getItem('dms.session')); } catch { }
    if (!t || store.user?.sess === t) return;
    try {
      const u = await rpc('kea_session_check', { p_session: t }); if (!await masterState()) return;
      store.remember = false; store.token = ''; store.user = { name: u.name, role: EPM_ROLE[String(u.role).toLowerCase()] || 'Viewer', id: u.id, epmRole: u.role, sess: t };
    } catch { }   // not valid any more, or offline: the usual sign-in page
  },
  takePre() { const p = this.pre; this.pre = null; return p; },
  logout() { try { localStorage.removeItem('kea.dataCache'); } catch { } this.pre = null; const sess = store.user?.sess; if (sess && !store.demo) { rpc('kea_logout', { p_session: sess }).catch(() => {}); if (localStorage.getItem('dms.session') === JSON.stringify(sess)) { localStorage.removeItem('dms.session'); localStorage.removeItem('dms.open'); } } store.token = ''; store.user = null; store.remember = false; sessionStorage.removeItem('kea.demoDb'); },
  run(action, body = {}) { return store.demo ? demo.handle(action, body) : store.localOnly ? local(action, body) : store.master && store.user?.sess ? sb(action, body) : call(action, body); },
};

// ----- local mode: the sheet is read, never written; the user's changes live in this browser -----
let LDB = null;
const dbOf = j => ({ rows: j.rows || [], settings: [...(j.settings?.rows || j.settings || [])], intr: [...(j.interruptions?.rows || j.interruptions || [])], flags: [...(j.flags?.rows || j.flags || [])],
  plan: [...(j.plan?.rows || j.plan || [])], maxload: [...(j.maxload || [])], log: [], users: [] });
async function local(action, body) {
  if (action === 'data') {
    const j = await call('data', { original: store.original }), db = dbOf(j), J = journal.get();
    db.rows = db.rows.map(r => ({ ...r, vals: [...r.vals] }));
    for (const e of J) await demo.handle(e.action, e.body, db, e.user);
    demo.ext = false; LDB = db;
    return { ...j, rows: db.rows, settings: { rows: db.settings }, interruptions: { rows: db.intr }, flags: { rows: db.flags }, plan: { rows: db.plan }, maxload: db.maxload, local: J.length };
  }
  if (WRITES.has(action)) {
    const u = store.user || { name: 'Admin', role: 'Admin' };
    if (!LDB) await local('data');
    const res = await demo.handle(action, body, LDB, u); demo.ext = false;
    if (res.ok) journal.add({ action, body, user: u, t: new Date().toISOString() });
    return res;
  }
  if (action === 'log') { const j = await call('log', body), mine = journal.get().filter(e => e.action === 'save').flatMap(e => Object.entries(e.body.values || {}).map(([i, v]) => ({ Time: e.t, User: e.user.name + ' (this browser)', Action: 'edit', Date: e.body.date, Cell: 'col ' + i, 'Old value': '', 'New value': v, Reason: (e.body.reasons || {})[i] || e.body.note || '' })));
    return { ...j, rows: [...(j.rows || []), ...mine] }; }
  if (action === 'users' && body.op !== 'list') return { ok: false, error: 'Changes are kept in this browser for now; user accounts are changed only on the sheet. Turn off "Keep changes in this browser" first.' };
  return call(action, body);
}
