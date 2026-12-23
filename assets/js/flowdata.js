// One period of the energy flow: a day as the audit gives it, or a month as the average of its days.
// Also the loading of each ICT and line on its rating, and the month-by-month trend of average and maximum loading,
// shared by the Energy flow page and the Energy flow and loading download.
import { S } from './state.js';
import { CHANNELS, MAXEL } from './channels.js';
import { pfOf, rating, loadPct, rowAt, rowsOf, mvaOf } from './maxload.js';
import { inSpan } from './lv.js';

const ok = v => v != null && Number.isFinite(v);
const SQ3 = Math.sqrt(3);

/** A month as one long "day": energy of every register over the month's audit days ÷ their hours. */
export function monthX(ym) {
  const a = S.audit; if (!a) return null;
  const k = '_mx' + ym + a.dates.length; if (a[k] !== undefined) return a[k];
  const all = a.dates.filter(d => d.startsWith(ym)).map(d => a.day(d)).filter(Boolean), days = all.filter(x => x.full);   // days with a blank or impossible reading are left out
  if (!days.length) return (a[k] = null);
  const inc = {}, bal = {}; let gap = 0;
  for (const x of days) {
    gap += x.gap;
    for (const c of CHANNELS) inc[c.key] = (inc[c.key] || 0) + (x.inc[c.key] || 0);
    for (const [b, v] of Object.entries(x.bal)) { const t = bal[b] || (bal[b] = { I: 0, E: 0 }); t.I += v.I; t.E += v.E; }
  }
  for (const v of Object.values(bal)) { v.lossMU = v.I - v.E; v.loss = v.I > 0 ? 100 * (v.I - v.E) / v.I : null; }
  const hours = 24 * gap, mw = Object.fromEntries(Object.entries(inc).map(([c, v]) => [c, v / hours]));
  const te = days.reduce((t, x) => t + x.ict.E, 0), ti = days.reduce((t, x) => t + x.ict.I, 0);
  const ictMW = [1, 2].map(n => (mw[`H${n}E`] || 0) - (mw[`H${n}I`] || 0));
  return (a[k] = { ym, days: days.length, left: all.length - days.length, gap, inc, mw, bal, ict: { E: te, I: ti, lossMU: te - ti, loss: te > 0 ? 100 * (te - ti) / te : null },
    ictMW, get ictPct() { return a.ictPct(ictMW); }, loadMW: bal.SS.I * 1000 / hours });
}

/** Average MW of an element in a period, energy in both directions (a line can reverse). */
export const avgMW = (e, x) => x ? e.avg.reduce((s, c) => s + (x.mw[c] || 0), 0) : null;
/** That average on the element's rating, as the maximum-loading register counts it: ICT on MVA, a line on amps. */
export function avgPct(e, mw) {
  if (!ok(mw)) return null;
  const R = rating(e), pf = pfOf(e.id);   // the meters give MW only: its own power factor, from MW and MVAr in the register
  return R.u === 'MVA' ? 100 * mw / pf / R.v : 100 * (mw * 1000 / (SQ3 * e.kv * pf)) / R.v;
}
export const ymShift = (ym, k) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5) - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

/** One row per ICT and line: the day, the month, the month's maximum, and the all-time maximum. */
export function loadingRows(d, ym) {
  const a = S.audit, x = d && a.has(d) ? a.day(d) : null, m = monthX(ym);
  return MAXEL.map(e => {
    const dmw = avgMW(e, x), mmw = avgMW(e, m), r = rowAt(e.id, ym), rows = rowsOf(e.id);
    const all = inSpan(rows, ym).reduce((b, q) => !b || (q.A ?? -1) > (b.A ?? -1) ? q : b, null);
    return { e, R: rating(e), dmw, dp: avgPct(e, dmw), mmw, mp: avgPct(e, mmw), r, rp: r ? loadPct(e, r) : null, rmva: r ? mvaOf(r) : null,
      lf: r && ok(r.MW) && r.MW > 0 && ok(mmw) ? 100 * mmw / r.MW : null, all, allp: all ? loadPct(e, all) : null };
  });
}

/** The last 12 months ending at ym, each with the average and maximum loading on the rating. */
export function trend(e, ym, n = 12) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const y = ymShift(ym, -i), m = monthX(y), r = rowAt(e.id, y), mw = avgMW(e, m) ?? (r && ok(r.avg) && r.avg > 0 ? r.avg : null);
    out.push({ ym: y, avg: avgPct(e, mw), max: r ? loadPct(e, r) : null, mw, maxMW: r?.MW ?? null });
  }
  return out;
}
