// The monthly Max-Min beside the maximum loading: the lowest load of the month with its amps, MVAr, voltage, date and time,
// the highest MVAr recorded with its date, and the CT ratio, as in the MPR's "Load record statement for the month".
// Kept on the same row as the maximum (element and month). This file knows nothing of the page, so it can be tested alone.
import { fmtDate } from './engine.js';

export const MIN_FIELDS = [
  { k: 'mnMW', h: 'Min MW', u: 'MW', dp: 1 }, { k: 'mnA', h: 'Min Amp', u: 'A', dp: 0 }, { k: 'mnMVAr', h: 'MVAr at min', u: 'MVAr', dp: 1 }, { k: 'mnKV', h: 'kV at min', u: 'kV', dp: 0 },
  { k: 'mnDate', h: 'Min date', u: '', t: 'date' }, { k: 'mnTime', h: 'Min time', u: '', t: 'time' },
  { k: 'hiMVAr', h: 'Highest MVAr', u: 'MVAr', dp: 1 }, { k: 'hiDate', h: 'MVAr date', u: '', t: 'date' }, { k: 'ct', h: 'CT ratio', u: '', t: 'ct' }];
export const MIN_KEYS = MIN_FIELDS.map(F => F.k);
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const ok = v => v != null && v !== '' && Number.isFinite(+v), f = (v, dp = 0) => (+v).toFixed(dp);

export const hasMin = r => !!r && (ok(r.mnMW) || ok(r.mnA));
export const hasMM = r => !!r && MIN_KEYS.some(k => r[k] != null && r[k] !== '');
/** A row from the database or the sheet: numbers as numbers, blanks as nothing. Keys that did not come are not added. */
export function numMin(r) {
  const o = { ...r };
  for (const F of MIN_FIELDS) if (F.k in o) { const v = o[F.k]; o[F.k] = F.t ? String(v ?? '').trim() : ok(v) ? +v : null; }
  return o;
}
/** A row saved by something that does not know these fields (the workbook import) leaves them as they were. */
export function keepMin(now, old) { const o = { ...now }; if (old) for (const k of MIN_KEYS) if (!(k in o) && k in old) o[k] = old[k]; return o; }
export const lastCT = (rows, el, ym) => rows.filter(r => r.el === el && r.ym < ym && r.ct).sort((a, b) => b.ym.localeCompare(a.ym))[0]?.ct || '';
export const lowest = rows => rows.reduce((b, r) => !ok(r.mnMW) ? b : !b || r.mnMW < b.mnMW ? r : b, null);
export const topMVAr = rows => rows.reduce((b, r) => !ok(r.hiMVAr) ? b : !b || Math.abs(r.hiMVAr) > Math.abs(b.hiMVAr) ? r : b, null);
/** The minimum as a row of its own, for what reads a row's date, time, MW and MVAr. */
export const asMin = r => r && { el: r.el, ym: r.ym, MW: r.mnMW, A: r.mnA, MVAr: r.mnMVAr, kV: r.mnKV, date: r.mnDate, time: r.mnTime };

/** What does not fit. au: the energy audit's month average; ds: its busiest and lightest day. Nothing is changed by this. */
export function minChecks(e, r, ym, { au, ds } = {}) {
  const out = [], say = (lv, t) => out.push({ lv, t, min: true }), mw = r?.mnMW, hi = r?.hiMVAr; if (!hasMM(r)) return out;
  if (ok(mw) && ok(r.MW) && mw > r.MW) say('bad', `The minimum, ${f(mw, 1)} MW, is above the maximum of ${f(r.MW, 1)} MW`);
  else if (ok(r.mnA) && ok(r.A) && r.mnA > r.A) say('bad', `The minimum's ${f(r.mnA)} A is above the maximum's ${f(r.A)} A`);
  if (ok(mw) && ds?.lo && mw > ds.lo.mw * 1.02 + 0.5) say('bad', `The lightest day, ${fmtDate(ds.lo.d)}, averaged ${f(ds.lo.mw, 1)} MW over 24 hours, below this minimum of ${f(mw, 1)} MW. A minimum can never be above a day's average: check the MW, or that day's readings.`);
  else if (ok(mw) && au && mw > au.mw * 1.01 + 0.5) say('bad', `The minimum, ${f(mw, 1)} MW, is above the energy audit's average of ${f(au.mw, 1)} MW`);
  const volt = ok(r.mnKV), fine = volt && (e.kv === 400 ? r.mnKV >= 340 && r.mnKV <= 450 : r.mnKV >= 0.8 * e.kv && r.mnKV <= 1.15 * e.kv);
  if (volt && !fine) say('bad', `At the minimum, ${+r.mnKV} kV is not possible on a ${e.kv} kV ${e.kind === 'ict' ? 'ICT (HV side)' : 'line'}`);
  else if (volt && ok(mw) && ok(r.mnA) && ok(r.mnMVAr)) {   // at light load the meters are coarse, so at least 8 MVA is allowed
    const s = Math.hypot(mw, r.mnMVAr), c = Math.sqrt(3) * r.mnKV * r.mnA / 1000;
    if (Math.abs(c - s) > Math.max(8, 0.1 * s)) say('warn', `At the minimum, Amp does not agree with MW, MVAr and kV: ${f(s)} MVA needs about ${f(s * 1000 / (Math.sqrt(3) * r.mnKV))} A, not ${f(r.mnA)} A`); }
  if (ok(hi)) { const m = Math.max(ok(r.MVAr) ? Math.abs(r.MVAr) : 0, ok(r.mnMVAr) ? Math.abs(r.mnMVAr) : 0); if (Math.abs(hi) < m - 0.05) say('bad', `The highest MVAr of the month, ${f(hi, 1)}, is below the ${f(m, 1)} MVAr shown at the maximum or the minimum`); }
  for (const [k, n] of [['mnDate', 'minimum'], ['hiDate', 'highest MVAr']]) { const d = r[k]; if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) continue;
    if (!d.startsWith(ym)) say('warn', `The date of the ${n}, ${fmtDate(d)}, is not in ${monthOf(ym)}`); else if (new Date(d + 'T00:00:00') > new Date()) say('bad', `The date of the ${n}, ${fmtDate(d)}, is still to come`); }
  if (ok(mw) && r.mnDate && r.mnTime && r.mnDate === r.date && r.mnTime === r.time) say('warn', 'The minimum and the maximum have the same date and time');
  return out;
}

/* ---------- rows copied from the MPR's "Load record statement for the month" ---------- */
const MPR = ['MW', 'A', 'date', 'time', 'MVAr', 'hi', 'mnMW', 'mnA', 'mnDate', 'mnTime', 'mnMVAr', 'kV', 'mnKV', 'ct'], ROMAN = { i: '1', ii: '2', iii: '3' };
const day = s => { const x = String(s).match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/); return x ? `${x[3]}-${x[2].padStart(2, '0')}-${x[1].padStart(2, '0')}` : ''; }, numb = s => { const t = String(s).replace(/,(?=\d{3}\b)/g, '').trim(); return /^-?\d+(\.\d+)?$/.test(t) ? +t : null; };
function bayNamed(t, els) {
  const n = t.toLowerCase(), c = (n.match(/(?:^|[^a-z0-9])(i{1,3}|[1-3])\s*$/) || [])[1], no = c && (ROMAN[c] || c);
  return els.find(e => { const [w, k] = e.short.toLowerCase().split(/[ -]/); return (n.includes(w.slice(0, 4)) || (w === 'ahilyanagar' && /nagar/.test(n))) && (!k || k === no); });
}
/** The pasted text as rows of the month form: cells apart by tabs (Excel) or bars. Only what is there is returned; left: bays that are not in this portal. */
export function readMpr(text, els) {
  const rows = [], left = [], ym = {};
  for (const ln of String(text).split(/\r?\n/)) {
    const c = ln.split(ln.includes('\t') ? '\t' : '|').map(x => x.trim()), i = c.findIndex(x => /[a-z]{3}/i.test(x)); if (i < 0 || c.length - i < 6 || !c.slice(i + 1).some(x => day(x))) continue;
    const e = bayNamed(c[i], els); if (!e || rows.some(r => r.el === e.id)) { left.push(c[i]); continue; } const r = { el: e.id };
    MPR.forEach((k, j) => { const v = c[i + 1 + j]; if (!v) return;
      if (k === 'hi') { const d = day(v), q = numb(v.replace(/[, ]*\d{1,2}[./-]\d{1,2}[./-]\d{4}.*$/, '')); if (q != null) r.hiMVAr = q; if (d) r.hiDate = d; }
      else if (/date/i.test(k)) { if (day(v)) r[k] = day(v); } else if (/time/i.test(k)) { const t = v.match(/^(\d{1,2})[:.](\d{2})/); if (t && +t[1] < 24 && +t[2] < 60) r[k] = `${t[1].padStart(2, '0')}:${t[2]}`; }
      else if (k === 'ct') { if (/^\d+\/\d+$/.test(v)) r.ct = v; } else if (numb(v) != null) r[k] = numb(v); });
    for (const d of [r.date, r.mnDate]) if (d) ym[d.slice(0, 7)] = (ym[d.slice(0, 7)] || 0) + 1; rows.push(r);
  }
  return { rows, left, ym: Object.keys(ym).sort((a, b) => ym[b] - ym[a])[0] || '' };
}
