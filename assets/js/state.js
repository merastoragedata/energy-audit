// Shared state: the readings, the audit engine and the register tabs.
import { api, store } from './api.js';
import { Audit, iso, DEFAULTS } from './engine.js';
import { MAXEL } from './channels.js';
import { pfOf } from './maxload.js';
import { numMin, MIN_KEYS } from './maxmin.js';
import { clean } from './assess.js';

export const S = { user: null, form: null, header: [], rows: [], assess: [], audit: null, intr: {}, intrRows: [], meters: {}, flags: [], plan: [], maxload: [], settings: {}, target: '', sel: null };
const num = x => x === '' || x == null || !Number.isFinite(+x) ? null : +x;
export const rowsOf = x => Array.isArray(x) ? x : (x && x.rows) || [];
export const today = () => iso(new Date());
export const isStaff = () => S.user && (S.user.role === 'Admin' || S.user.role === 'Engineer');
export const isAdmin = () => S.user && S.user.role === 'Admin';
export const isViewer = () => S.user && S.user.role === 'Viewer';
export function canEdit(d) {
  if (isViewer()) return false;
  if (isStaff()) return true;   // Admin and Engineer: any date; Operator: this month and last month
  const n = new Date(), start = iso(new Date(n.getFullYear(), n.getMonth() - 1, 1));
  return d >= start && d <= today();
}
export function intrMap(rows) {
  const m = {};
  for (const r of rows) { const d = String(r.Date || '').slice(0, 10); if (!d) continue; (m[d] ||= {})[r.Bay] = { type: r.Type, hours: +r['Hours out'] || 0, from: r.From, to: r.To, relay: r['Relay / reason'], ptw: r['PTW / permit'], remarks: r.Remarks }; }
  return m;
}
/** The assessment entries; the audit is worked out again with them. */
export function setAssess(rows) {
  S.assess = clean(rows);
  S.audit = new Audit(S.rows, { settings: S.settings, interruptions: S.intr, picks: S.picks, assess: S.assess });
  S.audit.s.pfIct = i => pfOf('ict' + (i + 1));
}
const CK = 'kea.dataCache';
/** The last data this device received, to show the pages at once while the fresh copy loads. */
export function cachedData() {
  if (store.demo || store.localOnly) return null;
  try { const c = JSON.parse(localStorage.getItem(CK) || 'null'); return c && c.user === store.user?.name && c.orig === !!store.original && c.j ? c.j : null; } catch { return null; }
}
export async function load(j0) {
  const j = j0 || api.takePre() || await api.run('data');
  if (!j0 && !store.demo && !store.localOnly) try { localStorage.setItem(CK, JSON.stringify({ user: store.user?.name, orig: !!store.original, t: Date.now(), j })); } catch { try { localStorage.removeItem(CK); } catch { } }
  S.user = j.user || store.user; S.rows = j.rows || []; S.target = j.target || ''; S.original = j.original || ''; S.local = j.local || 0; S.form = j.form && !j.form.error ? j.form : null; S.header = j.header || []; S.history = j.history || ''; S.version = j.version || '';
  S.master = !!j.master; S.lastSync = j.lastSync || null; S.pending = j.pending || 0;
  S.settings = {};
  for (const r of rowsOf(j.settings)) if (r.Key in DEFAULTS && r.Value !== '' && Number.isFinite(+r.Value)) S.settings[r.Key] = +r.Value;
  // meter details per bay, kept in the settings tab as meter.<bay> = {"make","serial","mf","note"}
  S.meters = {}; for (const r of rowsOf(j.settings)) if (/^meter\./.test(r.Key)) { try { S.meters[r.Key.slice(6)] = JSON.parse(r.Value); } catch { } }
  S.intrRows = rowsOf(j.interruptions); S.intr = intrMap(S.intrRows);
  S.flags = rowsOf(j.flags); S.plan = rowsOf(j.plan); S.maxPortal = (j.maxload || []).map(r => ({ ...numMin(r), A: num(r.A), MW: num(r.MW), MVAr: num(r.MVAr), kV: num(r.kV), avg: num(r.avg) })); S.maxload = S.maxPortal; S.maxSrc = j.maxSrc || (store.demo ? 'demo' : 'live');
  // which row to use where a date has several: chosen by the admin (settings pick.<date>) or on this device
  S.picks = {}; for (const r of rowsOf(j.settings)) if (/^pick\.\d{4}-\d{2}-\d{2}$/.test(r.Key) && r.Value) S.picks[r.Key.slice(5)] = +r.Value;
  try { Object.assign(S.picks, JSON.parse(localStorage.getItem('kea.picks') || '{}')); } catch { }
  // queries about values that the admin has marked as right: okq.<query> = who and when
  S.okq = {}; for (const r of rowsOf(j.settings)) if (/^okq\./.test(r.Key) && r.Value) S.okq[r.Key] = r.Value;
  S.hidden = j.hidden || [];   // pages the editor closed to the viewers
  S.assessError = j.assessError || ''; setAssess(j.assess);
  // master database: the register is kea.maxload; the workbook is not read here, and a change made in it waits for the admin (sheetReq)
  if (j.master) { const n = v => v == null || v === '' ? null : +v; S.maxSheet = (j.maxsheet || []).map(r => ({ ...r, A: n(r.A), MW: n(r.MW), MVAr: n(r.MVAr), kV: n(r.kV), avg: r.avg === '' || r.avg == null ? '' : +r.avg })); S.maxFile = { ...(j.maxInfo || { none: true }), n: (j.maxload || []).length, master: true }; }
  S.mmError = j.mmError || '';
  S.sheetReq = j.sheetReq || [];   // changes made in the workbook, waiting for the admin
  if (S.maxSrc !== 'demo' && S.maxSrc !== 'imported') { if (!S.maxSheet) try { const c = JSON.parse(localStorage.getItem('kea.maxfile') || 'null'); if (c && c.rows) { S.maxSheet = c.rows; S.maxFile = { name: c.name, modified: c.modified, cached: true }; } } catch { } mergeMax(); }
  return S;
}

/** Where the maximum loading register has no row for an element and month, show the highest daily average MW
 *  from the energy readings (day with the most MWh / hours). Marked der:true; never saved, never prefilled. */
export function derivedMax(a, have) {
  const out = [], got = new Set(have.map(r => r.el + '|' + r.ym)), pf = a.s.pf || 0.98, best = {};
  for (const d of a.dates) {
    const x = a.day(d); if (!x || !x.gap) continue; const ym = d.slice(0, 7);
    for (const e of MAXEL) {
      if (got.has(e.id + '|' + ym)) continue;
      const v = e.avg.map(c => x.inc[c]); if (!v.some(n => Number.isFinite(n))) continue;
      const mw = v.reduce((s, n) => s + (Number.isFinite(n) ? Math.abs(n) : 0), 0) / (24 * x.gap);
      if (!(mw > 0) || mw > 5000) continue;
      const k = e.id + '|' + ym; if (!best[k] || mw > best[k].MW) best[k] = { el: e.id, ym, MW: mw, date: d, e };
    }
  }
  for (const k in best) {
    const { el, ym, MW, date, e } = best[k], kV = e.kv, S_ = MW / pf, MVAr = Math.sqrt(Math.max(0, S_ * S_ - MW * MW));
    out.push({ el, ym, MW: +MW.toFixed(1), MVAr: +MVAr.toFixed(1), kV, A: Math.round(S_ * 1000 / (Math.sqrt(3) * kV)), date, time: '', avg: null, by: 'readings', der: true });
  }
  return out;
}

/** The register shown. Master database: kea.maxload alone. Without it: the workbook (on Drive) first; a portal entry fills a month the workbook does not have,
 *  and where both have it the workbook wins and the portal value is kept as .alt; the readings fill the rest. */
export function mergeMax() {
  const sheet = (S.maxSheet || []).map(r => ({ ...r, src: 'sheet' })), key = r => r.el + '|' + r.ym, at = new Map(sheet.map(r => [key(r), r]));
  const out = sheet.slice();
  for (const p of S.maxPortal || []) { const s = at.get(key(p)); if (s) { for (const k of MIN_KEYS) if (p[k] != null && p[k] !== '') s[k] = p[k]; if ((p.A != null && p.A !== s.A) || (p.MW != null && p.MW !== s.MW)) s.alt = p; } else out.push({ ...p, src: 'portal' }); }
  S.maxload = out;   // only the workbook and portal entries: nothing is estimated
}
