// The filled SAP files of the DEMO, kept in this browser. The real ones are
// in the shared database (kea.sapfiles). Nothing here removes a file.
const open = () => new Promise((ok, no) => { const r = indexedDB.open('kea.sapfiles', 1); r.onupgradeneeded = () => r.result.createObjectStore('f', { keyPath: 'id', autoIncrement: true }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const ask = async (mode, fn) => { const db = await open(); try { return await new Promise((ok, no) => { const t = db.transaction('f', mode), r = fn(t.objectStore('f')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); } finally { db.close(); } };
const list = async ym => (await ask('readonly', s => s.getAll())).filter(x => x.ym === ym).sort((a, b) => b.v - a.v), brief = L => L.map(({ filled, sap, ...x }) => x);
export async function sapStore(action, b, u) {
  if (action === 'sapFile') { const x = await ask('readonly', s => s.get(b.id)); return x ? { ok: true, name: x.name, data: b.which === 'sap' ? x.sap : x.filled } : { ok: false, error: 'This version is not found.' }; }
  let L = await list(b.ym);
  if (action === 'sapSave') {
    if (u.role === 'Viewer') return { ok: false, error: 'View-only user: changes are not allowed.' };
    const same = L[0]?.filled === b.filled;
    if (!same) { await ask('readwrite', s => s.add({ ym: b.ym, v: (L[0]?.v || 0) + 1, name: b.name, info: b.info, filled: b.filled, sap: b.sap, by: u.name, at: new Date().toISOString() })); navigator.storage?.persist?.().catch(() => { }); L = await list(b.ym); }
    return { ok: true, v: L[0].v, same, rows: brief(L) };
  }
  return { ok: true, rows: brief(L) };
}
