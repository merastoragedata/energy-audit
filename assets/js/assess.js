// Assessment values: energy in MWh that a meter missed or counted wrongly (PT fuse failure, a meter being replaced), added to a
// register's difference to give the final energy, as the workbook's "Assessment (in MWh)". One entry: the register (bay with I or E),
// the dates it is for, the MWh and the reason. Several dates share it equally. This file knows nothing of the page.
import { CH } from './channels.js';
const DAY = 864e5, t = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)), isD = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(t(s));
export const REASON_MAX = 40;   // SAP's own limit
export const REASONS = ['PT fuse failure', 'CT / PT problem', 'Meter failure', 'Meter replaced', 'Meter reading not available', 'Bay on TBC'];
export const MWH_MAX = 1e6;
export const num = v => v == null || String(v).trim() === '' || !Number.isFinite(+String(v).replace(/,/g, '')) ? null : +String(v).replace(/,/g, '');

/** Rows from the database, the sheet or the browser, as the portal uses them; an unusable row is left out. */
export const clean = rows => (rows || []).map(r => ({ id: String(r.id || ''), from: String(r.from || '').slice(0, 10), to: String(r.to || r.from || '').slice(0, 10), k: String(r.k || ''), mwh: num(r.mwh), reason: String(r.reason || ''), by: r.by || '', at: r.at || '' }))
  .filter(r => r.id && isD(r.from) && isD(r.to) && r.to >= r.from && CH[r.k] && r.k !== 'AUX' && r.mwh != null);
/** Register → date → MWh. */
export function daily(rows) {
  const out = new Map();
  for (const r of clean(rows)) {
    const n = Math.round((t(r.to) - t(r.from)) / DAY) + 1, m = out.get(r.k) || new Map(); out.set(r.k, m);
    for (let i = 0; i < n; i++) { const d = new Date(t(r.from) + i * DAY).toISOString().slice(0, 10); m.set(d, (m.get(d) || 0) + r.mwh / n); }
  }
  return out;
}
export const inMonth = (rows, ym) => rows.filter(r => r.from.startsWith(ym));
export const onDay = (rows, d) => rows.filter(r => r.from <= d && r.to >= d);
/** What stops an entry from being saved; '' when it may be. */
export function wrong(r, today) {
  if (!CH[r.k] || r.k === 'AUX') return 'Choose the bay, import or export.';
  if (!isD(r.from) || !isD(r.to) || r.to < r.from) return 'Check the dates.';
  if (r.from.slice(0, 7) !== r.to.slice(0, 7)) return 'The dates must be in one month. Enter the next month separately.';
  if (r.to > today) return 'The date is still to come.';
  const v = num(r.mwh); if (v == null || v === 0 || Math.abs(v) > MWH_MAX) return 'Type the assessment in MWh, for example 120.5.';
  const s = String(r.reason || '').trim(); if (!s) return 'Give the reason.';
  return s.length > REASON_MAX ? `The reason can have ${REASON_MAX} characters, as in SAP.` : '';
}
/** The reasons of a bay's assessments in a month, each once, cut to SAP's 40 characters. */
export const reasonOf = (rows, bay, ym) => [...new Set(inMonth(rows, ym).filter(r => r.k.slice(0, -1) === bay).map(r => r.reason.trim()).filter(Boolean))].join('; ').slice(0, REASON_MAX);
