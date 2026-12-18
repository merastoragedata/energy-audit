// Data service client. Live mode talks to the Apps Script web app; demo mode keeps
// everything in this browser. The service URL is entered once and kept in localStorage.
import { demoRows, demoMax } from './demo.js';
import { N_VALS } from './channels.js';

const LS = { url: 'kea.serviceUrl', token: 'kea.token', user: 'kea.user', demo: 'kea.demo' };
export const store = {
  get url() { return localStorage.getItem(LS.url) || ''; }, set url(v) { localStorage.setItem(LS.url, v); },
  get token() { return sessionStorage.getItem(LS.token) || ''; }, set token(v) { v ? sessionStorage.setItem(LS.token, v) : sessionStorage.removeItem(LS.token); },
  get user() { try { return JSON.parse(sessionStorage.getItem(LS.user)); } catch { return null; } }, set user(v) { v ? sessionStorage.setItem(LS.user, JSON.stringify(v)) : sessionStorage.removeItem(LS.user); },
  get demo() { return sessionStorage.getItem(LS.demo) === '1'; }, set demo(v) { sessionStorage.setItem(LS.demo, v ? '1' : '0'); },
};

async function call(action, body = {}) {
  if (!store.url) throw new Error('Data service is not connected.');
  const res = await fetch(store.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: store.token, ...body }) });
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
    this.db = saved ? JSON.parse(saved) : { rows: demoRows(), log: [], flags: [], intr: [], plan: [], settings: [], users: [{ name: 'Admin', role: 'Admin', active: true }, { name: 'Operator', role: 'Operator', active: true }, { name: 'Engineer', role: 'Engineer', active: true }] };
  },
  persist() { sessionStorage.setItem('kea.demoDb', JSON.stringify(this.db)); },
  async handle(action, b) {
    this.init(); await new Promise(r => setTimeout(r, 250));
    const db = this.db, u = store.user || { name: 'Admin', role: 'Admin' };
    const stamp = () => new Date().toISOString();
    switch (action) {
      case 'data': if (!db.maxload) { db.maxload = demoMax(db.rows); this.persist(); } return { ok: true, user: u, maxload: db.maxload, rows: db.rows, settings: { rows: db.settings }, interruptions: { rows: db.intr }, flags: { rows: db.flags }, plan: { rows: db.plan }, target: 'Demo data (this browser only)' };
      case 'save': {
        let r = db.rows.find(x => x.date === b.date), changes = 0;
        if (!r) { r = { row: db.rows.length + 2, ts: stamp(), by: u.name, date: b.date, vals: Array(N_VALS).fill(null) }; db.rows.push(r); db.rows.sort((a, z) => a.date.localeCompare(z.date)); }
        for (const [i, v] of Object.entries(b.values)) if (r.vals[i] !== v) { db.log.push({ Time: stamp(), User: u.name, Action: 'edit', Date: b.date, Cell: 'col ' + i, 'Old value': r.vals[i], 'New value': v, Reason: (b.reasons || {})[i] || b.note || '' }); r.vals[i] = v; changes++; }
        (b.flags || []).forEach(f => db.flags.push({ _row: db.flags.length + 2, Time: stamp(), User: u.name, Date: b.date, Channel: f.ch, Value: f.value, Check: f.check, Reason: f.reason, Status: 'Open' }));
        this.persist(); return { ok: true, row: r.row, changes };
      }
      case 'saveInterruptions': db.intr = db.intr.filter(x => x.Date !== b.date).concat(b.items.map(it => ({ Id: Math.random().toString(36).slice(2, 8), Date: b.date, Bay: it.bay, Type: it.type, From: it.from, To: it.to, 'Hours out': it.hours, 'Relay / reason': it.relay, 'PTW / permit': it.ptw, Remarks: it.remarks, User: u.name }))); this.persist(); return { ok: true };
      case 'resolveFlag': { const f = db.flags.find(x => x._row === b.row); if (f) { f.Status = b.status; f['Reviewed by'] = u.name; } this.persist(); return { ok: true }; }
      case 'users': if (b.op === 'list') return { ok: true, users: db.users }; { const x = db.users.find(z => z.name.toLowerCase() === b.user.name.toLowerCase()); if (x) Object.assign(x, { role: b.user.role || x.role, active: b.user.active ?? x.active }); else db.users.push({ name: b.user.name, role: b.user.role || 'Operator', active: true }); this.persist(); return { ok: true }; }
      case 'log': return { ok: true, rows: db.log.slice(-500) };
      case 'saveSettings': for (const [k, v] of Object.entries(b.settings)) { const x = db.settings.find(z => z.Key === k); x ? (x.Value = v) : db.settings.push({ Key: k, Value: v }); } this.persist(); return { ok: true };
      case 'saveMaxLoad': if (b.replace) { if (u.role !== 'Admin') return { ok: false, error: 'Only the admin can import the whole register.' }; db.maxload = []; }
        for (const it of b.items) { const i = db.maxload.findIndex(z => z.el === it.el && z.ym === it.ym); const row = { ...it, by: u.name }; i >= 0 ? (db.maxload[i] = row) : db.maxload.push(row); }
        this.persist(); return { ok: true, n: b.items.length };
      case 'savePlan': { const it = b.item; if (!it.Id) { it.Id = Math.random().toString(36).slice(2, 8); it.Status = 'Requested'; it['Requested by'] = u.name; db.plan.push(it); } else Object.assign(db.plan.find(z => z.Id === it.Id) || {}, it); this.persist(); return { ok: true, id: it.Id }; }
    }
    return { ok: false, error: 'Unknown action' };
  },
};

export const api = {
  async login(name, pin, useDemo) {
    if (useDemo) { store.demo = true; const role = /engineer/i.test(name) ? 'Engineer' : /operator/i.test(name) ? 'Operator' : 'Admin'; store.user = { name: name || 'Admin', role }; store.token = 'demo'; return store.user; }
    store.demo = false;
    const j = await call('login', { name, pin }); store.token = j.token; store.user = j.user; return j.user;
  },
  logout() { store.token = ''; store.user = null; sessionStorage.removeItem('kea.demoDb'); },
  run(action, body = {}) { return store.demo ? demo.handle(action, body) : call(action, body); },
};
