// Maximum loading register: every element, month by month, in a sheet-like table with the portal's own analysis
// beside each entry (MVA, % of rating, the energy audit's average, the busiest and lightest day, load factor) and
// the checks of each entry in a panel on the same page. Edit mode turns the entry cells into boxes that are typed
// into directly; a check may offer a value, which goes into the box only when the operator presses it, and nothing
// is written until Save. Saving writes the values into the workbook's own rows (formats and formulas stay) and the
// master database, the same path as the monthly entry form.
import { fmtDate } from './engine.js';
import { MAXEL } from './channels.js';
import { $, $$, esc, icon, toast, modal } from './ui.js';
import { S, isStaff } from './state.js';
import { MIN_FIELDS, hasMin } from './maxmin.js';
import { api, store } from './api.js';
import { top, reload } from './app.js';
import { openMonths, checks, pfOf, withRows, stationHtml, rowAt, loadPct, mvaOf, rating, auditAvg, dayStats, months, tone, n1, PAIRS } from './maxload.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const ymL = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const ok = v => v != null && v !== '' && Number.isFinite(+v);
const f = (v, dp = 0) => ok(v) ? (+v).toFixed(dp) : '–';
const pad = n => String(n).padStart(2, '0');
const ymAdd = (ym, k) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5) - 1 + k, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const nowYM = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const EL = Object.fromEntries(MAXEL.map(e => [e.id, e]));
const dShort = d => d ? `${d.slice(8)}-${MON[+d.slice(5, 7) - 1]}` : '';
export const FIELDS = [
  { k: 'A', h: 'Amp', u: 'A', dp: 0 }, { k: 'MW', h: 'MW', u: 'MW', dp: 1 }, { k: 'MVAr', h: 'MVAr', u: 'MVAr', dp: 1 },
  { k: 'kV', h: 'kV', u: 'kV', dp: 0 }, { k: 'date', h: 'Date', u: '' }, { k: 'time', h: 'Time', u: '' }];
const KEYS = FIELDS.map(x => x.k);
const R = { edit: false, dirty: {} };   // dirty['el|ym'] = { field: text as typed }
const ALL = [...FIELDS, ...MIN_FIELDS], F_ = k => ALL.find(F => F.k === k), isD = k => k === 'date' || F_(k)?.t === 'date', isT = k => k === 'time' || F_(k)?.t === 'time', isC = k => k === 'ct';
const cols = () => R.part === 'min' ? MIN_FIELDS : FIELDS;   // the register is typed in two parts: the maximum, and the minimum with the highest MVAr and CT ratio
const canWrite = () => store.demo || isStaff();
const key = (el, ym) => el + '|' + ym;
const nDirty = () => Object.values(R.dirty).reduce((s, d) => s + Object.keys(d).length, 0);

const base = (el, ym) => { const r = rowAt(el, ym); return r && !r.der ? r : null; };
function orig(el, ym, k) {
  const r = base(el, ym); if (!r) return '';
  if (isD(k)) return r[k] ? fmtDate(r[k]) : '';
  if (isT(k) || isC(k)) return r[k] || '';
  return ok(r[k]) ? String(+(+r[k]).toFixed(2)) : '';
}
const text = (el, ym, k) => { const d = R.dirty[key(el, ym)]; return d && k in d ? d[k] : orig(el, ym, k); };

/** A typed value: numbers as numbers; a date as dd-mm-yyyy, dd-Mmm-yyyy, yyyy-mm-dd or just the day; a time as hh:mm, hhmm or hh. */
export function parse(k, s, ym) {
  s = String(s ?? '').trim(); if (s === '') return { v: isD(k) || isT(k) || isC(k) ? '' : null };
  if (isC(k)) { const c = s.replace(/\s+/g, ''); return /^\d+(-\d+)*\/\d+$/.test(c) ? { v: c } : { err: 'Type the CT ratio as 800/1' }; }
  if (isD(k)) {
    const last = new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate();
    let m = s.match(/^(\d{1,2})$/); if (m) return +m[1] >= 1 && +m[1] <= last ? { v: `${ym}-${pad(+m[1])}` } : { err: `${ymL(ym)} has days 1 to ${last}` };
    m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); if (m) return okD(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[-./ ](\d{1,2})[-./ ](\d{2,4})$/); if (m) return okD(yr(m[3]), +m[2], +m[1]);
    m = s.match(/^(\d{1,2})[-./ ]([A-Za-z]{3})[A-Za-z]*(?:[-./ ](\d{2,4}))?$/); if (m) { const mo = MON.findIndex(x => x.toLowerCase() === m[2].toLowerCase()) + 1; if (mo) return okD(m[3] ? yr(m[3]) : +ym.slice(0, 4), mo, +m[1]); }
    return { err: 'Type the date as 17-Nov-2026, 17-11-2026 or just 17' };
  }
  if (isT(k)) {
    let m = s.match(/^(\d{1,2})$/); if (m) return +m[1] < 24 ? { v: `${pad(+m[1])}:00` } : { err: 'Hours run 0 to 23' };
    m = s.match(/^(\d{1,2})[:.](\d{2})$/) || s.match(/^(\d{2})(\d{2})$/); if (m) return +m[1] < 24 && +m[2] < 60 ? { v: `${pad(+m[1])}:${m[2]}` } : { err: 'Not a time of day' };
    return { err: 'Type the time as 19:00, 1900 or 19' };
  }
  const t = s.replace(/,/g, ''); return /^-?\d+(\.\d+)?$/.test(t) ? { v: +t } : { err: 'Not a number' };
}
const yr = y => y.length === 2 ? 2000 + +y : +y;
function okD(y, m, d) { const t = new Date(y, m - 1, d); return t.getMonth() === m - 1 && t.getDate() === d ? { v: `${y}-${pad(m)}-${pad(d)}` } : { err: 'No such date' }; }

/** The entry as it stands: the saved row with the typed changes over it. */
function entry(el, ym) {
  const b = base(el, ym) || {}, r = { el, ym, A: b.A ?? null, MW: b.MW ?? null, MVAr: b.MVAr ?? null, kV: b.kV ?? null, date: b.date || '', time: b.time || '', avg: b.avg ?? '', ...Object.fromEntries(MIN_FIELDS.map(F => [F.k, b[F.k] ?? (F.t ? '' : null)])) }, err = {};
  const d = R.dirty[key(el, ym)] || {};
  for (const k in d) { const p = parse(k, d[k], ym); if (p.err) err[k] = p.err; else r[k] = p.v; }
  r.err = err; return r;
}

/** Every typed row, so that a row is checked against its twin and its bus as they are typed, not as they were saved. */
const typed = () => new Map(Object.keys(R.dirty).map(k => { const [el, ym] = k.split('|'); return [k, entry(el, ym)]; }));
function cells(e, ym) {
  const r = entry(e.id, ym), has = ok(r.A) || ok(r.MW), p = has ? loadPct(e, r) : null, au = auditAvg(e, ym), ds = dayStats(e, ym);
  const lf = au && ok(r.MW) && r.MW > 0 ? 100 * au.mw / r.MW : null, cs = withRows(typed(), () => checks(e, has ? r : null, ym));
  return { r, has, p, au, ds, lf, cs, mva: has ? mvaOf(r) : null };
}
const sevOf = cs => cs.some(c => c.lv === 'bad') ? 'bad' : cs.some(c => c.lv === 'warn') ? 'warn' : '';

function derivedTds(e, ym, x) {
  if (R.part === 'min') return minTds(e, ym, x);
  const bar = ok(x.p) ? `<div class="mr-bar"><i style="width:${Math.min(100, x.p).toFixed(0)}%;background:${tone(x.p)}"></i></div><b class="num">${f(x.p)}</b><small>%</small>` : '<span class="mr-na">–</span>';
  const dd = (o, cls) => o ? `<span class="num ${cls || ''}">${f(o.mw)}</span><small>${dShort(o.d)}</small>` : '<span class="mr-na">–</span>';
  const sv = sevOf(x.cs), nck = x.cs.filter(c => c.lv !== 'info').length;
  return `<td class="mr-d num">${f(x.mva, 1)}</td><td class="mr-d mr-pc">${bar}</td>
    <td class="mr-d num">${x.au ? f(x.au.mw) : '–'}</td><td class="mr-d mr-dd">${dd(x.ds?.hi, x.ds && ok(x.r.MW) && x.ds.hi.mw > x.r.MW ? 'bad-t' : '')}</td><td class="mr-d mr-dd">${dd(x.ds?.lo)}</td>
    <td class="mr-d num">${ok(x.lf) ? f(x.lf) + '<small>%</small>' : '–'}</td>
    <td class="mr-d mr-st">${nck ? `<button class="mr-ckb ${sv}" data-go="${e.id}|${ym}" aria-label="${nck} check${nck > 1 ? 's' : ''}">${icon('alert')}${nck}</button>` : x.has ? `<span class="mr-okb" title="No check fired">${icon('check')}</span>` : ''}</td>`;
}

/** Beside the minimum: the maximum it belongs to, the two as a share, the lightest day, and what does not fit. */
function minTds(e, ym, x) {
  const r = x.r, n = x.cs.filter(c => c.min), sv = sevOf(n), dd = x.ds?.lo;
  return `<td class="mr-d num">${f(r.MW, 1)}</td><td class="mr-d num">${ok(r.mnMW) && r.MW > 0 ? f(100 * r.mnMW / r.MW) + '<small>%</small>' : '–'}</td><td class="mr-d num">${x.au ? f(x.au.mw) : '–'}</td><td class="mr-d mr-dd">${dd ? `<span class="num">${f(dd.mw)}</span><small>${dShort(dd.d)}</small>` : '<span class="mr-na">–</span>'}</td>
    <td class="mr-d mr-st">${n.length ? `<button class="mr-ckb ${sv}" data-go="${e.id}|${ym}" aria-label="${n.length} check${n.length > 1 ? 's' : ''}">${icon('alert')}${n.length}</button>` : hasMin(r) ? `<span class="mr-okb" title="No check fired">${icon('check')}</span>` : ''}</td>`;
}

function fieldTds(e, ym, x) {
  return cols().map(F => {
    const t = text(e.id, ym, F.k), chg = (R.dirty[key(e.id, ym)] || {})[F.k] !== undefined, err = x.r.err[F.k];
    if (R.edit) return `<td class="mr-c${chg ? ' chg' : ''}${err ? ' err' : ''}"><input class="mr-in" data-k="${F.k}" value="${esc(t)}" ${isD(F.k) || isT(F.k) ? 'inputmode="numeric"' : isC(F.k) ? '' : 'inputmode="decimal"'} autocomplete="off" spellcheck="false" aria-label="${esc(e.short)} ${ymL(ym)} ${F.h}"${err ? ` title="${esc(err)}" aria-invalid="true"` : ''} placeholder="${isD(F.k) ? 'dd' : isT(F.k) ? 'hh:mm' : ''}"></td>`;
    const v = x.r[F.k], show = isD(F.k) ? dShort(v) : isT(F.k) || isC(F.k) ? (v || '') : ok(v) ? f(v, F.dp) : '';
    return `<td class="mr-c${isD(F.k) || isT(F.k) || isC(F.k) ? '' : ' num'}${chg ? ' chg' : ''}">${show ? esc(show) : '<span class="mr-na">·</span>'}</td>`;
  }).join('');
}

const HEAD = (first) => R.part === 'min' ? `<thead><tr><th class="mr-h0">${first}</th>${MIN_FIELDS.map(F => `<th class="mr-hf">${F.h}</th>`).join('')}
  <th>Max MW</th><th title="Minimum ÷ maximum">Min on max</th><th title="The month's average from the energy readings">Avg MW</th><th title="The day with the lowest 24-hour average">Lightest day</th><th>Checks</th></tr>
  <tr class="mr-sub"><th></th><th colspan="${MIN_FIELDS.length}">${R.edit ? 'Typed into directly · Enter moves down' : 'Register'}</th><th colspan="5">Worked out by the portal</th></tr></thead>` : `<thead><tr><th class="mr-h0">${first}</th>${FIELDS.map(F => `<th class="mr-hf">${F.h}</th>`).join('')}
  <th title="From MW and MVAr">MVA</th><th title="Of the rating: 501 MVA for an ICT, the conductor's amps for a line">Loading</th><th title="The month's average from the energy readings">Avg MW</th><th title="The day with the highest 24-hour average (energy readings)">Busiest day</th><th title="The day with the lowest 24-hour average">Lightest day</th><th title="Average ÷ maximum">LF</th><th>Checks</th></tr>
  <tr class="mr-sub"><th></th><th colspan="6">${R.edit ? 'Typed into directly · Enter moves down' : 'Register'}</th><th colspan="7">Worked out by the portal</th></tr></thead>`;

function rowHtml(e, ym, label) {
  const x = cells(e, ym);
  return `<tr data-el="${e.id}" data-ym="${ym}" class="${x.has ? '' : 'mr-empty'}"><th class="mr-n" scope="row">${label}</th>${fieldTds(e, ym, x)}${derivedTds(e, ym, x)}</tr>`;
}

function monthTable(ym) {
  let s = '', g = '';
  for (const e of MAXEL) { if (e.grp !== g) { g = e.grp; s += `<tr class="mr-g"><th colspan="15">${esc(g)}</th></tr>`; } s += rowHtml(e, ym, `<b>${esc(e.short)}</b><small>${esc(e.name)}</small>`); }
  return `<table class="mr-t">${HEAD('Element')}<tbody>${s}</tbody></table>`;
}
function elMonths(e) {
  const ms = new Set(S.maxload.filter(r => r.el === e.id && !r.der).map(r => r.ym)); const cur = nowYM();
  const last = [...ms].sort().pop(); if (R.edit || !last) { const nx = last ? ymAdd(last, 1) : cur; if (nx <= cur) ms.add(nx); }
  Object.keys(R.dirty).forEach(k => { const [el, ym] = k.split('|'); if (el === e.id) ms.add(ym); });
  return [...ms].sort().reverse();
}
function elTable(e) { return `<table class="mr-t">${HEAD('Month')}<tbody>${elMonths(e).map(ym => rowHtml(e, ym, `<b>${ymL(ym)}</b>`)).join('')}</tbody></table>`; }

// ---------- the checks panel ----------
function fixLabel(c) { return c.fixL || 'Use ' + Object.entries(c.fix).map(([k, v]) => k === 'date' ? fmtDate(v) : `${v} ${F_(k)?.u || ''}`).join(', ').trim(); }
function gather(list) {
  const all = []; for (const [e, ym] of list) { const x = cells(e, ym); for (const k in x.r.err) all.push({ e, ym, c: { lv: 'bad', t: `${F_(k).h}: ${x.r.err[k]}` } }); x.cs.forEach(c => all.push({ e, ym, c })); }
  const rank = { bad: 0, warn: 1, info: 2 }; return all.sort((a, b) => rank[a.c.lv] - rank[b.c.lv]);
}
function checksPanel(all, title) {
  const nb = all.filter(z => z.c.lv === 'bad').length, nw = all.filter(z => z.c.lv === 'warn').length;
  return `<header class="mr-ch"><b>${icon('review')} Checks · ${esc(title)}</b><span class="row" style="gap:6px">${nb ? `<span class="status bad">${nb} to correct</span>` : ''}${nw ? `<span class="status warn">${nw} to look at</span>` : ''}${!nb && !nw ? '<span class="status good">all agree</span>' : ''}</span></header>
    <p class="small muted mr-cn">Each entry is checked electrically (amps, MW, MVAr and kV together), against the rating, the energy audit (its average, busiest and lightest days), its pair, the other elements on its bus and its own record. A check only points: a suggested value goes into the box when you press it, and nothing is written until you Save.</p>
    ${all.length ? all.map((z, i) => `<div class="mr-ck ${z.c.lv}" data-row="${z.e.id}|${z.ym}"><div class="mr-ckh"><span class="status ${z.c.lv === 'info' ? 'info' : z.c.lv}">${z.c.lv === 'bad' ? 'Correct' : z.c.lv === 'warn' ? 'Look at' : 'Note'}</span><button class="mr-lnk" data-go="${z.e.id}|${z.ym}">${esc(z.e.short)} · ${ymL(z.ym)}</button></div>
      <div class="mr-ckt">${esc(z.c.t)}</div>${z.c.fix && canWrite() ? `<button class="btn sm ai" data-fix="${i}">${icon('wand')} ${esc(fixLabel(z.c))}</button>` : ''}</div>`).join('') : `<div class="mr-none">${icon('check')} Every entry here agrees with the energy audit, its rating, its pair and its bus.</div>`}`;
}
let lastChecks = [];

// ---------- KPIs ----------
function kpis(view, ym, e) {
  const tile = (lab, val, foot, cls = '') => `<div class="mr-k ${cls}"><span>${lab}</span><b>${val}</b><small>${foot}</small></div>`;
  if (view === 'month') {
    const xs = MAXEL.map(el => ({ el, x: cells(el, ym) })), got = xs.filter(z => z.x.has), top1 = got.filter(z => ok(z.x.p)).sort((a, b) => b.x.p - a.x.p)[0];
    const pr = n1(PAIRS[0], ym), cks = xs.reduce((s, z) => s + z.x.cs.filter(c => c.lv !== 'info').length, 0);
    const lfs = got.map(z => z.x.lf).filter(ok), lfm = lfs.length ? lfs.reduce((a, b) => a + b, 0) / lfs.length : null;
    return tile('Entered', `${got.length}<small> / ${MAXEL.length}</small>`, got.length < MAXEL.length ? 'missing: ' + esc(xs.filter(z => !z.x.has).map(z => z.el.short).join(', ')) : 'every element', got.length < MAXEL.length ? 'warn' : '') +
      tile('Highest loading', top1 ? `${f(top1.x.p)}<small> %</small>` : '–', top1 ? `${esc(top1.el.short)}${top1.x.r.date ? ' · ' + dShort(top1.x.r.date) : ''}${top1.x.r.time ? ' ' + top1.x.r.time : ''}` : 'no entry yet', top1 && top1.x.p > 80 ? 'warn' : '') +
      tile('ICTs if one trips', pr ? `${f(pr.p)}<small> %</small>` : '–', pr ? `both maxima on one ICT${pr.same ? ', same hour' : ' (upper bound)'}` : 'needs both ICTs', pr && pr.p > 100 ? 'bad' : pr && pr.p > 80 ? 'warn' : '') +
      tile('Average load factor', ok(lfm) ? `${f(lfm)}<small> %</small>` : '–', 'energy audit average ÷ maximum') +
      tile('Checks', String(cks), cks ? 'see the panel' : 'all entries agree', cks ? 'warn' : 'good');
  }
  const ms = elMonths(e).filter(m => base(e.id, m)), xs = ms.map(m => ({ m, x: cells(e, m) }));
  const pk = xs.filter(z => ok(z.x.p)).sort((a, b) => b.x.p - a.x.p)[0], last = xs[0], yr = xs.slice(0, 12).map(z => z.x.lf).filter(ok);
  const cks = xs.reduce((s, z) => s + z.x.cs.filter(c => c.lv !== 'info').length, 0), R0 = rating(e);
  return tile('Rating', `${R0.v}<small> ${R0.u}</small>`, e.kind === 'ict' ? '400/220 kV transformer' : `${e.kv} kV line`) +
    tile('Highest on record', pk ? `${f(pk.x.p)}<small> %</small>` : '–', pk ? `${ymL(pk.m)} · ${f(pk.x.r.A)} A · ${f(pk.x.r.MW)} MW` : '', pk && pk.x.p > 80 ? 'warn' : '') +
    tile('Latest month', last && ok(last.x.p) ? `${f(last.x.p)}<small> %</small>` : '–', last ? ymL(last.m) : '') +
    tile('Load factor, 12 months', yr.length ? `${f(yr.reduce((a, b) => a + b, 0) / yr.length)}<small> %</small>` : '–', 'average ÷ maximum') +
    tile('Checks', String(cks), cks ? 'see the panel' : 'all months agree', cks ? 'warn' : 'good');
}

/** Element view: % of rating, month by month, with the energy audit's average beside it. */
function trend(e) {
  const ms = elMonths(e).filter(m => base(e.id, m)).slice(0, 24).reverse(); if (ms.length < 2) return '';
  const W = 720, H = 170, L = 34, T = 18, B = 24, iw = W - L - 10, ih = H - T - B, n = ms.length, bw = iw / n;
  const xs = ms.map(m => cells(e, m)), mx = Math.max(100, ...xs.map(x => x.p || 0)), Y = v => T + ih * (1 - v / mx);
  const R0 = rating(e), avgP = x => x.au ? (R0.u === 'MVA' ? 100 * x.au.mw / pfOf(e.id) / R0.v : 100 * x.au.mw * 1000 / (Math.sqrt(3) * e.kv * pfOf(e.id)) / R0.v) : null;
  let s = `<svg viewBox="0 0 ${W} ${H}" class="mr-tr" role="img" aria-label="Loading by month">`;
  [0, 50, 100].forEach(t => { if (t <= mx) s += `<line x1="${L}" x2="${W - 10}" y1="${Y(t)}" y2="${Y(t)}" class="gl"/><text x="${L - 5}" y="${Y(t) + 4}" text-anchor="end" class="tk">${t}</text>`; });
  s += `<line x1="${L}" x2="${W - 10}" y1="${Y(80)}" y2="${Y(80)}" class="m80"/>`;
  xs.forEach((x, i) => { if (!ok(x.p)) return; const X = L + i * bw; s += `<rect x="${(X + bw * 0.2).toFixed(1)}" y="${Y(x.p).toFixed(1)}" width="${(bw * 0.6).toFixed(1)}" height="${(Y(0) - Y(x.p)).toFixed(1)}" rx="3" fill="${tone(x.p)}"><title>${ymL(ms[i])}: ${f(x.p)} % · ${f(x.r.MW)} MW</title></rect>`;
    const a = avgP(x); if (ok(a)) s += `<line x1="${(X + bw * 0.12).toFixed(1)}" x2="${(X + bw * 0.88).toFixed(1)}" y1="${Y(a).toFixed(1)}" y2="${Y(a).toFixed(1)}" class="av"><title>Average ${f(a)} %</title></line>`;
    if (i % Math.ceil(n / 12) === 0 || i === n - 1) s += `<text x="${(X + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="tk">${MON[+ms[i].slice(5) - 1]}${ms[i].slice(5) === '01' || i === 0 ? ' ' + ms[i].slice(2, 4) : ''}</text>`; });
  return `<section class="card mr-trc"><header class="mr-ch"><b>${icon('chart')} Maximum loading, month by month</b><span class="small muted"><i class="mr-lgb"></i> maximum, % of ${R0.v} ${R0.u} · <i class="mr-lga"></i> energy audit average · dashed: 80 %</span></header>${s}</svg></section>`;
}

// ---------- page ----------
export function maxRegPage(main, arg) {
  const [p1, p2] = String(arg || '').split('/'), ms = months(), cur = nowYM();
  const view = p1 === 'e' ? 'el' : 'month';
  const mlist = [...new Set([...ms, ...openMonths(), cur])].sort().reverse();
  const ym = view === 'month' ? (mlist.includes(p2) ? p2 : ms[0] || cur) : null;
  const e = view === 'el' ? (EL[p2] || MAXEL[0]) : null;
  const list = view === 'month' ? MAXEL.map(el => [el, ym]) : elMonths(e).map(m => [e, m]);
  const nd = nDirty();
  const extra = canWrite() ? (R.edit ? `<button class="btn sm" id="mrDone">${icon('eye')} View</button>` : `<button class="btn pri sm" id="mrEdit">${icon('edit')} Edit</button>`) : '';
  main.innerHTML = top('Max loading register', 'ICTs and lines, month by month · typed straight into the table in edit mode', extra) + `
  <section class="card mr-top">
    <nav class="seg" role="tablist" aria-label="View"><a role="tab" href="#/maxsheet/m/${ym || ms[0] || cur}" aria-selected="${view === 'month'}">${icon('cal')} One month<span class="dk">, all elements</span></a><a role="tab" href="#/maxsheet/e/${e ? e.id : MAXEL[0].id}" aria-selected="${view === 'el'}">${icon('gauge')} One element<span class="dk">, all months</span></a><a href="#/maxload" class="mr-x">${icon('report')} Analysis<span class="dk"> and reports</span></a></nav>
    ${view === 'month' ? `<div class="mr-pick"><button class="btn ghost sm" data-step="1" aria-label="Previous month"${mlist.indexOf(ym) >= mlist.length - 1 ? ' disabled' : ''}>‹</button><select id="mrMonth" aria-label="Month">${mlist.map(m => `<option value="${m}"${m === ym ? ' selected' : ''}>${ymLong(m)}${ms.includes(m) ? '' : ' (new)'}</option>`).join('')}</select><button class="btn ghost sm" data-step="-1" aria-label="Next month"${mlist.indexOf(ym) <= 0 ? ' disabled' : ''}>›</button></div>`
      : `<div class="mr-chips" role="tablist" aria-label="Element">${MAXEL.map(x => `<a role="tab" href="#/maxsheet/e/${x.id}" aria-selected="${x === e}" class="chip">${esc(x.short)}</a>`).join('')}</div>`}
  </section>
  <div class="seg mr-part" role="group" aria-label="What to show"><button type="button" data-part="max" aria-pressed="${R.part !== 'min'}">Maximum</button><button type="button" data-part="min" aria-pressed="${R.part === 'min'}">Minimum, highest MVAr, CT ratio</button></div>
  ${R.edit ? `<div class="alert mr-ed" role="status">${icon('edit')}<div><b>Edit mode.</b> Type into the boxes; Enter or ↓ moves down, ↑ up, Esc puts the saved value back. Dates: 17, 17-11-2026 or 17-Nov-2026; time: 19:00 or 19. The analysis and checks follow as you type. Save writes the changed months into the master database and the workbook's own rows, keeping its formats and formulas.</div></div>` : ''}
  <div class="mr-ks">${kpis(view, ym, e)}</div>
  ${view === 'el' ? trend(e) : ''}
  <div class="mr-lay"><section class="card mr-gc"><div class="mr-wrap" id="mrWrap">${view === 'month' ? monthTable(ym) : elTable(e)}</div>
    <p class="small muted mr-foot">${S.maxFile?.name ? `Register: <b>${esc(S.maxFile.name)}</b>${S.maxFile.modified ? ' · changed ' + esc(fmtDate(String(S.maxFile.modified).slice(0, 10))) : ''}. ` : ''}Avg MW, busiest and lightest day come from the daily meter readings (MWh over 24 hours); MVA and loading from the register's MW, MVAr and amps.</p></section>
    <aside class="card mr-cks" id="mrChecks" aria-live="polite"></aside></div>
  ${view === 'month' ? '<div id="mrStn"></div>' : ''}
  <div class="mr-save" id="mrSave" ${R.edit && nd ? '' : 'hidden'}><span id="mrN"></span><span class="sp"></span><button class="btn ghost sm" id="mrDrop">${icon('undo')} Discard</button><button class="btn pri" id="mrGo">${icon('save')} Save</button></div>`;
  const stn = () => { const n = $('#mrStn', main); if (n) n.innerHTML = withRows(typed(), () => stationHtml(ym)); }; stn();
  document.body.dataset.page = 'maxsheet';
  const title = view === 'month' ? ymL(ym) : e.short;
  const paint = () => { lastChecks = gather(list); $('#mrChecks').innerHTML = checksPanel(lastChecks, title);
    const n = nDirty(); $('#mrSave').hidden = !(R.edit && n); $('#mrN').innerHTML = `<b>${n}</b> change${n === 1 ? '' : 's'} not saved yet`; };
  paint();

  const go = h => { location.hash = h; };
  const sel = $('#mrMonth'); if (sel) sel.onchange = () => go('#/maxsheet/m/' + sel.value);
  $$('[data-step]', main).forEach(b => b.onclick = () => { const i = mlist.indexOf(ym) + +b.dataset.step; if (mlist[i]) go('#/maxsheet/m/' + mlist[i]); });
  $$('[data-part]', main).forEach(b => b.onclick = () => { R.part = b.dataset.part; maxRegPage(main, arg); });
  const ed = $('#mrEdit'); if (ed) ed.onclick = () => { R.edit = true; maxRegPage(main, arg); setTimeout(() => $('.mr-in', main)?.focus(), 30); };
  const dn = $('#mrDone'); if (dn) dn.onclick = () => { R.edit = false; maxRegPage(main, arg); };
  $('#mrDrop').onclick = () => { R.dirty = {}; maxRegPage(main, arg); toast('Changes discarded.', 'info'); };
  $('#mrGo').onclick = () => saveAll(main, arg);

  const wrap = $('#mrWrap');
  const refreshRow = tr => { const el = tr.dataset.el, m = tr.dataset.ym, e2 = EL[el], x = cells(e2, m);
    const tds = [...tr.children]; tds.slice(1 + cols().length).forEach(td => td.remove()); tr.insertAdjacentHTML('beforeend', derivedTds(e2, m, x));
    cols().forEach((F, j) => { const td = tds[1 + j], err = x.r.err[F.k]; td.classList.toggle('chg', (R.dirty[key(el, m)] || {})[F.k] !== undefined); td.classList.toggle('err', !!err); const inp = td.querySelector('input'); if (inp) { inp.title = err || ''; if (err) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid'); } });
    tr.classList.toggle('mr-empty', !x.has); };
  let tmr = 0;
  wrap.oninput = ev => { const inp = ev.target.closest('.mr-in'); if (!inp) return; const tr = inp.closest('tr'), k = key(tr.dataset.el, tr.dataset.ym), fk = inp.dataset.k;
    const d = R.dirty[k] || (R.dirty[k] = {}); if (inp.value.trim() === orig(tr.dataset.el, tr.dataset.ym, fk)) delete d[fk]; else d[fk] = inp.value; if (!Object.keys(d).length) delete R.dirty[k];
    refreshRow(tr); clearTimeout(tmr); tmr = setTimeout(() => { paint(); $('.mr-ks', main).innerHTML = kpis(view, ym, e); stn(); }, 250); };
  wrap.onkeydown = ev => { const inp = ev.target.closest('.mr-in'); if (!inp) return; const td = inp.closest('td'), tr = td.closest('tr'), col = [...tr.children].indexOf(td);
    const rows = $$('tbody tr[data-el]', wrap), ri = rows.indexOf(tr), at = (r, c) => rows[r]?.children[c]?.querySelector('input');
    let t = null;
    if (ev.key === 'Enter' || ev.key === 'ArrowDown') t = at(ri + 1, col); else if (ev.key === 'ArrowUp') t = at(ri - 1, col);
    else if (ev.key === 'ArrowRight' && inp.selectionStart === inp.value.length) t = tr.children[col + 1]?.querySelector('input');
    else if (ev.key === 'ArrowLeft' && inp.selectionStart === 0 && inp.selectionEnd === 0) t = tr.children[col - 1]?.querySelector('input');
    else if (ev.key === 'Escape') { inp.value = orig(tr.dataset.el, tr.dataset.ym, inp.dataset.k); inp.dispatchEvent(new Event('input', { bubbles: true })); ev.preventDefault(); return; }
    if (t) { ev.preventDefault(); t.focus(); t.select(); } else if (ev.key === 'Enter') ev.preventDefault(); };
  wrap.addEventListener('focusin', ev => { const inp = ev.target.closest('.mr-in'); if (inp) { inp.select(); inp.closest('tr').classList.add('mr-on'); } });
  wrap.addEventListener('focusout', ev => { const tr = ev.target.closest('tr'); if (tr) tr.classList.remove('mr-on'); });

  main.onclick = ev => {
    const g = ev.target.closest('[data-go]');
    if (g) { const [el, m] = g.dataset.go.split('|'); const tr = $(`tr[data-el="${el}"][data-ym="${m}"]`, wrap);
      if (g.closest('#mrWrap')) { const ck = $(`.mr-ck[data-row="${el}|${m}"]`, main); if (ck) { ck.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); flash(ck); } return; }
      if (tr) { tr.scrollIntoView({ block: 'center', behavior: 'smooth' }); flash(tr); } else go(view === 'month' ? '#/maxsheet/e/' + el : '#/maxsheet/m/' + m); return; }
    const fx = ev.target.closest('[data-fix]');
    if (fx) { const z = lastChecks[+fx.dataset.fix]; if (!z || !z.c.fix) return;
      const d = R.dirty[key(z.e.id, z.ym)] || (R.dirty[key(z.e.id, z.ym)] = {});
      for (const [k, v] of Object.entries(z.c.fix)) d[k] = k === 'date' ? fmtDate(v) : String(v);
      const was = R.edit; R.edit = true; R.part = 'max';   // every offered value belongs to the maximum maxRegPage(main, arg);
      const tr = $(`#mrWrap tr[data-el="${z.e.id}"][data-ym="${z.ym}"]`, main), k0 = Object.keys(z.c.fix)[0];
      if (tr) { const inp = tr.querySelector(`input[data-k="${k0}"]`); tr.scrollIntoView({ block: 'center' }); inp?.focus(); flash(tr); }
      toast(`${fixLabel(z.c).replace(/^Use /, '')} put in ${z.e.short}, ${ymL(z.ym)}. Nothing is written until you press Save.${was ? '' : ' Edit mode is on.'}`, 'info', 5200); }
  };
}
const ymLong = ym => new Date(+ym.slice(0, 4), +ym.slice(5) - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
function flash(el) { el.classList.remove('mr-fl'); void el.offsetWidth; el.classList.add('mr-fl'); }

function saveAll(main, arg) {
  const keys = Object.keys(R.dirty); if (!keys.length) return;
  const items = [], rows = [];
  for (const k of keys) { const [el, ym] = k.split('|'), r = entry(el, ym), e = EL[el];
    const bad = Object.keys(r.err)[0]; if (bad) { toast(`${e.short}, ${ymL(ym)}: ${F_(bad).h} – ${r.err[bad]}`, 'bad', 6000); const inp = $(`tr[data-el="${el}"][data-ym="${ym}"] input[data-k="${bad}"]`, main); inp?.focus(); return; }
    if (!ok(r.A) && !ok(r.MW)) { toast(`${e.short}, ${ymL(ym)}: enter the amps or the MW.`, 'warn', 5000); return; }
    items.push({ el, ym, A: r.A, MW: r.MW, MVAr: r.MVAr, kV: r.kV, date: r.date, time: r.time, avg: r.avg, ...Object.fromEntries(MIN_FIELDS.map(F => [F.k, r[F.k]])) });
    for (const fk of Object.keys(R.dirty[k])) rows.push({ e, ym, h: F_(fk).h, from: orig(el, ym, fk), to: isD(fk) ? (r[fk] ? fmtDate(r[fk]) : '') : String(r[fk] ?? '') });
  }
  modal(`<h3>${icon('save')} Save ${rows.length} change${rows.length > 1 ? 's' : ''} to the register?</h3>
    <div class="scroll"><table class="tbl"><thead><tr><th class="l">Element</th><th class="l">Month</th><th class="l">Field</th><th>Now</th><th>New</th></tr></thead><tbody>
    ${rows.map(z => `<tr><td class="l">${esc(z.e.short)}</td><td class="l">${ymL(z.ym)}</td><td class="l">${z.h}</td><td class="num">${esc(z.from || '–')}</td><td class="num"><b>${esc(z.to || '–')}</b></td></tr>`).join('')}</tbody></table></div>
    <p class="small muted">The values go into the master database and the workbook's row for each month (its formats and formulas stay). The change log records who saved them.</p>
    <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn" data-close>Cancel</button><button class="btn pri" id="mrOk">${icon('save')} Save</button></div>`, (card, close) => {
    $('#mrOk', card).onclick = async () => { const b = $('#mrOk', card); b.disabled = true; b.textContent = 'Saving…';
      try { const j = await api.run('saveMaxLoad', { items }); if (j && j.ok === false) throw new Error(j.error);
        R.dirty = {}; R.edit = false; close(); toast(`Saved ${items.length} month${items.length > 1 ? 's' : ''} to the register.`, 'good'); await reload(); maxRegPage(main, arg); }
      catch (err) { toast(err.message, 'bad', 7000); b.disabled = false; b.innerHTML = icon('save') + ' Save'; } };
  });
}
window.addEventListener('beforeunload', ev => { if (nDirty()) { ev.preventDefault(); ev.returnValue = ''; } });
