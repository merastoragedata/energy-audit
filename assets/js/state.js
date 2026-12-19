// Shared state: the readings, the audit engine and the register tabs.
import { api, store } from './api.js';
import { Audit, iso, DEFAULTS } from './engine.js';

export const S = { user: null, form: null, header: [], rows: [], audit: null, intr: {}, intrRows: [], meters: {}, flags: [], plan: [], maxload: [], settings: {}, target: '', sel: null };
const num = x => x === '' || x == null || !Number.isFinite(+x) ? null : +x;
export const rowsOf = x => Array.isArray(x) ? x : (x && x.rows) || [];
export const today = () => iso(new Date());
export const isStaff = () => S.user && (S.user.role === 'Admin' || S.user.role === 'Engineer');
export const isAdmin = () => S.user && S.user.role === 'Admin';
export const isViewer = () => S.user && S.user.role === 'Viewer';
export function canEdit(d) {
  if (isViewer()) return false;
  if (isAdmin()) return true;
  const n = new Date(), start = iso(new Date(n.getFullYear(), n.getMonth() - 1, 1));
  return d >= start && d <= today();
}
export function intrMap(rows) {
  const m = {};
  for (const r of rows) { const d = String(r.Date || '').slice(0, 10); if (!d) continue; (m[d] ||= {})[r.Bay] = { type: r.Type, hours: +r['Hours out'] || 0, from: r.From, to: r.To, relay: r['Relay / reason'], ptw: r['PTW / permit'], remarks: r.Remarks }; }
  return m;
}
export async function load() {
  const j = await api.run('data');
  S.user = j.user || store.user; S.rows = j.rows || []; S.target = j.target || ''; S.original = j.original || ''; S.local = j.local || 0; S.form = j.form && !j.form.error ? j.form : null; S.header = j.header || []; S.history = j.history || ''; S.version = j.version || '';
  S.settings = {};
  for (const r of rowsOf(j.settings)) if (r.Key in DEFAULTS && r.Value !== '' && Number.isFinite(+r.Value)) S.settings[r.Key] = +r.Value;
  // meter details per bay, kept in the settings tab as meter.<bay> = {"make","serial","mf","note"}
  S.meters = {}; for (const r of rowsOf(j.settings)) if (/^meter\./.test(r.Key)) { try { S.meters[r.Key.slice(6)] = JSON.parse(r.Value); } catch { } }
  S.intrRows = rowsOf(j.interruptions); S.intr = intrMap(S.intrRows);
  S.flags = rowsOf(j.flags); S.plan = rowsOf(j.plan); S.maxload = (j.maxload || []).map(r => ({ ...r, A: num(r.A), MW: num(r.MW), MVAr: num(r.MVAr), kV: num(r.kV), avg: num(r.avg) })); S.maxSrc = j.maxSrc || (store.demo ? 'demo' : 'live');
  // which row to use where a date has several: chosen by the admin (settings pick.<date>) or on this device
  S.picks = {}; for (const r of rowsOf(j.settings)) if (/^pick\.\d{4}-\d{2}-\d{2}$/.test(r.Key) && r.Value) S.picks[r.Key.slice(5)] = +r.Value;
  try { Object.assign(S.picks, JSON.parse(localStorage.getItem('kea.picks') || '{}')); } catch { }
  S.audit = new Audit(S.rows, { settings: S.settings, interruptions: S.intr, picks: S.picks });
  return S;
}
