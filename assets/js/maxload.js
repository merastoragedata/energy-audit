// Maximum loading of the ICTs and lines, kept month by month, and checked against the energy audit.
// The register is the MSETCL "Max Loading Info of ICTs and Lines" workbook: for each element and month,
// the highest Amp with its MW, date, time, MVAr and voltage. The portal adds what the workbook could not:
// the average load from our own energy audit, the load factor, and checks that tie the two together.
import { fmtDate } from './engine.js';
import { MAXEL } from './channels.js';
import { $, $$, esc, icon, toast, modal } from './ui.js';
import { S, isAdmin, isStaff, mergeMax } from './state.js';
import { api } from './api.js';
import { top, reload, repSeg, route } from './app.js';
import { chart, ring, spark } from './chart.js';
import { unzip } from './report.js';
import { saveFile } from './pdf.js';
import { C, nice, pct, tx, header, foot, xlsx, fitPaper, pdfOf, xlOf, docStyle, curveSeries, pointLabels } from './download.js';
import { pairBars } from './flowdoc.js';
import { MIN_FIELDS, minChecks, hasMin, asMin, lastCT, readMpr } from './maxmin.js';
import { monthMM, allMM, elMM, pageMM, anyMin } from './mpr.js';
import { addExport } from './pageexport.js';
import { lv, lvToggle, bindLv, span, spanLabel, spanToggle, inSpan } from './lv.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymL = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`, ymLong = ym => new Date(+ym.slice(0, 4), +ym.slice(5) - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const ok = v => v != null && Number.isFinite(v);
const f = (v, dp = 0) => ok(v) ? v.toFixed(dp) : '–';
const SQ3 = Math.sqrt(3);
const EL = Object.fromEntries(MAXEL.map(e => [e.id, e]));
export const fyOf = ym => { const y = +ym.slice(0, 4), m = +ym.slice(5); return m >= 4 ? `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}` : `FY ${y - 1}-${String(y % 100).padStart(2, '0')}`; };

// ---------- the numbers ----------
const set = () => ({ ict: S.audit?.s.ictRatingMVA || 501, a400: S.audit?.s.ratingA400 || 1672, a220: S.audit?.s.ratingA220 || 737, pf: S.audit?.s.pf || 0.98 });
// loading colour: green when light, through yellow, to red at the rating
export const tone = p => !ok(p) ? 'var(--a2)' : `hsl(${Math.max(24, Math.min(130, 130 - 1.06 * p)).toFixed(0)} 72% ${p > 60 && p < 85 ? 42 : 40}%)`;
export function rating(e) { const s = set(); return e.kind === 'ict' ? { v: s.ict, u: 'MVA' } : { v: e.kind === 'l400' ? s.a400 : s.a220, u: 'A' }; }
// the loading written the MSETCL way: 611A / 393 MW / 81%
const trioH = (e, r) => r && ok(r.A ?? r.MW) ? `${f(loadPct(e, r))}<small> %</small><span class="tri-s">${f(r.A)} A · ${f(r.MW)} MW</span>` : '–';
export const trio = (e, r) => r && ok(r.A ?? r.MW) ? `${f(r.A)}A / ${f(r.MW)} MW / ${f(loadPct(e, r))}%` : '–';
// when a maximum happened, written one way everywhere: @ 18-Mar-26, 10:00 hrs (24-hour clock), in italics
const sdt = d => fmtDate(d).replace(/-20(\d\d)$/, '-$1');
export const hrs = t => { const m = String(t ?? '').trim().match(/^(\d{1,2})(?:[:.]?(\d{2}))?(?::\d{2})?$/); return m && +m[1] < 24 ? `${m[1].padStart(2, '0')}:${m[2] || '00'} hrs` : (t ? String(t) : ''); };
export const atTxt = (r, mon = true) => { if (!r) return ''; const d = r.date ? sdt(r.date) : mon && r.ym ? ymL(r.ym) : '', t = hrs(r.time); return d || t ? '@ ' + [d, t].filter(Boolean).join(', ') : ''; };
export const atDT = (r, mon = true) => { const t = atTxt(r, mon); return t ? `<i class="at">${esc(t)}</i>` : '–'; };
// the same on two lines where a printed table has no width to spare
const atDT2 = r => r && (r.date || r.time) ? `<i class="at">@ ${r.date ? sdt(r.date) : '–'}</i>${r.time ? `<br><i class="at">${esc(hrs(r.time))}</i>` : ''}` : '–';
const pcls = p => p > 100 ? 'bad-t' : p > 80 ? 'warn-t' : '';
/** A maximum in two rows: 1058 A / 708 MW · 66 % above, @ 18-Mar-26, 10:00 hrs below in italics. */
export const cell2 = (e, r, extra = '') => r && ok(r.A ?? r.MW) ? `<span class="c2"><b>${f(r.A)} A / ${f(r.MW)} MW</b><span class="c2p ${pcls(loadPct(e, r))}">${f(loadPct(e, r))} %</span></span><span class="c2w">${atDT(r)}${extra}</span>` : '–';
const pkS = (id, end) => peak(inSpan(rowsOf(id), end));
export const mvaOf = r => ok(r?.MW) ? Math.hypot(r.MW, r.MVAr || 0) : null;
// % loading as the MSETCL format: ICT on MVA against 501 MVA, a line on amps against its rating
export const loadPct = (e, r) => { const R = rating(e); const v = R.u === 'MVA' ? mvaOf(r) : r?.A; return ok(v) ? 100 * v / R.v : null; };
// the element's average load for the month from the energy audit: energy both ways ÷ hours (a line can reverse)
export function auditAvg(e, ym) {
  const a = S.audit; if (!a) return null; const k = e.id + ym, avgCache = a._avgC ||= new Map();
  if (avgCache.has(k)) return avgCache.get(k);
  let mwh = 0, h = 0, n = 0;
  for (const d of a.dates) { if (!d.startsWith(ym)) continue; const x = a.day(d); if (!x) continue; mwh += e.avg.reduce((s, c) => s + (x.inc[c] || 0), 0); h += 24 * x.gap; n++; }
  const v = h ? { mw: mwh / h, days: n } : null; avgCache.set(k, v); return v;
}
/** Each day's average MW of an element in a month (MWh over the hours), with the busiest and the lightest day. */
export function dayStats(e, ym) {
  const a = S.audit; if (!a) return null; const k = e.id + ym, dsCache = a._dsC ||= new Map();
  if (dsCache.has(k)) return dsCache.get(k);
  const by = {}; let hi = null, lo = null, sum = 0, n = 0;
  for (const d of a.dates) { if (!d.startsWith(ym)) continue; const x = a.day(d); if (!x) continue;
    const v = e.avg.map(c => x.inc[c]); if (!v.some(z => ok(z))) continue;
    const mw = v.reduce((s, z) => s + (ok(z) ? Math.abs(z) : 0), 0) / (24 * x.gap); if (mw > 5000) continue;
    by[d] = mw; sum += mw; n++; if (!hi || mw > hi.mw) hi = { d, mw }; if (!lo || mw < lo.mw) lo = { d, mw }; }
  const v = n ? { by, hi, lo, mean: sum / n, n } : null; dsCache.set(k, v); return v;
}
export const rowsOf = id => S.maxload.filter(r => r.el === id && ok(r.A ?? r.MW)).sort((p, q) => p.ym.localeCompare(q.ym));
export const rowAt = (id, ym) => S.maxload.find(r => r.el === id && r.ym === ym);
const peak = rows => rows.reduce((b, r) => !b || (r.A ?? -1) > (b.A ?? -1) ? r : b, null);   // by Amp, as the MSETCL all-time sheet
export { peak, sev };
export const months = () => [...new Set(S.maxload.map(r => r.ym))].sort().reverse();
/** Months after the last entered one up to this month, oldest first (at most the last 12): still to be entered. */
export function openMonths() { const n = new Date(), ymOf = k => { const d = new Date(n.getFullYear(), n.getMonth() - k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }, last = months()[0]; return last ? Array.from({ length: 12 }, (_, k) => ymOf(11 - k)).filter(m => m > last) : [ymOf(0)]; }
const ended = () => openMonths().slice(0, -1);   // this month is not over yet
const dueNote = () => { const L = ended(); return !L.length || !months().length ? '' : `<div class="mx-src warn" id="mxDue">${icon('info')}<span><b>${L.map(ymLong).join(', ')}: not entered yet.</b> ${S.maxSrc === 'demo' ? '' : 'Neither the workbook nor the portal has the maximum loading of ' + (L.length > 1 ? 'these months' : 'this month') + '. '}${isStaff() ? `<a href="#/maxsheet/m/${L[0]}">Enter ${ymLong(L[0])}</a>` : ''}</span></div>`; };

// ---------- the register as one electrical system ----------
// Checks normally read the saved register. While rows are being typed, or wait in the sheet for approval, they must be judged
// together (a new month's ICT-1 against the same month's new ICT-2): withRows lays those rows over the saved ones.
let over = null;
export function withRows(map, fn) { const o = over; over = map; try { return fn(); } finally { over = o; } }
const at = (id, ym) => { const k = id + '|' + ym; return over && over.has(k) ? over.get(k) : rowAt(id, ym); };
const BUS = { 400: ['ict1', 'ict2', '404', '407', '410', '413'], 220: ['ict1', 'ict2', '205', '206', '209', '210', '211', '212'] };
const has = r => !!r && ok(r.MW), okDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const sameHour = (a, b) => !!a && !!b && okDate(a.date) && a.date === b.date && !!a.time && hrs(a.time) === hrs(b.time);
const med = v => { const s = [...v].sort((p, q) => p - q), n = s.length; return n ? n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2 : null; };
/** The elements of a bus in service that month (in the register by then). null where one of them has no MW yet: the bus cannot be judged. */
function busRows(kv, ym) {
  const ids = BUS[kv].filter(id => S.maxload.some(r => r.el === id && r.ym <= ym && ok(r.MW)) || has(at(id, ym)));
  const rows = ids.map(id => at(id, ym)); return ids.length > 2 && rows.every(has) ? ids.map((id, i) => ({ id, e: EL[id], r: rows[i] })) : null;
}
/** Voltage of the bus at the hour of this reading, from the other elements read at the same hour on the same bus. */
function busKv(e, r, ym) {
  const o = MAXEL.filter(x => x.id !== e.id && x.kv === e.kv).map(x => ({ x, r: at(x.id, ym) })).filter(z => sameHour(r, z.r) && ok(z.r.kV) && kvOk(z.x, z.r.kV));
  return o.length ? { kV: med(o.map(z => z.r.kV)), n: o.length, names: o.map(z => z.x.short).join(', '), agree: Math.max(...o.map(z => z.r.kV)) - Math.min(...o.map(z => z.r.kV)) < 0.015 * e.kv } : null;
}
/** The bus voltage where this reading is off it. Of two that differ, the one whose own amps and MVA do not fit its voltage is named; if that cannot be told, both. */
function kvOff(e, r, ym) {
  const b = ok(r?.kV) && kvOk(e, r.kV) ? busKv(e, r, ym) : null; if (!b || Math.abs(r.kV - b.kV) <= 0.015 * e.kv) return null;
  if (b.n === 1) { const mine = viErr(r), fit = viErr(r, b.kV); if (mine != null && Math.abs(mine) < Math.abs(fit) - 0.01 && Math.abs(mine) < 0.03) return null; }
  return b;
}
/** Amp, kV, MW, MVAr and MVA of one reading, and the same quantities of a pair at one hour, must agree within this. */
const TOL = 0.05;
/** MVAr of a pair: 5 % of the MVA, never under 5 MVAr (meter reading steps) nor over 15 (a pair on this register agrees within about 3). */
const qLim = (r, t) => Math.min(15, Math.max(5, TOL * Math.max(mvaOf(r), mvaOf(t))));
const viErr = (r, kV = r.kV) => { const s = mvaOf(r); return ok(r.A) && ok(kV) && ok(s) && s > 5 ? (SQ3 * kV * r.A / 1000 - s) / s : null; };
/** Both circuits of a pair at one hour carry nearly the same MVAr (within about 3 on this register). Their MVAr where they are further apart than qLim.
 *  mine: the reading here is the odd one, as its own amps, kV and MW fit the twin's MVAr better than its own. null: cannot be told. */
function mvarOff(e, r, ym) {
  const t = e.twin && at(e.twin, ym); if (!has(t) || !has(r) || !ok(r.MVAr) || !ok(t.MVAr) || !sameHour(r, t) || Math.abs(r.MVAr - t.MVAr) <= qLim(r, t) || Math.abs(r.MW - t.MW) > 0.1 * Math.max(r.MW, t.MW)) return null;
  const err = (x, q) => Math.abs(viErr({ ...x, MVAr: q }) ?? NaN), a = err(r, r.MVAr) - err(r, t.MVAr), b = err(t, t.MVAr) - err(t, r.MVAr);
  return { t, mine: !Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) < 0.008 ? null : a > b };
}
/** The power factor of an element for turning its average MW (the meters give no MVAr) into MVA and amps: the middle value of its own
 *  register over the last 12 entries, from MW and MVAr. The setting is used only where the register has fewer than three. */
let pfC = { of: null, m: {} };
export function pfOf(id) {
  if (pfC.of !== S.maxload) pfC = { of: S.maxload, m: {} };
  if (!(id in pfC.m)) { const v = S.maxload.filter(r => r.el === id && !r.der && ok(r.MVAr) && r.MW > 0).sort((p, q) => q.ym.localeCompare(p.ym)).slice(0, 12).map(r => r.MW / mvaOf(r)); pfC.m[id] = v.length >= 3 ? med(v) : null; }
  return pfC.m[id] || set().pf;
}
/** MVA of several elements in one hour: MW and MVAr are added apart, then combined. */
const mvaSum = v => Math.hypot(v.reduce((s, r) => s + r.MW, 0), v.reduce((s, r) => s + (r.MVAr || 0), 0));
/** Amp and MW do not fit each other: which one is out? The one further from the twin at that time, else from the element's own amps per MW record. */
function oddOne(e, r, ym) {
  const t = e.twin && at(e.twin, ym);
  let a = null, w = null;
  if (has(t) && ok(t.A) && Math.abs(viErr(t) ?? 1) < TOL) { a = t.A; w = mvaOf(t); }
  else { const p = S.maxload.filter(x => x.el === e.id && x.ym !== ym && x.ym >= ymAdd(ym, -12) && x.ym <= ymAdd(ym, 12) && ok(x.MW) && ok(x.A) && Math.abs(viErr(x) ?? 1) < TOL); if (p.length >= 3) { a = med(p.map(x => x.A)); w = med(p.map(mvaOf)); } }
  if (!(a > 0 && w > 0 && r.A > 0 && r.MW > 0)) return null;
  const da = Math.abs(Math.log(r.A / a)), dw = Math.abs(Math.log(mvaOf(r) / w)); return Math.abs(da - dw) < 0.04 ? '?' : dw > da ? 'MW' : 'A';
}
/** Share of a pair by energy: this element's average MW over its twin's, from the month's meter readings. */
function pairShare(e, ym) { const a = auditAvg(e, ym), b = e.twin && auditAvg(EL[e.twin], ym); return a && b && a.days >= 10 && a.days === b.days && b.mw > 10 && a.mw > 10 ? a.mw / b.mw : null; }
/** Kirchhoff's current law with maxima. At any hour, what one element carries is shared by the rest of its bus, so its maximum
 *  can never be more than the maxima of all the others added together, whatever hours they fall in. */
function busChecks(e, r, ym) {
  const out = [], S1 = mvaOf(r);
  for (const kv of [400, 220]) {
    if (!BUS[kv].includes(e.id)) continue; const B = busRows(kv, ym); if (!B) continue;
    const rest = B.filter(z => z.id !== e.id).reduce((s, z) => s + mvaOf(z.r), 0);
    if (S1 > rest * (1 + TOL) + 2) out.push({ lv: 'bad', t: `${kv} kV bus: ${f(S1)} MVA here is more than the maxima of every other element on the bus together (${f(rest)} MVA). What enters a bus must leave it: this load is too high, or another is too low.` });
    else if (e.kind === 'ict') { const t = at(e.twin, ym), L = B.filter(z => z.e.kind !== 'ict'), sum = L.reduce((s, z) => s + mvaOf(z.r), 0);
      if (L.length && has(t) && sameHour(r, t) && mvaSum([r, t]) > sum * (1 + TOL) + 2) out.push({ lv: L.length < BUS[kv].length - 2 ? 'warn' : 'bad', t: `${kv} kV bus: the two ICTs carried ${f(mvaSum([r, t]))} MVA in the same hour, but the maxima of all ${kv} kV lines add up to only ${f(sum)} MVA. A line's maximum is too low, or a line in service then is not in the register.` }); }
  }
  return out;
}
/** The substation as a whole for a month, for the panel on the register and loading pages. lv: good | warn | bad | '' (cannot be judged). */
export function stationCheck(ym) {
  const R = [], rows = MAXEL.map(e => ({ e, r: at(e.id, ym) })).filter(z => has(z.r)), a = at('ict1', ym), b = at('ict2', ym), both = has(a) && has(b), same = sameHour(a, b);
  const add = (g, name, val, lim, lv, note) => R.push({ g, name, val, lim, lv, note });
  for (const kv of [400, 220]) {
    const B = busRows(kv, ym), nm = `${kv} kV bus`;
    if (!B || !both) { const miss = BUS[kv].filter(id => !has(at(id, ym))).map(id => EL[id].short); add('Substation', nm, '–', '–', '', miss.length ? 'Not entered: ' + miss.join(', ') : ''); continue; }
    const L = B.filter(z => z.e.kind !== 'ict'), sum = L.reduce((s, z) => s + mvaOf(z.r), 0), I = same ? mvaSum([a, b]) : mvaOf(a) + mvaOf(b), big = B.map(z => ({ z, rest: B.reduce((s, y) => y === z ? s : s + mvaOf(y.r), 0) })).find(x => mvaOf(x.z.r) > x.rest * (1 + TOL) + 2);
    const over_ = same && I > sum * (1 + TOL) + 2;
    add('Substation', nm, `ICTs ${f(I)} MVA`, `lines ≤ ${f(sum)} MVA`, big ? 'bad' : over_ ? L.length < BUS[kv].length - 2 ? 'warn' : 'bad' : 'good', big ? `${big.z.e.short} alone exceeds all the others` : over_ ? 'The ICTs carried more than all the lines can account for' : `Lines can carry what the ICTs ${kv === 400 ? 'took' : 'gave'}${same ? ' in that hour' : ' (the two ICT maxima are at different hours)'}`);
  }
  for (const kv of [400, 220]) {
    const el = rows.filter(z => z.e.kv === kv && ok(z.r.kV)), t = el.filter(z => busKv(z.e, z.r, ym)), off = t.map(z => ({ z, b: kvOk(z.e, z.r.kV) ? kvOff(z.e, z.r, ym) : busKv(z.e, z.r, ym) })).filter(x => x.b);
    add('Substation', `${kv} kV voltage`, t.length ? `${t.length - off.length} of ${t.length} agree` : '–', 'same hour, same kV', !t.length ? '' : off.length ? 'warn' : 'good', off.length ? off.map(x => `${x.z.e.short} ${f(x.z.r.kV)} kV against ${f(x.b.kV)}`).join('; ') : t.length ? 'Elements read at the same hour show the same bus voltage' : 'No two elements peaked in the same hour');
  }
  const vi = rows.map(z => ({ z, d: viErr(z.r) })).filter(x => x.d != null), offV = vi.filter(x => Math.abs(x.d) > TOL);
  add('Equipment', 'Amp, kV, MW, MVAr, MVA in step', vi.length ? `${vi.length - offV.length} of ${vi.length} agree` : '–', 'within 5 %', !vi.length ? '' : offV.some(x => Math.abs(x.d) > 0.15) ? 'bad' : offV.length ? 'warn' : 'good', offV.map(x => `${x.z.e.short}: amps and kV give ${f(mvaOf(x.z.r) * (1 + x.d))} MVA, MW and MVAr ${f(mvaOf(x.z.r))} (${x.d > 0 ? '+' : ''}${f(100 * x.d)} %)`).join('; '));
  const noQ = rows.filter(z => !ok(z.r.MVAr));
  add('Equipment', 'MVAr entered', `${rows.length - noQ.length} of ${rows.length}`, 'needed for MVA', !rows.length ? '' : noQ.length ? 'warn' : 'good', noQ.length ? 'Missing: ' + noQ.map(z => z.e.short).join(', ') : '');
  const en = rows.map(z => ({ z, au: auditAvg(z.e, ym), ds: dayStats(z.e, ym) })).filter(x => x.au && x.ds), offE = en.filter(x => x.au.mw > x.z.r.MW * 1.01 || x.ds.hi.mw > x.z.r.MW * 1.02);
  add('Equipment', 'Maximum above daily averages', en.length ? `${en.length - offE.length} of ${en.length} agree` : '–', 'energy audit', !en.length ? '' : offE.length ? 'bad' : 'good', offE.length ? offE.map(x => `${x.z.e.short} ${f(x.z.r.MW)} MW, day average ${f(x.ds.hi.mw)}`).join('; ') : en.length ? '' : 'No meter readings for this month');
  for (const [p, q, name] of PAIRS) { const x = at(p, ym), y = at(q, ym), E = EL[p]; if (!has(x) && !has(y)) continue;
    if (!has(x) || !has(y)) { add('Pairs', name, '–', '–', 'warn', `${EL[has(x) ? q : p].short} not entered`); continue; }
    const c = pairDiff(E, x, y, ym); const da = c.same && ok(x.A) && ok(y.A) ? Math.abs(x.A - y.A) / Math.max(x.A, y.A) : 0;
    add('Pairs', name, `${f(mvaOf(x))} / ${f(mvaOf(y))} MVA`, `within ${f(100 * c.lim)} %`, c.d > c.lim || da > TOL ? 'warn' : 'good', `${da > TOL ? `Amps ${f(x.A)} / ${f(y.A)}, ${f(100 * da)} % apart; ` : ''}MVA ${f(100 * c.d, 1)} % apart${c.q ? ', after their share by energy' : ''}; ${c.same ? 'same hour' : 'different hours'}`); }
  return R;
}
/** How far apart the maxima of a pair are, allowing for the share each carried by energy (one circuit out for some days, unequal lengths). */
function pairDiff(e, r, t, ym) {
  const q = e.kind === 'ict' ? null : pairShare(e, ym), S1 = mvaOf(r), S2 = mvaOf(t), y = S2 * (q || 1), same = sameHour(r, t);   // MW and MVAr as one: the MVA
  const plain = Math.abs(S1 - S2) / Math.max(S1, S2), sh = Math.abs(S1 - y) / Math.max(S1, y), use = q && sh < plain;
  return { d: use ? sh : plain, q: use ? q : null, same, lim: e.kind === 'ict' || same ? TOL : 0.15 };
}
export function stationHtml(ym) {
  const R = stationCheck(ym), n = R.filter(x => x.lv === 'bad' || x.lv === 'warn').length, lab = { good: 'Agrees', warn: 'Look at', bad: 'Correct', '': 'No data' };
  let g = '';
  return `<section class="card stc"><header class="mr-ch"><b>${icon('review')} Substation, equipment and pair check · ${ymL(ym)}</b><span class="status ${n ? R.some(x => x.lv === 'bad') ? 'bad' : 'warn' : 'good'}">${n ? n + ' to look at' : 'all agree'}</span></header>
    <div class="stc-l">${R.map(x => `${x.g !== g ? `<h4>${esc(g = x.g)}</h4>` : ''}<div class="stc-r"><b>${esc(x.name)}</b><span class="num">${esc(x.val)}</span><span class="stc-m">${esc(x.lim)}</span><span class="status ${x.lv}">${lab[x.lv]}</span>${x.note ? `<small>${esc(x.note)}</small>` : ''}</div>`).join('')}</div>
    <p class="small muted mr-cn">The maxima fall at different hours, so a bus is checked by a limit that always holds: no element can carry more than all the others on its bus together.</p></section>`;
}

/** Checks for one element in one month. Each: { lv: bad | warn | info, t }. A check only points; it never changes a value. */
export const kvOk = (e, kV) => e.kv === 400 ? kV >= 340 && kV <= 450 : kV >= 180 && kV <= 250;
export function checks(e, r, ym) {
  const out = [], au = auditAvg(e, ym), S_ = mvaOf(r);
  if (r) out.push(...minChecks(e, r, ym, { au, ds: dayStats(e, ym) }));
  if (!r || !ok(r.MW ?? r.A)) { if (au && au.days > 20) out.push({ lv: 'warn', t: 'Not entered, though the energy audit has this month' }); return out; }
  const bk = ok(r.kV) ? busKv(e, r, ym) : null, qt = e.twin && at(e.twin, ym);
  if (ok(r.MW) && !ok(r.MVAr)) { const s = ok(r.A) && kvOk(e, r.kV) ? SQ3 * r.kV * r.A / 1000 : null, tq = sameHour(r, qt) && ok(qt.MVAr) ? qt.MVAr : null, q = tq ?? (s > r.MW * 1.01 && s < r.MW * 1.25 ? Math.sqrt(s * s - r.MW * r.MW) : null);
    out.push({ lv: 'warn', t: `MVAr not entered, so the MVA${e.kind === 'ict' ? ' and the loading are' : ' is'} too low${q != null ? `. ${tq != null ? `${EL[e.twin].short} had ${f(q, 1)} MVAr at the same hour` : `The amps and kV leave about ${f(q)} MVAr`}` : ''}`, fix: q != null ? { MVAr: +q.toFixed(1) } : null }); }
  const gone = [['A', 'Amp'], ['MW', 'MW'], ['kV', 'Voltage']].filter(([k]) => !ok(r[k])).map(x => x[1]);
  if (gone.length) out.push({ lv: 'warn', t: `${gone.join(' and ')} not entered, so amps, kV, MW and MVAr cannot be checked against each other` });
  const mo = mvarOff(e, r, ym);   // only to work out a correction when the MVA does not fit the amps
  if (ok(r.kV) && !kvOk(e, r.kV)) { const g = [bk ? bk.kV : NaN, r.kV - 600, r.kV / 10, r.kV - 100].find(x => kvOk(e, x)); out.push({ lv: 'bad', t: `Voltage ${f(r.kV)} kV is not possible on a ${e.kv} kV ${e.kind === 'ict' ? 'ICT (HV side)' : 'line'}${g ? `; ${f(g)} kV is likely meant` : ''}`, fix: g ? { kV: +g.toFixed(0) } : null }); }
  else if (ok(r.A) && ok(r.kV) && ok(S_) && S_ > 5) {
    const calc = SQ3 * r.kV * r.A / 1000, d = (calc - S_) / S_, Aexp = S_ * 1000 / (SQ3 * r.kV);
    if (Math.abs(d) > TOL) out.push({ lv: Math.abs(d) > 0.15 ? 'bad' : 'warn', t: `Amp does not agree with MW, MVAr and kV within 5 %: ${f(r.MW)} MW and ${f(r.MVAr, 1)} MVAr are ${f(S_)} MVA, but ${f(r.A)} A at ${f(r.kV)} kV is ${f(calc)} MVA. ${f(S_)} MVA needs about ${f(Aexp)} A (${d > 0 ? '+' : ''}${f(100 * d)} %)`, fix: { A: Math.round(Aexp) } });
    if (Math.abs(d) > TOL) { const c = out[out.length - 1];   // three ways to be wrong: the voltage, the MW or the amps
      if (bk && Math.abs(viErr(r, bk.kV)) < 0.03) { c.fix = { kV: Math.round(bk.kV) }; c.t += `. With the bus voltage of that hour, ${f(bk.kV)} kV (${bk.names}), they agree`; }
      else if (mo?.mine && Math.abs(viErr({ ...r, MVAr: mo.t.MVAr })) < 0.03) { c.fix = { MVAr: mo.t.MVAr }; c.t += `. With ${EL[e.twin].short}'s ${f(mo.t.MVAr, 1)} MVAr they agree`; }
      else if (sameHour(r, qt) && has(qt) && ok(qt.A) && Math.abs(r.A - qt.A) <= TOL * r.A && Math.abs(S_ - mvaOf(qt)) <= TOL * S_) { c.fix = null; c.t += `. ${EL[e.twin].short} shows the same amps and MVA at that hour, so this is not a typing error in one of them: check the kV, the MVAr and the panel meters`; }
      else if (oddOne(e, r, ym) === '?') { c.fix = null; c.t += '. Either could be wrong: read both again'; }
      else if (oddOne(e, r, ym) === 'MW') { const s = SQ3 * r.kV * r.A / 1000, mw = Math.sqrt(Math.max(0, s * s - (r.MVAr || 0) ** 2)); if (mw > 0) { c.fix = { MW: +mw.toFixed(1) }; c.t += `. The amps fit ${e.twin && has(at(e.twin, ym)) ? EL[e.twin].short : 'its own record'} better than the MW does; about ${f(mw)} MW fits the amps`; } } }
  }
  if (kvOff(e, r, ym) && !out.some(c => c.fix && 'kV' in c.fix)) {
    const mine = Math.abs(viErr(r) ?? 0), his = Math.abs(viErr(r, bk.kV) ?? 0), I_ = bk.n > 1 && bk.agree || his < mine - 0.01;
    out.push({ lv: 'warn', t: `${f(r.kV)} kV, but ${bk.names} show${bk.n > 1 ? '' : 's'} ${f(bk.kV)} kV at the same hour on the same ${e.kv} kV bus. One bus has one voltage.`, fix: I_ ? { kV: Math.round(bk.kV) } : null }); }
  if (r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && new Date(r.date + 'T00:00:00') > new Date()) out.push({ lv: 'bad', t: `Date ${fmtDate(r.date)} is still to come` });
  if (r.date && !String(r.date).startsWith(ym)) out.push({ lv: 'warn', t: `Date ${fmtDate(r.date)} is not in ${ymLong(ym)}` });
  if (!r.date) out.push({ lv: 'info', t: 'Date of the maximum not entered' });
  const p = loadPct(e, r);
  if (ok(p) && p > 100) out.push({ lv: 'bad', t: `Loaded to ${f(p)} % of its rating (${rating(e).v} ${rating(e).u})` });
  else if (ok(p) && p > 80) out.push({ lv: 'warn', t: `Above 80 % of its rating: ${f(p)} %` });
  const ds = dayStats(e, ym);
  if (ds && ok(r.MW) && ds.hi.mw > r.MW * 1.02 && !(au && au.mw > r.MW * 1.01)) out.push({ lv: 'bad', t: `The busiest day, ${fmtDate(ds.hi.d)}, averaged ${f(ds.hi.mw)} MW over 24 hours, above this maximum of ${f(r.MW)} MW. The maximum can never be below a daily average: check the MW, or that day's readings.` });
  if (ds && ok(r.MW) && r.date && String(r.date).startsWith(ym) && ds.by[r.date] != null && ds.mean > 10 && ds.by[r.date] < 0.5 * ds.mean)
    out.push({ lv: 'warn', t: `On ${fmtDate(r.date)}, the date given for the maximum, the element averaged only ${f(ds.by[r.date])} MW (month ${f(ds.mean)} MW). A maximum falls on a loaded day: check the date. The busiest day was ${fmtDate(ds.hi.d)}.`, fix: { date: ds.hi.d }, fixL: `Use ${fmtDate(ds.hi.d)}` });
  if (ds && ds.mean > 10 && ds.lo.mw < 0.05 * ds.mean) out.push({ lv: 'info', t: `Lowest day ${fmtDate(ds.lo.d)}: ${f(ds.lo.mw)} MW, close to nothing. An outage that day, or readings not taken.` });
  if (ok(r.MW) && ok(r.MVAr) && r.MW > 20 && Math.abs(r.MVAr) > 1.1 * r.MW) out.push({ lv: 'warn', t: `MVAr ${f(r.MVAr, 1)} is larger than MW ${f(r.MW)} (power factor ${(r.MW / Math.hypot(r.MW, r.MVAr)).toFixed(2)}). MW and MVAr may be swapped.`, fix: { MW: r.MVAr, MVAr: r.MW }, fixL: 'Swap MW and MVAr' });
  if (r.time && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(String(r.time))) out.push({ lv: 'warn', t: `Time "${r.time}" is not a time of day (hh:mm)` });
  // against the element's own record: a maximum far from its usual level is a spike or a typing error (a digit too many or too few)
  const past = S.maxload.filter(x => x.el === e.id && x.ym < ym && x.ym >= ymAdd(ym, -12) && ok(x.MW) && x.MW > 0 && !x.der).map(x => x.MW).sort((p, q) => p - q);
  if (ok(r.MW) && past.length >= 3) { const md = past[past.length >> 1];
    // the twin rose or fell with it and the amps agree: the load changed, it is not a typing error
    const tw = e.twin && at(e.twin, ym), real = has(tw) && Math.abs(tw.MW - r.MW) < 0.1 * Math.max(tw.MW, r.MW) && Math.abs(viErr(r) ?? 1) < TOL;
    if (!real && md > 20 && (r.MW > 1.8 * md || r.MW < 0.45 * md)) {
      const alt = [r.MW / 10, r.MW * 10, r.MW / 100].find(x => x >= 0.6 * md && x <= 1.6 * md);
      out.push({ lv: 'warn', t: `${f(r.MW)} MW is ${r.MW > md ? f(r.MW / md, 1) + ' times' : f(100 * r.MW / md) + ' % of'} its usual maximum (median of the last ${past.length} months: ${f(md)} MW)${alt ? `; ${f(alt, 1)} MW fits its record` : ''}. Check for a typing error.`, fix: alt ? { MW: +alt.toFixed(1) } : null }); } }
  if (au && ok(r.MW)) {
    if (au.mw > r.MW * 1.01) out.push({ lv: 'bad', t: `The energy audit's average, ${f(au.mw)} MW, is above this maximum of ${f(r.MW)} MW. One of them is wrong: check the maximum entry and the month's meter readings.` });
    else { const lf = au.mw / r.MW; if (lf < 0.25 && au.days > 20) out.push({ lv: 'warn', t: `Load factor ${f(100 * lf)} % is very low: the maximum may be a short spike or a typing error` }); }
  }
  if (ok(r.avg) && ok(r.MW) && r.avg > r.MW * 1.01) out.push({ lv: 'bad', t: `The average in the register, ${f(r.avg, 1)} MW, is above the maximum of ${f(r.MW)} MW. An average can never be above the maximum.` });
  if (ok(r.MW)) out.push(...busChecks(e, r, ym));
  if (au && ok(r.avg) && r.avg > 0) { const d = r.avg - au.mw; if (Math.abs(d) > Math.max(5, 0.05 * au.mw)) out.push({ lv: 'warn', t: `Average in the register, ${f(r.avg, 1)} MW, differs from the energy audit's ${f(au.mw, 1)} MW by ${f(Math.abs(d), 1)} MW` }); }
  if (e.twin) { const t = at(e.twin, ym), T = EL[e.twin];
    if (t && ok(t.MW) && ok(r.MW) && Math.max(r.MW, t.MW) > 20) {
      const { d, same, lim, q } = pairDiff(e, r, t, ym);
      if (d > lim) out.push({ lv: 'warn', t: `${T.name} peaked at ${f(mvaOf(t))} MVA against ${f(mvaOf(r))} MVA here (${f(100 * d)} % apart). The pair runs in parallel and shares load ${e.kind === 'ict' ? 'almost equally (within about 2 % on this register)' : 'nearly equally'}${q ? `; the month's energy gives this one ${f(100 * q)} % of its twin` : ''}${same ? '. Both are at the same hour' : '; the two maxima are at different times, which explains part of it'}` });
      else if (ok(r.A) && ok(t.A) && same && Math.abs(r.A - t.A) / Math.max(r.A, t.A) > TOL) out.push({ lv: 'warn', t: `Same moment as ${T.name}, nearly the same MVA, but ${f(r.A)} A against ${f(t.A)} A: one of the Amp values may be mistyped` });
    } }
  return out;
}
const sev = cs => cs.some(c => c.lv === 'bad') ? 'bad' : cs.some(c => c.lv === 'warn') ? 'warn' : cs.length ? 'info' : 'good';

// ---------- reading the MSETCL workbook ----------
async function readWorkbook(file) {
  const files = await unzip(file instanceof ArrayBuffer ? file : await file.arrayBuffer()), dec = new TextDecoder(), get = n => files.find(x => x.name === n);
  const xml = n => { const x = get(n); return x ? new DOMParser().parseFromString(dec.decode(x.data), 'application/xml') : null; };
  const ss = xml('xl/sharedStrings.xml'), shared = ss ? [...ss.getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent).join('')) : [];
  const wb = xml('xl/workbook.xml'), rels = xml('xl/_rels/workbook.xml.rels');
  const target = {}; for (const r of rels.getElementsByTagName('Relationship')) target[r.getAttribute('Id')] = r.getAttribute('Target').replace(/^\/?(xl\/)?/, 'xl/');
  const sheets = [...wb.getElementsByTagName('sheet')].map(s => ({ name: s.getAttribute('name'), path: target[s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')] }));
  const out = [], found = [];
  for (const sh of sheets) {
    const e = MAXEL.find(x => x.sheet.test(sh.name.trim())); if (!e || !sh.path) continue;
    const doc = xml(sh.path); if (!doc) continue;
    const cells = {};
    for (const c of doc.getElementsByTagName('c')) {
      const ref = c.getAttribute('r'), t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0], is = c.getElementsByTagName('is')[0];
      let val = v ? v.textContent : is ? is.textContent : null; if (val == null) continue;
      if (t === 's') val = shared[+val]; else if (t !== 'str' && t !== 'inlineStr' && val !== '' && isFinite(+val)) val = +val;
      cells[ref] = val;
    }
    // the monthly table follows the "MAX LOADING DETAILS" heading: Month, Amp, MW, Date, Time, C MVAr, C Voltage, MAX MVA, CPD, NCPD, Average
    let r0 = 0; for (let r = 1; r < 400; r++) if (String(cells['A' + r] || '').toUpperCase().includes('MAX LOADING DETAILS')) { r0 = r; break; }
    if (!r0) continue;
    while (r0 < 420 && String(cells['A' + r0] || '').trim().toLowerCase() !== 'month') r0++;
    let n = 0;
    for (let r = r0 + 1; r < r0 + 1200; r++) {
      const m = cells['A' + r]; if (m == null || m === '') { if (cells['A' + (r + 1)] == null && cells['A' + (r + 2)] == null && r > r0 + 2) break; continue; }
      const ym = toYM(m); if (!ym) continue;
      const A = num(cells['B' + r]), MW = num(cells['C' + r]); if (!ok(A) && !ok(MW)) continue;
      out.push({ el: e.id, ym, A, MW, date: toDate(cells['D' + r]), time: toTime(cells['E' + r]), MVAr: num(cells['F' + r]), kV: num(cells['G' + r]), avg: num(cells['K' + r]) || '' });
      n++;
    }
    found.push({ e, sheet: sh.name, n });
  }
  return { rows: out, found };
}
const num = x => x === '' || x == null || !isFinite(+x) ? null : +x;
const serial = n => new Date(Date.UTC(1899, 11, 30) + Math.round(n * 864e5));
const pad = n => String(n).padStart(2, '0');
function toYM(m) { if (typeof m === 'number') { const d = serial(m); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; } const s = String(m); let x = s.match(/(\d{4})-(\d{2})/); if (x) return `${x[1]}-${x[2]}`; x = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/); return x ? `${x[3]}-${pad(x[2])}` : null; }
function toDate(v) { if (v == null || v === '') return ''; if (typeof v === 'number') { const d = serial(v); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; } const x = String(v).match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/); return x ? `${x[3]}-${pad(x[2])}-${pad(x[1])}` : String(v); }
function toTime(v) { if (v == null || v === '') return ''; if (typeof v === 'number') { const m = Math.round((v % 1) * 1440); return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`; } const x = String(v).match(/(\d{1,2}):(\d{2})/); return x ? `${pad(x[1])}:${x[2]}` : String(v); }

// ---------- the page ----------
export function maxloadPage(main, arg) {
  const [p1, p2] = String(arg || '').split('/'), ms = months();
  const head = (sub, extra = '') => top('Max and min loading', sub, extra) + repSeg('maxload');
  const actions = `${isStaff() ? `<button class="btn pri sm" id="mlEnter" aria-label="Enter a month">${icon('edit')} Enter<span class="dk"> a month</span></button>` : ''}${isAdmin() ? `<button class="btn sm" id="mlImp" aria-label="Import workbook">${icon('down')} Import<span class="dk"> workbook</span></button><input type="file" id="mlFile" accept=".xlsx" hidden>` : ''}`;
  if (!ms.length) {
    main.innerHTML = head('ICTs and lines, month by month', actions) + srcNote() + `<section class="card empty">${S.maxFile?.none ? 'The workbook <b>Max Loading Info of ICTs and Lines</b> is not linked yet: the admin adds its Drive file ID as the Script property <b>MAX_FILE_ID</b> and deploys Code.gs as a new version. ' : !S.maxFile ? 'Reading the workbook from Drive… If this stays, the data service has not been updated yet (deploy the latest Code.gs as a new version). ' : ''}No maximum loading recorded yet. ${isAdmin() ? 'Import the MSETCL workbook (Max Loading Info of ICTs and Lines) to bring in its history, or enter a month.' : isStaff() ? 'Enter the first month.' : 'An engineer enters it each month.'}</section>`;
    wire(main); return;
  }
  const view = p1 === 'el' ? 'el' : p1 === 'all' ? 'all' : p1 === 'report' ? 'report' : 'month';
  const ym = view === 'month' && ms.includes(p1) ? p1 : view === 'report' && ms.includes(p2) ? p2 : ms[0];
  const e = view === 'el' ? (EL[p2] || null) : null;
  const tabs = `<nav class="seg mlseg" role="tablist" aria-label="View">
    <a role="tab" href="#/maxload/${ym}" aria-selected="${view === 'month'}">${icon('cal')} Month</a>
    <a role="tab" href="#/maxload/all" aria-selected="${view === 'all'}">${icon('report')} All-time and yearly</a>
    <a role="tab" href="#/maxload/el${e ? '/' + e.id : ''}" aria-selected="${view === 'el'}">${icon('gauge')} One element</a>
    <a role="tab" href="#/maxload/report/${ym}" aria-selected="${view === 'report'}">${icon('download')} Report</a>
    <a role="tab" href="#/maxsheet" aria-selected="false">${icon('edit')} Edit register</a></nav>`;
  if (view === 'month') monthView(main, ym, ms, head, actions, tabs);
  else if (view === 'all') allView(main, head, actions, tabs);
  else if (view === 'el') e ? elView(main, e, head, actions, tabs) : pickView(main, ms[0], head, actions, tabs);
  else reportView(main, ym, ms, head, actions, tabs);
  wire(main);
  if (view !== 'report') addExport(main, { name: view === 'month' ? `Maximum-loading-${ym}` : view === 'el' ? `Maximum-loading-${e?.name || 'elements'}` : 'Maximum-loading-all-time', footer: `Maximum loading · ${view === 'month' ? ymLong(ym) : view === 'el' ? (e?.name || 'elements') : 'all-time and yearly'} · 400 kV Karjat` });
}

// parallel pairs: if one trips at the peak, the other carries both (N-1). The two maxima may be at different
// times, so the sum of maxima is an upper bound unless both are at the same date and hour.
export const PAIRS = [['ict1', 'ict2', 'ICT-1 + ICT-2'], ['404', '407', 'Girawali Ckt-1 + Ckt-2'], ['410', '413', 'Lonikand Ckt-1 + Ckt-2'], ['211', '212', 'Jeur Ckt-1 + Ckt-2']];
export function n1(pr, ym) {
  const [a, b] = pr.map(id => rowAt(id, ym)), e = EL[pr[0]], R = rating(e);
  if (!a || !b) return null;
  const v = R.u === 'MVA' ? [mvaOf(a), mvaOf(b)] : [a.A, b.A]; if (!v.every(ok)) return null;
  const one = R.u === 'MVA' && sameHour(a, b) ? mvaSum([a, b]) : v[0] + v[1];   // same hour: MW and MVAr add apart
  return { e, a, b, sum: one, p: 100 * one / R.v, R, same: !!a.date && a.date === b.date && a.time === b.time, bal: 100 * Math.abs(v[0] - v[1]) / Math.max(v[0], v[1]) };
}
const bandC = p => !ok(p) ? '' : p > 80 ? 'bad' : p > 60 ? 'warn' : 'good';
const ymAdd = (ym, k) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5) - 1 + k, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const heat = p => !ok(p) ? 'mx-h0' : p > 100 ? 'mx-hb' : p > 80 ? 'mx-hw' : p > 60 ? 'mx-h4' : p > 40 ? 'mx-h3' : p > 20 ? 'mx-h2' : 'mx-h1';
const delta = (now, then, u = '') => ok(now) && ok(then) && then ? `<span class="mx-d ${now > then ? 'up' : now < then ? 'dn' : ''}">${now > then ? '▲' : now < then ? '▼' : '='} ${f(Math.abs(now - then))}${u}</span>` : '<span class="mx-d">–</span>';
export function srcNote() {
  if (S.mmError) return `<div class="mx-src warn">${icon('info')}<span><b>The minimum values could not be read.</b> ${esc(S.mmError)} Reload the page to try again.</span></div>`;
  const n = S.maxload.length;
  if (S.maxSrc === 'demo') return `<div class="mx-src warn">${icon('info')}<span><b>Made-up register.</b> The Demo invents maximum loading around its synthetic readings, so the values are not your substation's. ${isAdmin() ? 'Use <b>Import workbook</b> with the MSETCL file: it is kept in this browser only and replaces the made-up register here.' : ''}</span></div>`;
  if (S.maxSrc === 'imported') return `<div class="mx-src">${icon('check')}<span><b>Your imported register</b> · ${n} monthly rows, kept in this browser only. The meter readings beside it are still the Demo's, so checks against the energy audit average are not meaningful here.</span><button class="btn ghost sm" id="mxForget">Remove it from this browser</button></div>`;
  return '';
}
function monthView(main, ym, ms, head, actions, tabs) {
  const rows = MAXEL.map(e => { const r = rowAt(e.id, ym), cs = checks(e, r, ym), au = auditAvg(e, ym); return { e, r, cs, au, p: loadPct(e, r), pPrev: loadPct(e, rowAt(e.id, ymAdd(ym, -1))), pYr: loadPct(e, rowAt(e.id, ymAdd(ym, -12))), pk: pkS(e.id, ym), lf: au && ok(r?.MW) && r.MW > 0 ? 100 * au.mw / r.MW : null }; });
  const ent = rows.filter(x => x.r && ok(x.r.MW ?? x.r.A)).length, nBad = rows.filter(x => sev(x.cs) === 'bad').length, nWarn = rows.filter(x => sev(x.cs) === 'warn').length;
  const ic = rows.filter(x => x.e.kind === 'ict'), pi = n1(PAIRS[0], ym);
  const lines = rows.filter(x => x.e.kind !== 'ict' && ok(x.p)).sort((p, q) => q.p - p.p), topL = lines[0];
  const pairs = PAIRS.map(pr => n1(pr, ym)).filter(Boolean), worstN1 = [...pairs].sort((p, q) => q.p - p.p)[0];
  const hm = ms.filter(m => m <= ym).slice(0, 12).reverse();
  const gauge = x => { const p = x.p, S_ = mvaOf(x.r), dash = 2 * Math.PI * 52, fr = ok(p) ? Math.min(1, p / 100) : 0;
    return `<a class="mx-g" href="#/maxload/el/${x.e.id}"><span class="mx-gr">${ring({ v: ok(p) ? p : null, dp: 0, unit: '%', frac: fr, color: tone(p), mark: 0.8, foot: `${f(S_, 1)} MVA` })}</span><div class="gl"><b>${esc(x.e.short)}</b><span class="tri">${trio(x.e, x.r)}</span><span>${f(x.r?.kV)} kV · ${f(x.r?.MVAr, 1)} MVAr</span><span>${x.r?.date ? fmtDate(x.r.date) : '–'} ${esc(x.r?.time || '')}</span></div></a>`; };

  const ranked = rows.filter(x => ok(x.p)).sort((p, q) => q.p - p.p), topA = ranked[0];
  const movers = rows.filter(x => ok(x.p) && ok(x.pPrev) && Math.abs(x.p - x.pPrev) >= 0.5).sort((p, q) => Math.abs(q.p - q.pPrev) - Math.abs(p.p - p.pPrev)).slice(0, 5);
  const n80 = ranked.filter(x => x.p > 80).length, lfs = rows.map(x => x.lf).filter(ok), lfAvg = lfs.length ? lfs.reduce((p, q) => p + q, 0) / lfs.length : null;
  const prevTop = rows.map(x => x.pPrev).filter(ok), pTopPrev = prevTop.length ? Math.max(...prevTop) : null;
  const heroHTML = () => {
    const say = (topA ? `<b>${esc(topA.e.name)}</b> came closest to its rating at <b>${f(topA.p)} %</b> (${trio(topA.e, topA.r)}${topA.r?.date ? ` on ${fmtDate(topA.r.date).replace(/-\d{4}$/, '')}${topA.r.time ? ' at ' + esc(topA.r.time) : ''}` : ''}).` : 'Nothing entered for this month yet.')
      + (pi ? ` If one ICT trips at the peak, the other would carry <b>${f(pi.p)} %</b> of its rating, ${pi.p > 100 ? 'more than it can hold without load relief' : pi.p > 80 ? 'with little margin left' : 'with comfortable margin'}.` : '')
      + (ranked.length ? ` <b>${n80}</b> of ${ranked.length} element${ranked.length > 1 ? 's' : ''} went above 80 %.` : '')
      + (ok(lfAvg) ? ` On average they ran at <b>${f(lfAvg)} %</b> of their peak (load factor), so the peaks are ${lfAvg > 75 ? 'close to the everyday load' : lfAvg > 55 ? 'moderate spikes over the everyday load' : 'short spikes well above the everyday load'}.` : '')
      + (nBad + nWarn ? ` ${nBad + nWarn} entr${nBad + nWarn > 1 ? 'ies need' : 'y needs'} a look below.` : ' Every entry passes the checks.');
    const R = 54, Cc = 2 * Math.PI * R, v = pi ? pi.p : topA?.p, fr = ok(v) ? Math.min(1, v / 120) : 0;
    return `<section class="rh-hero card mx-hero2">
      <div class="rh-hl"><span class="rh-eye">${icon('gauge')} Peak loading at a glance</span><h2>${ymLong(ym)}</h2><p class="rh-say">${say}</p>
        <div class="rh-kp mx-kp">
          <a href="${topA ? `#/maxload/el/${topA.e.id}` : '#/maxload'}"><span>Highest loading</span><b class="num ${bandC(topA?.p)}-t">${f(topA?.p)}<small> %</small></b>${ok(pTopPrev) && topA ? delta(topA.p, pTopPrev, ' pts') : '<span class="mx-d">–</span>'}</a>
          <a href="#/maxload/el/ict1"><span>ICT N-1</span><b class="num ${bandC(pi?.p)}-t">${f(pi?.p)}<small> %</small></b><span class="mx-d">${pi ? `${f(pi.sum, 0)} MVA on one` : 'not entered'}</span></a>
          <a href="#mxhd" data-scroll><span>Above 80 %</span><b class="num ${n80 ? 'bad-t' : 'good-t'}">${n80}<small> / ${ranked.length}</small></b><span class="mx-d">${n80 ? 'little headroom' : 'all with headroom'}</span></a>
          <a href="#mxhd" data-scroll><span>Load factor</span><b class="num">${f(lfAvg)}<small> %</small></b><span class="mx-d">average ÷ maximum</span></a>
          <a href="#mxck" data-scroll><span>Checks</span><b class="num ${nBad ? 'bad-t' : nWarn ? 'warn-t' : 'good-t'}">${nBad + nWarn}</b><span class="mx-d">${ent} of ${MAXEL.length} entered</span></a>
        </div></div>
      <a class="rh-ring mx-ring ${bandC(v)}" href="#/maxload/el/ict1" aria-label="ICT N-1 ${f(v)} %">
        ${ring({ v: ok(v) ? v : null, dp: 0, unit: '%', frac: fr, cls: bandC(v), mark: 100 / 120, label: pi ? 'ICT N-1 loading' : 'highest loading', foot: pi ? 'both ICTs on one' : '' })}</a>
    </section>`;
  };
  let grp = '';
  main.innerHTML = head(`${ymLong(ym)} · highest loading of each ICT and line`, `<div class="mx-nav"><a class="btn ghost sm" ${ms.includes(ymAdd(ym, -1)) ? `href="#/maxload/${ymAdd(ym, -1)}"` : 'aria-disabled="true"'} aria-label="Previous month">‹</a><select id="mlym" aria-label="Month">${ms.map(m => `<option value="${m}" ${m === ym ? 'selected' : ''}>${ymLong(m)}</option>`).join('')}</select><a class="btn ghost sm" ${ms.includes(ymAdd(ym, 1)) ? `href="#/maxload/${ymAdd(ym, 1)}"` : 'aria-disabled="true"'} aria-label="Next month">›</a></div>${actions}`) + tabs + srcNote() + dueNote() +
  `${heroHTML()}
  <div class="mx-two">
    <section class="card mx-ict"><h3>${icon('gauge')} ICTs at their maximum <span class="sp"></span><span class="small muted">MVA on ${set().ict} MVA · mark at 80 %</span></h3>
      <div class="mx-gs">${ic.map(gauge).join('')}</div>
      ${pi ? `<div class="mx-pair"><div><span class="lab">Share between the two</span><b class="${pi.bal > 5 ? 'warn-t' : ''}">${f(pi.bal, 1)} % apart</b><small>${pi.same ? 'both at the same hour' : 'maxima at different times'}</small></div>
        <div><span class="lab">If one ICT trips (N-1)</span><b class="${pi.p > 80 ? 'warn-t' : ''}">${f(pi.p)} %</b><small>${f(pi.sum, 0)} MVA on one ${set().ict} MVA ICT${pi.same ? '' : ' · upper bound'}${pi.p > 100 ? ' · relies on load shedding or the ICT\'s short-time overload' : ''}</small></div></div>` : ''}
      <div class="mx-tr"><div class="lab">ICT maximum MVA · last ${Math.min(12, hm.length)} months</div><div id="mxIct"></div></div>
    </section>
    <div class="mx-col">
      <section class="card mx-n1c"><h3>${icon('bolt')} If one of a pair trips <span class="sp"></span><span class="small muted">sum of both maxima on one</span></h3>
        <div class="mx-nr mx-hh"><span></span><span class="mx-nk"><span>0</span><span style="left:${(100 / 1.5).toFixed(1)}%">100 %</span><span style="left:100%">150</span></span><span></span></div>
        ${pairs.map(x => { const nm = PAIRS.find(q => q[0] === x.e.id)[2], c = bandC(x.p); return `<a class="mx-nr" href="#/maxload/el/${x.e.id}"><span class="n">${esc(nm)}<small>${x.same ? 'maxima at the same hour' : 'upper bound · maxima at different times'}</small></span><span class="mx-nb"><i class="${c}" style="width:${Math.min(100, x.p / 1.5).toFixed(1)}%"></i><u style="left:${(100 / 1.5).toFixed(1)}%"></u></span><b class="num ${c}-t">${f(x.p)} %</b></a>`; }).join('') || '<p class="muted">Not entered for both circuits of any pair.</p>'}
      </section>
      <section class="card mx-mv"><h3>${icon('spark')} Biggest moves <span class="sp"></span><span class="small muted">on ${ymLong(ymAdd(ym, -1))}, % points</span></h3>
        ${movers.length ? movers.map(x => { const d = x.p - x.pPrev; return `<a class="mx-mr" href="#/maxload/el/${x.e.id}"><span class="n">${esc(x.e.name)}</span><span class="fr num">${f(x.pPrev)} → <b>${f(x.p)} %</b></span><span class="mx-dd ${d > 0 ? (x.p > 80 ? 'bad' : 'up') : 'dn'}">${d > 0 ? '▲' : '▼'} ${f(Math.abs(d))}</span></a>`; }).join('') : '<p class="muted">No earlier month to compare.</p>'}
      </section>
    </div>
  </div>
  <section class="card mx-hd" id="mxhd"><h3>${icon('report')} Headroom of every ICT and line <span class="sp"></span><span class="small muted">sorted by maximum loading · tap a row</span></h3>
    <div class="mx-lgd"><span><i class="f"></i>month's maximum</span><span><i class="a"></i>average from the energy audit</span><span><i class="pv"></i>month before</span><span><i class="pk"></i>all-time maximum</span><span><i class="z"></i>bands: under 60 · 60–80 · over 80 %</span></div>
    <div class="mx-hl"><div class="mx-hr mx-hh"><span></span><span></span><span class="mx-sc"><span>0</span><span style="left:${(60 / 1.2).toFixed(1)}%">60</span><span style="left:${(100 / 1.2).toFixed(1)}%">100 %</span></span><span></span></div><div class="mx-hr mx-hh h2"><span></span><span></span><span class="mx-sc"><span>0</span><span style="left:${(60 / 1.2).toFixed(1)}%">60</span><span style="left:${(100 / 1.2).toFixed(1)}%">100 %</span></span><span></span></div>${ranked.map((x, i) => { const P = v => (Math.min(120, Math.max(0, v)) / 1.2).toFixed(1), c = bandC(x.p), ap = ok(x.lf) && ok(x.p) ? x.lf * x.p / 100 : null, pp = loadPct(x.e, x.pk);
      return `<a class="mx-hr${i < 3 ? ' top' : ''}" href="#/maxload/el/${x.e.id}"><span class="rk">${i + 1}</span><span class="n">${esc(x.e.name)}<small class="tri">${trio(x.e, x.r)}</small></span>
        <span class="mx-ht"><i class="${c}" style="width:${P(x.p)}%"></i>${ok(ap) ? `<u style="left:${P(ap)}%" title="average ${f(ap)} %"></u>` : ''}${ok(x.pPrev) ? `<s style="left:${P(x.pPrev)}%" title="month before ${f(x.pPrev)} %"></s>` : ''}${ok(pp) ? `<em style="left:${P(pp)}%" title="all-time ${f(pp)} %"></em>` : ''}<b style="left:${P(100)}%"></b></span>
        <span class="v"><b class="num ${c}-t">${f(x.p)} %</b><small>${x.p >= 100 ? `${f(x.p - 100)} % over` : `${f(100 - x.p)} % spare`}</small></span></a>`; }).join('')}
      ${rows.filter(x => !ok(x.p)).map(x => `<a class="mx-hr none" href="#/maxload/el/${x.e.id}"><span class="rk">–</span><span class="n">${esc(x.e.name)}</span><span class="mx-ht"></span><span class="v"><small>not entered</small></span></a>`).join('')}</div>
  </section>
  ${hm.length > 1 ? `<section class="card"><h3>${icon('cal')} Loading over the last ${hm.length} months <span class="sp"></span><span class="small muted">% of rating · tap a cell</span></h3><div class="scroll"><table class="mx-hm"><thead><tr><th class="l"></th>${hm.map(m => `<th class="${m === ym ? 'cur' : ''}">${MON[+m.slice(5) - 1]}<small>${m.slice(2, 4)}</small></th>`).join('')}</tr></thead><tbody>
    ${MAXEL.map(e => `<tr><td class="l">${esc(e.name)}</td>${hm.map(m => { const p = loadPct(e, rowAt(e.id, m)), c = sev(checks(e, rowAt(e.id, m), m)); return `<td class="${heat(p)}${m === ym ? ' cur' : ''}"><a href="#/maxload/${m}" title="${esc(e.name)} · ${ymLong(m)}">${f(p)}${c === 'bad' ? '<span class="mx-ck"></span>' : ''}</a></td>`; }).join('')}</tr>`).join('')}
  </tbody></table></div><div class="mx-key"><span class="mx-h1"></span>under 20<span class="mx-h2"></span>20–40<span class="mx-h3"></span>40–60<span class="mx-h4"></span>60–80<span class="mx-hw"></span>80–100<span class="mx-hb"></span>over 100 %<span class="ckk"><span class="mx-ck"></span>a check to correct</span></div></section>` : ''}
  <section class="card"><h3>${icon('report')} Details · ${ymLong(ym)}</h3><div class="scroll"><table class="tbl mlt"><thead><tr><th class="l" style="min-width:210px">Element</th><th>Max MW</th><th>MVA</th><th>Amp</th><th>kV</th><th>When</th><th class="l" style="min-width:150px">Loading on rating</th><th>vs last month<small>% points</small></th><th>vs a year ago<small>% points</small></th><th>Highest · ${spanLabel()}<small>% · month</small></th><th class="c-avg">Average MW<small>energy audit</small></th><th>Load factor</th><th class="l">Checks</th></tr></thead><tbody>
  ${rows.map(({ e, r, cs, au, p, pPrev, pYr, pk, lf }) => { const g = grp !== e.grp ? `<tr class="grp"><td colspan="13">${esc(e.grp)}</td></tr>` : ''; grp = e.grp; const s = sev(cs), pp = loadPct(e, pk);
    return g + `<tr class="go${pk && r === pk ? ' pk' : ''}" data-el="${e.id}" tabindex="0"><td class="l"><a href="#/maxload/el/${e.id}"><b>${esc(e.name)}</b></a></td>
      <td class="num"><b>${f(r?.MW)}</b></td><td class="num">${f(mvaOf(r), 1)}</td><td class="num">${f(r?.A)}</td><td class="num">${f(r?.kV)}</td>
      <td class="num">${atDT(r, false)}</td>
      <td class="l">${ok(p) ? `<div class="mlbar ${p > 100 ? 'bad' : p > 80 ? 'warn' : ''}"><i style="width:${Math.min(100, p)}%"></i><span class="m80"></span></div><small class="tri">${trio(e, r)}</small>` : '–'}</td>
      <td class="num">${delta(p, pPrev)}</td><td class="num">${delta(p, pYr)}</td>
      <td class="num">${ok(pp) ? `${f(pp)} %<small>${r === pk ? 'this month' : ymL(pk.ym)}</small>` : '–'}</td>
      <td class="num c-avg">${au ? f(au.mw, 1) : '–'}${au ? `<small>${au.days} days</small>` : ''}</td><td class="num">${ok(lf) ? f(lf) + ' %' : '–'}</td>
      <td class="l">${cs.length ? `<span class="status ${s === 'info' ? 'info' : s}">${cs.length} ${s === 'bad' ? 'to correct' : s === 'warn' ? 'to look at' : 'note'}</span>` : r ? '<span class="status good">in order</span>' : '<span class="status">not entered</span>'}</td></tr>`; }).join('')}
  </tbody></table></div>
  <p class="small muted" style="margin-top:10px">Loading: ICTs on MVA (from MW and MVAr) against ${set().ict} MVA; 400 kV lines on amps against ${set().a400} A; 220 kV lines against ${set().a220} A (Admin → Settings). N-1: the sum of the pair's maxima on one element's rating. Average: the element's energy both ways from the energy audit ÷ hours. Load factor = average ÷ maximum.</p></section>
  ${monthMM(ym, isStaff())}
  ${stationHtml(ym)}
  ${rows.some(x => x.cs.length) ? `<section class="card" id="mxck"><h3>${icon('spark')} What the checks found · ${ymLong(ym)}</h3><ul class="insights">${rows.filter(x => x.cs.length).flatMap(x => x.cs.map(c => `<li><span class="k ${c.lv === 'info' ? 'info' : c.lv}"></span><span><b>${esc(x.e.name)}:</b> ${esc(c.t)}</span></li>`)).join('')}</ul><p class="small muted">Nothing is changed automatically. Correct a value with <b>Enter a month</b>.</p></section>` : ''}`;
  $('#mlym').onchange = ev => location.hash = '#/maxload/' + ev.target.value;
  $$('[data-scroll]', main).forEach(a => a.onclick = ev => { ev.preventDefault(); const t = $(a.getAttribute('href'), main) || $('.mlt', main); t?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $$('tr.go', main).forEach(tr => { const go = () => location.hash = '#/maxload/el/' + tr.dataset.el; tr.onclick = ev => { if (!ev.target.closest('a')) go(); }; tr.onkeydown = ev => { if (ev.key === 'Enter') go(); }; });
  const tm = hm.length ? hm : [ym];
  if ($('#mxIct')) chart($('#mxIct'), { labels: tm.map(m => `${MON[+m.slice(5) - 1]} ${m.slice(2, 4)}`), h: 170, unit: 'MVA', fmt: v => v.toFixed(0), ref: [{ v: set().ict * 0.8, label: '80 %' }],
    series: [{ name: 'ICT-1', values: tm.map(m => mvaOf(rowAt('ict1', m))), color: 'var(--a2)', type: 'line', fmt: v => v.toFixed(1) + ' MVA' }, { name: 'ICT-2', values: tm.map(m => mvaOf(rowAt('ict2', m))), color: 'var(--a4)', type: 'line', labels: false, fmt: v => v.toFixed(1) + ' MVA' }] });
}

function fyTable() {
  const fys = [...new Set(S.maxload.map(r => fyOf(r.ym)))].sort();
  return { fys, rows: MAXEL.map(e => ({ e, cells: fys.map(fy => peak(rowsOf(e.id).filter(r => fyOf(r.ym) === fy))) })) };
}
function allView(main, head, actions, tabs) {
  const { fys, rows: fr } = fyTable(), f0 = span() === 'all' ? 0 : Math.max(0, fys.length - 5);
  let grp = '';
  main.innerHTML = head(span() === 'all' ? 'The highest loading ever recorded, and the highest in each financial year (April to March)' : 'The highest loading in the last 12 months, and in each of the last five financial years (April to March)', actions) + tabs + srcNote() +
  `<section class="card"><h3>${icon('report')} Maximum loading · ${spanLabel()}<span class="sp"></span>${spanToggle()}</h3><div class="scroll"><table class="tbl mlt"><thead><tr><th class="l">Element</th><th>Amp</th><th>MW</th><th>MVA</th><th>MVAr</th><th>kV</th><th>When</th><th class="l" style="min-width:150px">Loading on rating</th><th>Average MW<small>that month</small></th><th>Load factor</th></tr></thead><tbody>
  ${MAXEL.map(e => { const r = pkS(e.id), p = loadPct(e, r), au = r && auditAvg(e, r.ym), av = au ? au.mw : ok(r?.avg) && r.avg > 0 ? r.avg : null;
    const g = grp !== e.grp ? `<tr class="grp"><td colspan="10">${esc(e.grp)}</td></tr>` : ''; grp = e.grp;
    return g + `<tr class="go" data-el="${e.id}" tabindex="0"><td class="l"><a href="#/maxload/el/${e.id}"><b>${esc(e.name)}</b></a></td><td class="num"><b>${f(r?.A)}</b></td><td class="num">${f(r?.MW)}</td><td class="num">${f(mvaOf(r), 1)}</td><td class="num">${f(r?.MVAr, 1)}</td><td class="num">${f(r?.kV)}</td>
      <td class="num">${atDT(r)}</td>
      <td class="l">${ok(p) ? `<div class="mlbar ${p > 100 ? 'bad' : p > 80 ? 'warn' : ''}"><i style="width:${Math.min(100, p)}%"></i><span class="m80"></span></div><small class="tri">${trio(e, r)}</small>` : '–'}</td>
      <td class="num">${f(av, 1)}${au ? '<small>energy audit</small>' : av ? '<small>register</small>' : ''}</td><td class="num">${av && r?.MW ? f(100 * av / r.MW) + ' %' : '–'}</td></tr>`; }).join('')}
  </tbody></table></div></section>
  <section class="card fycard keep"><h3>${icon('cal')} Financial-year maximum · Amp / MW / % loading <span class="sp"></span><span class="small muted">the highest amps in each year · ${f0 ? 'last five years' : 'every year'}</span></h3><div class="scroll"><table class="tbl mlt fy"><thead><tr><th class="l">Element</th>${fys.slice(f0).map(x => `<th>${x.replace('FY ', 'FY ')}</th>`).join('')}</tr></thead><tbody>
  ${fr.map(({ e, cells }) => `<tr class="go" data-el="${e.id}" tabindex="0"><td class="l"><b>${esc(e.name)}</b></td>${cells.map((r, i) => { if (i < f0) return ''; const prev = cells[i - 1]; const up = r && prev && ok(r.MW) && ok(prev.MW) ? r.MW - prev.MW : null;
      return `<td class="num fyc">${cell2(e, r, ok(up) && Math.round(up) ? ` <span class="${up > 0 ? 'up' : 'dn'}">${up > 0 ? '▲' : '▼'}${f(Math.abs(up))}</span>` : '')}</td>`; }).join('')}</tr>`).join('')}
  </tbody></table></div><p class="small muted" style="margin-top:8px">▲ ▼ change in MW from the year before.</p></section>${allMM()}`;
  $$('tr.go', main).forEach(tr => { const go = () => location.hash = '#/maxload/el/' + tr.dataset.el; tr.onclick = ev => { if (!ev.target.closest('a')) go(); }; tr.onkeydown = ev => { if (ev.key === 'Enter') go(); }; });
}

// the One element tab opens on a chooser: every ICT and line as a tile with its latest maximum and trend
function elStrip(cur) {
  return `<nav class="ml-pick" aria-label="Element">${[...new Set(MAXEL.map(x => x.grp))].map(g => `<div class="ml-pg"><span class="ml-pgh">${esc(g)}</span>${MAXEL.filter(x => x.grp === g).map(x => `<a href="#/maxload/el/${x.id}"${x.id === cur ? ' aria-current="page"' : ''}>${esc(x.short)}</a>`).join('')}</div>`).join('')}</nav>`;
}
function pickView(main, ym, head, actions, tabs) {
  const tile = x => { const rows = rowsOf(x.id), last = rows.at(-1), p = last ? loadPct(x, last) : null;
    return `<a class="card ml-tile" href="#/maxload/el/${x.id}"><span class="ml-tn">${esc(x.name)}</span><span class="ml-tv"><b class="num ${bandC(p)}-t">${f(p, 0)}</b><small> % · ${last ? ymL(last.ym) : 'none'}</small></span>
      <span class="small muted">${last ? `${f(last.A)} A · ${f(last.MW)} MW` : 'nothing recorded'}</span>${spark(rows.slice(-18).map(r => loadPct(x, r)), { h: 34 })}</a>`; };
  main.innerHTML = head('Choose an ICT or a line to see its loading trend', actions) + tabs + srcNote() +
    [...new Set(MAXEL.map(x => x.grp))].map(g => `<section class="ml-sec"><h3>${esc(g)}</h3><div class="ml-tiles">${MAXEL.filter(x => x.grp === g).map(tile).join('')}</div></section>`).join('');
}
function elView(main, e, head, actions, tabs) {
  const rows = rowsOf(e.id), R = rating(e), all = peak(rows), last = rows.at(-1);
  const fys = [...new Set(rows.map(r => fyOf(r.ym)))].sort(), fyNow = fys.at(-1), fyPk = peak(rows.filter(r => fyOf(r.ym) === fyNow));
  const labels = rows.map(r => ymL(r.ym)), au = rows.map(r => auditAvg(e, r.ym)?.mw ?? (ok(r.avg) && r.avg > 0 ? r.avg : null));
  main.innerHTML = head(`${esc(e.name)} · rising trend of loading`, `${actions}`) + tabs + srcNote() + dueNote() + elStrip(e.id) +
  (!rows.length ? '<section class="card empty">Nothing recorded for this element yet.</section>' :
  `<div class="grid g4 ml-k">
    <div class="card kpi"><div class="lab">All-time maximum</div><div class="val tri-v">${trioH(e, all)}</div><div class="foot">${atDT(all)}</div></div>
    <div class="card kpi"><div class="lab">${esc(fyNow)} maximum</div><div class="val tri-v">${trioH(e, fyPk)}</div><div class="foot">${atDT(fyPk)}</div></div>
    <div class="card kpi"><div class="lab">Latest · ${ymL(last.ym)}</div><div class="val tri-v">${trioH(e, last)}</div><div class="foot">on ${R.v} ${R.u}${last.date ? ' · ' + fmtDate(last.date) : ''}</div></div>
    <div class="card kpi"><div class="lab">Load factor · ${ymL(last.ym)}</div><div class="val">${au.at(-1) && last.MW ? f(100 * au.at(-1) / last.MW) : '–'}<small> %</small></div><div class="foot">average ${f(au.at(-1), 1)} MW from the energy audit</div></div>
  </div>
  <section class="card"><h3>${icon('report')} Maximum ${e.kind === 'ict' ? 'MVA' : 'MW'} and the average load, month by month</h3><div id="mlc1"></div><p class="small muted">The gap between the lines is the headroom the element needs for its peak. Average from the energy audit where the month has readings, otherwise from the register.</p></section>
  <div class="grid g2"><section class="card"><h3>${icon('gauge')} Amps against the rating</h3><div id="mlc2"></div></section><section class="card"><h3>${icon('bolt')} MW and MVAr at the maximum</h3><div id="mlc3"></div></section></div>
  ${e.twin ? `<section class="card"><h3>${icon('users')} ${esc(e.name)} and its twin ${esc(EL[e.twin].name)} · maximum MW</h3><div id="mlc4"></div></section>` : ''}
  ${elMM(e)}
  <details class="card ml-mbm"><summary><h3>${icon('cal')} Month by month<span class="sp"></span><span class="small muted">${rows.length} months · newest first · tap to open</span></h3></summary><div class="scroll"><table class="tbl mlt"><thead><tr><th class="l">Month</th><th>Amp</th><th>MW</th><th>MVA</th><th>MVAr</th><th>kV</th><th>Date and time</th><th>% loading</th><th class="c-avg">Average MW</th><th>Load factor</th><th class="l">Checks</th></tr></thead><tbody>
  ${[...rows].reverse().map(r => { const a = auditAvg(e, r.ym), av = a ? a.mw : ok(r.avg) && r.avg > 0 ? r.avg : null, cs = checks(e, r, r.ym), p = loadPct(e, r);
    return `<tr${r === all ? ' class="pk"' : ''}><td class="l"><b>${ymLong(r.ym)}</b>${r === all ? ' <span class="status good">all-time max</span>' : ''}</td><td class="num"><b>${f(r.A)}</b></td><td class="num">${f(r.MW)}</td><td class="num">${f(mvaOf(r), 1)}</td><td class="num">${f(r.MVAr, 1)}</td><td class="num">${f(r.kV)}</td><td class="num">${atDT(r, false)}</td>
      <td class="num ${p > 100 ? 'bad-t' : p > 80 ? 'warn-t' : ''}">${f(p)} %</td><td class="num c-avg">${f(av, 1)}${a ? '' : av ? '<small>register</small>' : ''}</td><td class="num">${av && r.MW ? f(100 * av / r.MW) + ' %' : '–'}</td>
      <td class="l small">${cs.map(c => `<div class="mlck ${c.lv}">${esc(c.t)}</div>`).join('') || '<span class="muted">–</span>'}</td></tr>`; }).join('')}
  </tbody></table></div></details>`);
  if (!rows.length) return;
  const capMW = e.kind === 'ict' ? R.v : SQ3 * e.kv * R.v / 1000 * pfOf(e.id);
  chart($('#mlc1'), { labels, h: 280, unit: e.kind === 'ict' ? 'MVA' : 'MW', fmt: v => v.toFixed(0), ref: [{ v: capMW * 0.8, label: `80 % of rating (${capMW.toFixed(0)} ${e.kind === 'ict' ? 'MVA' : 'MW'})` }],
    series: [{ name: e.kind === 'ict' ? 'Maximum MVA' : 'Maximum MW', values: rows.map(r => e.kind === 'ict' ? mvaOf(r) : r.MW), color: 'var(--a1)', type: 'area', role: 'max', fmt: v => v.toFixed(1) },
      ...(rows.some(hasMin) ? [{ name: 'Minimum MW', values: rows.map(r => ok(r.mnMW) ? r.mnMW : null), color: 'var(--a4)', type: 'line', role: 'max', labels: false, fmt: v => v.toFixed(1) + ' MW' }] : []),
      { name: 'Average MW (energy audit)', values: au, color: 'var(--amber)', type: 'line', role: 'avg', fmt: v => v.toFixed(1) + ' MW' }] });
  chart($('#mlc2'), { labels, h: 230, unit: 'A', fmt: v => v.toFixed(0), ref: e.kind === 'ict' ? [] : [{ v: R.v, label: `rating ${R.v} A` }, { v: R.v * 0.8, label: '80 %' }],
    series: [{ name: 'Amp', values: rows.map(r => r.A), color: 'var(--a2)', type: 'bar', fmt: v => v.toFixed(0) + ' A' }] });
  chart($('#mlc3'), { labels, h: 230, unit: 'MW', fmt: v => v.toFixed(0),
    series: [{ name: 'MW', values: rows.map(r => r.MW), color: 'var(--a1)', type: 'line', fmt: v => v.toFixed(0) + ' MW' }, { name: 'MVAr', values: rows.map(r => r.MVAr), color: 'var(--a4)', type: 'line', fmt: v => v.toFixed(1) + ' MVAr' }] });
  if (e.twin) { const tw = rowsOf(e.twin), byYm = Object.fromEntries(tw.map(r => [r.ym, r]));
    chart($('#mlc4'), { labels, h: 230, unit: 'MW', fmt: v => v.toFixed(0), series: [{ name: e.name, values: rows.map(r => r.MW), color: 'var(--a1)', type: 'line', fmt: v => v.toFixed(0) + ' MW' }, { name: EL[e.twin].name, values: rows.map(r => byYm[r.ym]?.MW ?? null), color: 'var(--a3)', type: 'line', fmt: v => v.toFixed(0) + ' MW' }] }); }
}

// ---------- monthly entry ----------
function entryModal(ym0) {
  const now = new Date(), def = ym0 || ended()[0] || `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  modal(`<h3>${icon('edit')} Enter maximum and minimum loading</h3>
    <form id="mlf" class="mlform"><label class="f">Month<input type="month" name="ym" value="${def}" required></label>
    <details class="xsec" id="mprBox" style="margin:10px 0"><summary><h3>Paste from the MPR</h3></summary><p class="small muted">In the MPR's sheet “Monthly Max-Min” select the rows from the bay names to the CT ratio, copy, and paste here. The form below is filled; nothing is saved until you press Save month.</p>
      <label class="f">Copied rows<textarea id="mprT" rows="4" spellcheck="false"></textarea></label><div class="row" style="margin-top:8px"><button type="button" class="btn" id="mprGo">Fill the form</button></div><p id="mprS" role="status"></p></details>
    <p class="small muted">For each element, the highest amps in the month with the MW, MVAr and voltage at that moment. MVA, % loading and the checks update as you type.</p>
    <div class="scroll"><table class="tbl mlin"><thead><tr><th class="l">Element</th><th>Amp</th><th>MW</th><th>MVAr</th><th>kV</th><th>Date</th><th>Time</th><th>MVA · %</th></tr></thead><tbody>
    ${MAXEL.map(e => `<tr data-el="${e.id}"><td class="l"><b>${esc(e.name)}</b></td>${['A', 'MW', 'MVAr', 'kV'].map(k => `<td><input name="${e.id}.${k}" inputmode="decimal" class="num" aria-label="${esc(e.name)} ${k}"></td>`).join('')}
      <td><input type="date" name="${e.id}.date" aria-label="${esc(e.name)} date"></td><td><input type="time" name="${e.id}.time" step="3600" aria-label="${esc(e.name)} time"></td><td class="num small calc">–</td></tr>
      <tr class="ck" data-ck="${e.id}"><td colspan="8"></td></tr>`).join('')}
    </tbody></table></div>
    <h3 style="margin-top:18px">Minimum load, highest MVAr and CT ratio</h3>
    <p class="small muted">The lowest load of the month with its values at that moment, and the highest MVAr recorded at any time in the month. Saved with the maximum above; leave empty what you do not have.</p>
    <div class="scroll"><table class="tbl mlin"><thead><tr><th class="l">Element</th>${MIN_FIELDS.map(F => `<th>${F.h}</th>`).join('')}</tr></thead><tbody>
    ${MAXEL.map(e => `<tr data-mm="${e.id}"><td class="l"><b>${esc(e.name)}</b></td>${MIN_FIELDS.map(F => `<td><input ${F.t === 'date' ? 'type="date"' : F.t === 'time' ? 'type="time"' : F.t ? 'placeholder="0/1"' : 'inputmode="decimal" class="num"'} name="${e.id}.${F.k}" aria-label="${esc(e.name)} ${F.h}"></td>`).join('')}</tr>
      <tr class="ck" data-ckm="${e.id}" hidden><td colspan="${MIN_FIELDS.length + 1}"></td></tr>`).join('')}
    </tbody></table></div>
    <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px"><button type="button" class="btn" data-close>Cancel</button><button class="btn pri" id="mlsave">${icon('check')} Save month</button></div></form>`, (card, close) => {
    const form = $('#mlf', card);
    const fill = () => { const ym = form.ym.value; MAXEL.forEach(e => { const r0 = rowAt(e.id, ym), r = r0 && !r0.der ? r0 : {}; for (const k of ['A', 'MW', 'MVAr', 'kV', 'date', 'time']) form[`${e.id}.${k}`].value = r[k] ?? ''; for (const F of MIN_FIELDS) form[`${e.id}.${F.k}`].value = r[F.k] || r[F.k] === 0 ? r[F.k] : F.k === 'ct' ? lastCT(S.maxload, e.id, ym) : ''; }); MAXEL.forEach(e => live(e.id)); };
    const read = id => { const g = k => form[`${id}.${k}`].value.trim(); return { el: id, ym: form.ym.value, A: num(g('A')), MW: num(g('MW')), MVAr: num(g('MVAr')), kV: num(g('kV')), date: g('date'), time: g('time'), ...Object.fromEntries(MIN_FIELDS.map(F => [F.k, F.t ? g(F.k) : num(g(F.k))])) }; };
    const live = id => { const r = read(id), e = EL[id], tr = $(`tr[data-el="${id}"] .calc`, card), ck = $(`tr[data-ck="${id}"] td`, card);
      tr.textContent = ok(r.MW) ? `${f(mvaOf(r), 1)} · ${f(loadPct(e, r))} %` : '–';
      const cs = ok(r.MW) || ok(r.A) ? checks(e, r, r.ym).filter(c => c.lv !== 'info') : [], top_ = cs.filter(c => !c.min), low = cs.filter(c => c.min), cm = $(`tr[data-ckm="${id}"] td`, card);
      cm.innerHTML = low.map(c => `<div class="mlck ${c.lv}">${esc(c.t)}</div>`).join(''); cm.parentElement.hidden = !low.length; ck.innerHTML = top_.map(c => `<div class="mlck ${c.lv}">${esc(c.t)}</div>`).join(''); ck.parentElement.hidden = !top_.length; };
    form.ym.onchange = fill; form.oninput = ev => { const n = ev.target.name || ''; if (n.includes('.')) live(n.split('.')[0]); };
    fill();
    $('#mprGo', card).onclick = () => { const m = readMpr($('#mprT', card).value, MAXEL), say = $('#mprS', card); if (!m.rows.length) { say.textContent = 'No row of the Max-Min sheet was found in this text. Copy the rows with the bay names and all columns.'; return; }
      if (m.ym && m.ym !== form.ym.value) { form.ym.value = m.ym; fill(); } let over = 0;
      for (const { el, ...v } of m.rows) { for (const [k, x] of Object.entries(v)) { const i = form[`${el}.${k}`]; if (k !== 'ct' && i.value && i.value !== String(x)) over++; i.value = x; } live(el); }
      const miss = MAXEL.filter(e => !m.rows.some(r => r.el === e.id)).map(e => e.short); say.textContent = `${m.rows.length} bay${m.rows.length > 1 ? 's' : ''} filled for ${ymLong(form.ym.value)}.${over ? ` ${over} values differ from what was there before.` : ''}${m.left.length ? ` Not known here: ${m.left.join(', ')}.` : ''}${miss.length ? ` Not in the text: ${miss.join(', ')}.` : ''} Look through them, then press Save month.`; };
    form.onsubmit = async ev => { ev.preventDefault(); const all = MAXEL.map(e => read(e.id)), items = all.filter(r => ok(r.A) || ok(r.MW)), lone = all.find(r => hasMin(r) && !items.includes(r));
      if (lone) return toast(`${EL[lone.el].short}: enter the maximum too, the minimum is kept with it.`, 'warn', 5000);
      if (!items.length) return toast('Enter at least one element.', 'warn');
      const b = $('#mlsave', card); b.disabled = true;
      try { const j = await api.run('saveMaxLoad', { items }); if (!j.ok) throw new Error(j.error); toast(`Saved ${items.length} element${items.length > 1 ? 's' : ''} for ${ymLong(form.ym.value)}.`, 'good'); close(); const to = '#/maxload/' + form.ym.value; await reload(); if (location.hash === to) route(); else location.hash = to; }
      catch (err) { toast(err.message, 'bad', 6000); b.disabled = false; } };
  });
}
function wire(main) {
  const fg = $('#mxForget', main); if (fg) fg.onclick = async () => { if (!confirm('Remove the imported register from this browser? The Demo goes back to its made-up register.')) return; localStorage.removeItem('kea.demoMax'); sessionStorage.removeItem('kea.demoDb'); location.reload(); };
  const en = $('#mlEnter', main); if (en) en.onclick = () => entryModal(location.hash.match(/maxload\/(\d{4}-\d{2})/)?.[1]);
  const im = $('#mlImp', main), fi = $('#mlFile', main);
  if (im) { im.onclick = () => fi.click(); fi.onchange = async () => {
    const file = fi.files[0]; fi.value = ''; if (!file) return;
    let res; try { res = await readWorkbook(file); } catch (err) { return toast('Could not read the workbook: ' + err.message, 'bad', 6000); }
    if (!res.rows.length) return toast('No element tabs with a "MAX LOADING DETAILS" table were found in this file.', 'bad', 6000);
    const ms = [...new Set(res.rows.map(r => r.ym))].sort();
    modal(`<h3>${icon('down')} Import the maximum-loading workbook</h3><p>${res.rows.length} monthly rows for ${res.found.length} of ${MAXEL.length} elements, ${ymLong(ms[0])} to ${ymLong(ms.at(-1))}.</p>
      <div class="scroll"><table class="tbl"><thead><tr><th class="l">Element</th><th class="l">Tab in the file</th><th>Months</th></tr></thead><tbody>${MAXEL.map(e => { const x = res.found.find(y => y.e === e); return `<tr><td class="l">${esc(e.name)}</td><td class="l">${x ? esc(x.sheet) : '<span class="status warn">not found</span>'}</td><td class="num">${x ? x.n : 0}</td></tr>`; }).join('')}</tbody></table></div>
      <p class="small muted">This replaces the register in the portal with the file. The All-time and FY tabs of the workbook are worked out again from these months, so they are not imported.</p>
      <div class="row" style="justify-content:flex-end;gap:8px"><button class="btn" data-close>Cancel</button><button class="btn pri" id="mlgo">${icon('check')} Replace and import</button></div>`, (card, close) => {
      $('#mlgo', card).onclick = async () => { const b = $('#mlgo', card); b.disabled = true; b.textContent = 'Importing…';
        try { const j = await api.run('saveMaxLoad', { items: res.rows, replace: true }); if (!j.ok) throw new Error(j.error); toast(`Imported ${res.rows.length} rows.`, 'good'); close(); await reload(); location.hash = '#/maxload/' + ms.at(-1); }
        catch (err) { toast(err.message, 'bad', 6000); b.disabled = false; b.textContent = 'Replace and import'; } };
    });
  }; }
}

// ---------- the report: PDF (A4) and Excel, in the improved MSETCL format ----------
function lineChart({ labels, series, w = 718, h = 220, unit = 'MW', refs = [] }) {
  const V = lv(); series = series.filter(se => !se.role || V[se.role]);
  const L = 46, R = 14, T = 26, B = 26, iw = w - L - R, ih = h - T - B, n = labels.length;
  const all = series.flatMap(s => s.v).concat(refs.map(r => r.v)).filter(ok), A = nice(Math.min(0, ...all), Math.max(1, ...all), 5);
  const xw = iw / Math.max(1, n), X = i => L + i * xw + xw / 2, y = v => T + ih * (1 - pct(v, A.lo, A.hi));
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" class="g">`;
  A.t.forEach(t => { s += `<line x1="${L}" x2="${L + iw}" y1="${y(t)}" y2="${y(t)}" stroke="${C.grid}"/>` + tx(L - 6, y(t) + 4, t.toFixed(0), 'text-anchor="end" class="tk"'); });
  s += tx(L - 6, 12, unit, 'text-anchor="end" class="ax"');
  refs.forEach(r => { s += `<line x1="${L}" x2="${L + iw}" y1="${y(r.v)}" y2="${y(r.v)}" stroke="${r.c || C.bad}" stroke-dasharray="5 4"/>` + tx(L + iw - 4, y(r.v) - 4, r.label, `text-anchor="end" class="rf" style="fill:${r.c || C.bad}"`); });
  series.forEach(se => {
    if (se.bar) { se.v.forEach((v, i) => { if (ok(v)) s += `<rect x="${(L + i * xw + xw * 0.18).toFixed(1)}" y="${y(v).toFixed(1)}" width="${(xw * 0.64).toFixed(1)}" height="${(y(Math.max(0, A.lo)) - y(v)).toFixed(1)}" rx="1.5" fill="${se.c}" opacity=".85"/>`; }); return; }
    s += curveSeries(se.v, { X, Y: y, base: y(Math.max(0, A.lo)), color: se.c, area: !!se.fill, dash: se.dash ? '5 3' : '' });
  });
  s += pointLabels(series.filter(se => !se.bar).map(se => ({ vals: se.v, Y: y, name: se.name, fmt: v => v.toFixed(0), color: series.length > 1 ? se.c : C.ink })), n, X, xw, T, T + ih);
  const ev = Math.max(1, Math.ceil(n / 14));
  labels.forEach((l, i) => { if (i % ev === 0 && (i === n - 1 || n - 1 - i >= ev * 0.7) || i === n - 1 && (n - 1) % ev >= ev * 0.7) s += tx(X(i), h - 8, l, 'text-anchor="middle" class="tk"'); });
  return `<div class="dlg">${series.map(se => `<span><i style="background:${se.c}"></i>${esc(se.name)}</span>`).join('')}</div>` + s + `<line x1="${L}" x2="${L + iw}" y1="${y(Math.max(0, A.lo))}" y2="${y(Math.max(0, A.lo))}" stroke="${C.mute}"/></svg>`;
}
const ML_CSS = `.dd .mlb{display:flex;align-items:center;gap:6px}.dd .mlb i{display:block;height:9px;border-radius:5px;background:${C.blue}}.dd .mlb.w i{background:${C.amb}}.dd .mlb.r i{background:${C.bad}}.dd .mlb span{font-weight:700}
.dd .mlb .tr{flex:1;height:9px;border-radius:5px;background:#EEF2F7;position:relative;overflow:hidden}.dd .mlb .tr::after{content:"";position:absolute;left:80%;top:0;bottom:0;width:1.5px;background:${C.ink2}}
.dd tr.grp td{background:#F1F5F9!important;font-weight:700;text-align:left;color:${C.ink};font-size:10.5px;letter-spacing:.05em;text-transform:uppercase}
.dd .mck{margin:0;padding-left:16px;font-size:11px;color:${C.ink2};display:grid;gap:3px}.dd .mck li.bad{color:${C.bad}}
.dd .mlp td{white-space:nowrap}.dd .mlp td small{display:inline;white-space:nowrap}.dd .mlp td.l{white-space:normal;min-width:160px}.dd .mlp th,.dd .mlp td{padding-left:5px;padding-right:5px}.dd .fyc .c2w{white-space:nowrap}.dd .mlp td.fyc{white-space:nowrap}
.dd .fy5{table-layout:fixed}.dd .fy5 th.l{width:92px}.dd .fy5 td{font-size:12px;line-height:1.2;padding:4px 3px}.dd .fy5 tr.grp td{padding:3px 6px}.dd .mlp.fy5 td.l{min-width:0;padding-left:7px}.dd td.pk{background:${C.goodL}!important;font-weight:700}.dd i.at{font-style:italic;font-weight:400;color:#475569;white-space:nowrap}.dd td.wn{white-space:nowrap;line-height:1.25;font-size:.95em}.dd .fyc{text-align:left;white-space:nowrap;line-height:1.35;font-size:.95em}.dd .mlp:has(.fyc) td.l{min-width:96px}.dd .fyc .c2{gap:6px}.dd .fyc .c2{display:flex;gap:8px;justify-content:space-between}.dd .fyc .c2p{font-weight:700}.dd .fyc .c2w{display:block;font-size:.92em}.dd .up{color:${C.bad};font-weight:700}.dd .dn{color:${C.good};font-weight:700}`;
const sd = d => fmtDate(d).replace(/-20(\d\d)$/, '-$1');
export function reportPages(ym) {
  const pages = [], s0 = set();
  const bar = p => ok(p) ? `<div class="mlb ${p > 100 ? 'r' : p > 80 ? 'w' : ''}"><div class="tr"><i style="width:${Math.min(100, p)}%"></i></div><span>${f(p)}%</span></div>` : '–';
  // page 1: the maximum over the chosen span
  let grp = '';
  const { fys, rows: fr } = fyTable(), fyShow = fys.slice(-5), sp12 = span() !== 'all';
  pages.push(`${header('Annexure A · maximum loading', sp12 ? 'Maximum loading · last 12 months' : 'All-time maximum loading', 'ICTs and lines', sp12 ? `${ymLong(ymAdd(ym, -11))} to ${ymLong(ym)}` : 'as recorded to ' + ymLong(months()[0]))}
    <table class="mlp"><thead><tr><th class="l">Line / ICT</th><th>Amp</th><th>MW</th><th>MVAr</th><th>kV</th><th>MVA</th><th>When</th><th style="width:92px">% loading</th><th>Avg MW</th><th>Load factor</th></tr></thead><tbody>
    ${MAXEL.map(e => { const r = pkS(e.id, sp12 ? ym : undefined), au = r && auditAvg(e, r.ym), av = au ? au.mw : ok(r?.avg) && r.avg > 0 ? r.avg : null; const g = grp !== e.grp ? `<tr class="grp"><td colspan="11">${esc(e.grp)}</td></tr>` : ''; grp = e.grp;
      return g + `<tr><td class="l"><b>${esc(e.name)}</b></td><td><b>${f(r?.A)}</b></td><td>${f(r?.MW)}</td><td>${f(r?.MVAr, 1)}</td><td>${f(r?.kV)}</td><td>${f(mvaOf(r), 1)}</td><td class="wn">${atDT2(r)}</td><td>${bar(loadPct(e, r))}</td><td>${f(av, 1)}</td><td>${av && r?.MW ? f(100 * av / r.MW) + '%' : '–'}</td></tr>`; }).join('')}
    </tbody></table>
    <h2>Loading on rating at these maxima</h2><div class="box">${pairBars(MAXEL.map(e => ({ e, rp: loadPct(e, pkS(e.id, sp12 ? ym : undefined)), mp: null })), { avg: false, max: true })}</div>
    <p class="cap" style="margin-top:8px">% loading: ICTs on MVA against ${s0.ict} MVA; 400 kV lines on amps against ${s0.a400} A; 220 kV lines against ${s0.a220} A. The bar's tick marks 80 %. Average MW is that month's energy-audit average (both directions ÷ hours). Load factor = average ÷ maximum.</p>`);
  // page 2: the last five financial years on one page
  grp = '';
  pages.push(`${header('Annexure A · maximum loading', 'Financial-year maximum', `${fyShow[0] || ''} to ${(fyShow.at(-1) || '').replace('FY ', '')}`, 'April to March, highest of each year')}
    <table class="mlp fy5"><thead><tr><th class="l">Line / ICT</th>${fyShow.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>
    ${fr.map(({ e, cells }) => { const g = grp !== e.grp ? `<tr class="grp"><td colspan="${fyShow.length + 1}">${esc(e.grp)}</td></tr>` : ''; grp = e.grp;
      return g + `<tr><td class="l"><b>${esc(e.short)}</b></td>${fyShow.map(fy => { const i = fys.indexOf(fy), r = cells[i], pv = cells[i - 1], up = r && pv && ok(r.MW) && ok(pv.MW) ? r.MW - pv.MW : null, p = loadPct(e, r);
        return `<td>${r && ok(r.A ?? r.MW) ? `<b>${f(r.A)} A / ${f(r.MW)} MW</b><br><b class="${pcls(p)}">${f(p)} %</b>${ok(up) && Math.round(up) ? ` <span style="font-weight:700;color:${up > 0 ? C.bad : C.good}">${up > 0 ? '▲' : '▼'}${f(Math.abs(up))}</span>` : ''}<br>${atDT2(r)}` : '–'}</td>`; }).join('')}</tr>`; }).join('')}
    </tbody></table>
    <p class="cap" style="margin-top:6px">▲ ▼ change in MW from the year before.</p>`);
  // page 3: the month, with the checks
  grp = '';
  const mr = MAXEL.map(e => { const r = rowAt(e.id, ym); return { e, r, au: auditAvg(e, ym), cs: checks(e, r, ym) }; });
  pages.push(`${header('Maximum loading · month', ymLong(ym), 'Checked against', 'the energy audit')}
    <table class="mlp"><thead><tr><th class="l">Line / ICT</th><th>Amp</th><th>MW</th><th>MVAr</th><th>kV</th><th>MVA</th><th>When</th><th style="width:92px">% loading</th><th>Avg MW</th><th>Load factor</th></tr></thead><tbody>
    ${mr.map(({ e, r, au }) => { const g = grp !== e.grp ? `<tr class="grp"><td colspan="11">${esc(e.grp)}</td></tr>` : ''; grp = e.grp;
      return g + `<tr><td class="l"><b>${esc(e.name)}</b></td><td><b>${f(r?.A)}</b></td><td>${f(r?.MW)}</td><td>${f(r?.MVAr, 1)}</td><td>${f(r?.kV)}</td><td>${f(mvaOf(r), 1)}</td><td class="wn">${atDT2(r)}</td><td>${bar(loadPct(e, r))}</td><td>${au ? f(au.mw, 1) : '–'}</td><td>${au && r?.MW ? f(100 * au.mw / r.MW) + '%' : '–'}</td></tr>`; }).join('')}
    </tbody></table>
    <h2>Checks</h2>${mr.some(x => x.cs.length) ? `<ul class="mck">${mr.flatMap(x => x.cs.map(c => `<li class="${c.lv}"><b>${esc(x.e.name)}:</b> ${esc(c.t)}</li>`)).join('')}</ul>` : '<p class="say">Every entry agrees with its rating, its voltage and current, and the energy audit.</p>'}
    <h2>Loading on rating · ${ymLong(ym)}</h2><div class="box">${pairBars(mr.map(x => { const R = rating(x.e), capMW = (x.e.kind === 'ict' ? R.v : SQ3 * x.e.kv * R.v / 1000) * pfOf(x.e.id); return { e: x.e, rp: loadPct(x.e, x.r), mp: x.au ? 100 * x.au.mw / capMW : null }; }))}<div class="dlg">${lv().max ? `<span><i style="background:${C.blue}"></i>% of rating at the maximum</span>` : ''}${lv().avg ? `<span><i style="background:${C.teal}"></i>average as % of rating (energy audit)</span>` : ''}<span><i style="background:${C.amb}"></i>above 80 %</span></div></div>`);
  if (anyMin(ym)) pages.push(pageMM(ym));
  // one page per element: the rising trend
  for (const e of MAXEL) {
    const rows = rowsOf(e.id); if (!rows.length) continue;
    const R = rating(e), capMW = e.kind === 'ict' ? R.v : SQ3 * e.kv * R.v / 1000 * pfOf(e.id), labels = rows.map(r => ymL(r.ym).replace(/ 20(\d\d)$/, " '$1")), all = peak(rows);
    const avg = rows.map(r => auditAvg(e, r.ym)?.mw ?? (ok(r.avg) && r.avg > 0 ? r.avg : null)), recent = [...rows].reverse().slice(0, 14);
    pages.push(`${header('Annexure B · rising trend of loading', e.name, trio(e, all), `all-time max ${atTxt(all)}`)}
      <h2>Maximum ${e.kind === 'ict' ? 'MVA' : 'MW'} and average load</h2><div class="box">${lineChart({ labels, series: [{ name: e.kind === 'ict' ? 'Maximum MVA' : 'Maximum MW', v: rows.map(r => e.kind === 'ict' ? mvaOf(r) : r.MW), c: C.blue, fill: true, role: 'max' }, { name: 'Average MW (energy audit)', v: avg, c: C.amb, role: 'avg' }], unit: e.kind === 'ict' ? 'MVA' : 'MW', refs: [{ v: capMW * 0.8, label: `80 % of rating`, c: C.amb }], h: 210 })}</div>
      <h2>Amp, MW and MVAr at the maximum</h2><div class="box">${lineChart({ labels, series: [{ name: 'Amp', v: rows.map(r => r.A), c: C.vio }, { name: 'MW', v: rows.map(r => r.MW), c: C.teal }, { name: 'MVAr', v: rows.map(r => r.MVAr), c: C.amb, dash: true }], unit: 'A · MW', refs: e.kind === 'ict' ? [] : [{ v: R.v * 0.8, label: `80 % of ${R.v} A`, c: C.amb }], h: 190 })}</div>
      <h2>Last ${recent.length} months</h2>
      <table class="mlp"><thead><tr><th class="l">Month</th><th>Amp</th><th>MW</th><th>MVAr</th><th>kV</th><th>MVA</th><th>When</th><th>% load</th><th>Avg MW</th><th>LF</th></tr></thead><tbody>
      ${recent.map(r => { const a = auditAvg(e, r.ym)?.mw ?? (ok(r.avg) && r.avg > 0 ? r.avg : null); return `<tr${r === all ? ' class="pk"' : ''}><td class="l"><b>${ymLong(r.ym)}</b></td><td class="${r === all ? 'pk' : ''}"><b>${f(r.A)}</b></td><td>${f(r.MW)}</td><td>${f(r.MVAr, 1)}</td><td>${f(r.kV)}</td><td>${f(mvaOf(r), 1)}</td><td class="wn">${atDT2(r)}</td><td>${f(loadPct(e, r))}%</td><td>${f(a, 1)}</td><td>${a && r.MW ? f(100 * a / r.MW) + '%' : '–'}</td></tr>`; }).join('')}
      </tbody></table>`);
  }
  return pages.map((p, i) => `<div class="pg">${p}${foot('Maximum loading · 400 kV Karjat', i + 1, pages.length)}</div>`).join('');
}
function reportXLSX(ym) {
  const H = t => ({ v: t, s: 2 });
  const head = [H('Name of line / ICT'), H('Month'), H('Amp'), H('MW'), H('MVAr'), H('kV'), H('MVA'), H('Date'), H('Time'), H('% loading'), H('Average MW (energy audit)'), H('Load factor %')];
  const line = (e, r, name = e.name) => { const a = r && auditAvg(e, r.ym)?.mw; return [name, r ? ymLong(r.ym) : '', { v: r?.A, s: 5 }, { v: r?.MW, s: 5 }, { v: r?.MVAr, s: 4 }, { v: r?.kV, s: 5 }, { v: mvaOf(r), s: 4 }, r?.date ? sdt(r.date) : '', r?.time ? hrs(r.time) : '', { v: loadPct(e, r), s: 4 }, { v: a ?? null, s: 4 }, { v: a && r?.MW ? 100 * a / r.MW : null, s: 4 }]; };
  const W = [36, 14, 9, 9, 9, 8, 10, 12, 8, 11, 14, 12];
  const { fys, rows: fr } = fyTable();
  const sheets = [
    { name: span() === 'all' ? 'All-Time Max' : '12-Month Max', widths: W, rows: [[{ v: `400 kV Karjat substation — maximum loading, ${span() === 'all' ? 'all time' : `${ymLong(ymAdd(ym, -11))} to ${ymLong(ym)}`}`, s: 1 }], [], head, ...MAXEL.map(e => line(e, pkS(e.id, span() === 'all' ? undefined : ym)))] },
    { name: 'FY Max', widths: [36, ...fys.map(() => 26)], rows: [[{ v: 'Financial-year maximum (April–March) · A / MW · % loading, and when', s: 1 }], [], [H('Element'), ...fys.map(H)], ...fr.map(({ e, cells }) => [e.name, ...cells.map(r => r ? `${f(r.A)} A / ${f(r.MW)} MW · ${f(loadPct(e, r))} %\n${atTxt(r)}` : '')])] },
    { name: ymL(ym), widths: W, rows: [[{ v: `Maximum loading · ${ymLong(ym)}`, s: 1 }], [], head, ...MAXEL.map(e => line(e, rowAt(e.id, ym))), [], [{ v: 'Checks', s: 6 }], ...MAXEL.flatMap(e => checks(e, rowAt(e.id, ym), ym).map(c => [e.name, c.t]))] },
    ...MAXEL.filter(e => rowsOf(e.id).length).map(e => ({ name: e.name, widths: W, rows: [[{ v: `Rising trend of ${e.name} loading`, s: 1 }], [], head, ...[...rowsOf(e.id)].reverse().map(r => line(e, r, ymLong(r.ym)))] })),
  ];
  return xlsx(sheets);
}
export function mlStyle() { docStyle(); if (!document.getElementById('mlcss')) { const st = document.createElement('style'); st.id = 'mlcss'; st.textContent = ML_CSS; document.head.append(st); } }
function reportView(main, ym, ms, head, actions, tabs) {
  mlStyle();
  main.innerHTML = head('The register as a report: all-time and yearly maximum, the month with its checks, and each element\'s trend', actions) + tabs +
  `<section class="card dlbar"><label class="f">Month<select id="mlrm">${ms.map(m => `<option value="${m}" ${m === ym ? 'selected' : ''}>${ymLong(m)}</option>`).join('')}</select></label><div class="f lvf"><span>Loading shown</span>${lvToggle('Loading shown in the report')}</div><div class="f lvf"><span>Highest over</span>${spanToggle()}</div><span class="sp"></span>
    <button class="btn pri" id="mlpdf">${icon('print')}<span>PDF</span></button><button class="btn" id="mlx">${icon('report')}<span>Excel</span></button></section>
   <div class="dlprev"><div class="dd" id="dlpaper">${reportPages(ym)}</div></div>`;
  const name = `Maximum-loading-${ym}`;
  $('#mlrm').onchange = ev => location.hash = '#/maxload/report/' + ev.target.value;
  $('#mlpdf').onclick = async () => { const b = $('#mlpdf'), lab = b.innerHTML; b.disabled = true; b.innerHTML = '<span>Making PDF…</span>';
    try { saveFile(await pdfOf(name), name + '.pdf'); toast('PDF saved.', 'good'); } catch (err) { toast('Could not make the PDF: ' + err.message, 'bad', 6000); } finally { b.disabled = false; b.innerHTML = lab; } };
  $('#mlx').onclick = async () => { const b = $('#mlx'), lab = b.innerHTML; b.disabled = true; b.innerHTML = '<span>Making Excel…</span>';
    try { saveFile(await xlOf(), name + '.xlsx'); toast('Excel file saved: one sheet for each page, as shown.', 'good'); } catch (err) { toast('Could not make the Excel file: ' + err.message, 'bad', 6000); } finally { b.disabled = false; b.innerHTML = lab; } };
  bindLv(main);
  fitPaper();
}
document.addEventListener('kea:lv', () => { const p = document.getElementById('dlpaper'), m = document.getElementById('mlrm'); if (p && m && location.hash.startsWith('#/maxload/report')) { p.innerHTML = reportPages(m.value); fitPaper(); } });
addEventListener('resize', () => { if (location.hash.startsWith('#/maxload/report')) fitPaper(); });

/** Read the maximum-loading workbook from Drive through the data service (only when it changed) and merge it. */
export async function syncMaxFile() {
  if (S.maxSrc === 'demo' || S.maxSrc === 'imported' || S.maxFile?.master) return false;   // master: the rows came with the data
  let j; try { j = await api.run('maxfile', { since: S.maxFile?.modified || '' }); } catch { return false; }
  if (!j || !j.ok || j.none) { S.maxFile = j && j.none ? { none: true } : S.maxFile; return false; }
  if (j.same) { if (S.maxFile) { S.maxFile.cached = false; S.maxFile.live = !!j.live; } return false; }
  if (!j.b64) return false;
  const bin = atob(j.b64), buf = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  let res; try { res = await readWorkbook(buf.buffer); } catch { return false; }
  S.maxSheet = res.rows; S.maxFile = { name: j.name, modified: j.modified, n: res.rows.length, live: !!j.live };
  try { localStorage.setItem('kea.maxfile', JSON.stringify({ name: j.name, modified: j.modified, rows: res.rows })); } catch { }
  mergeMax(); return true;
}
