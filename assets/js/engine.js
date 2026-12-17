// Energy audit engine: daily and monthly balances, average loading, checks and
// estimates. Pure functions over the readings; the same code runs on live and demo data.
import { CHANNELS, CH, BALANCES, ICT, SAME_ICT, BAYS } from './channels.js';

export const DEFAULTS = {
  rollover: 4294969, ssAvgLoss: 0.31, b4AvgLoss: 0.055, b2AvgLoss: 0.061,
  ignoreBelow: 1, alertAbove: 2, ictRatingMVA: 501, pf: 0.98,
};
const DAY = 864e5;
export const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => iso(new Date(parse(s).getTime() + n * DAY));
export const fmtDate = s => parse(s).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-');
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

export class Audit {
  constructor(rows, opts = {}) {
    this.s = { ...DEFAULTS, ...(opts.settings || {}) };
    this.intr = opts.interruptions || {};   // date -> { bay: {type, hours, ...} }
    this.byDate = new Map();
    for (const r of rows) {
      if (!this.byDate.has(r.date)) this.byDate.set(r.date, { first: r, all: [r] });
      else this.byDate.get(r.date).all.push(r);
    }
    this.dates = [...this.byDate.keys()].sort();
    this._norms = null;
  }
  has(d) { return this.byDate.has(d); }
  entry(d) { return this.byDate.get(d); }
  raw(d, k) { const e = this.byDate.get(d); return e ? e.first.vals[CH[k].idx] : null; }
  val(d, k, ov) { if (ov && d in ov && k in ov[d]) return ov[d][k]; return this.raw(d, k); }
  prevDate(d) { const i = this.dates.indexOf(d); if (i > 0) return this.dates[i - 1]; if (i < 0) return this.dates.filter(x => x < d).pop() || null; return null; }
  nextDate(d) { return this.dates.find(x => x > d) || null; }

  // MWh between two readings, with meter rollover
  diff(prev, cur) {
    if (prev == null || cur == null) return null;
    let x = cur - prev;
    if (x < 0 && prev > 3.5e6 && cur < 1.5e6) x += this.s.rollover;
    return x;
  }
  inc(d, k, ov) {
    const p = this.prevDate(d); if (!p) return null;
    return this.diff(this.val(p, k, ov), this.val(d, k, ov));
  }
  // one day: increments, balances, loading
  day(d, ov) {
    const p = this.prevDate(d);
    if (!p || !this.has(d) && !(ov && ov[d])) return null;
    const gap = Math.round((parse(d) - parse(p)) / DAY);
    const inc = {}, mw = {};
    for (const c of CHANNELS) {
      const x = this.diff(this.val(p, c.key, ov), this.val(d, c.key, ov));
      inc[c.key] = x; mw[c.key] = x == null ? null : x / (24 * gap);
    }
    const sum = ks => ks.reduce((a, k) => a + (inc[k] || 0), 0) / 1000;
    const bal = {};
    for (const [b, def] of Object.entries(BALANCES)) {
      const I = sum(def.imp), E = sum(def.exp);
      bal[b] = { I, E, lossMU: I - E, loss: I > 0 ? 100 * (I - E) / I : null };
    }
    const te = sum(ICT.exp), ti = sum(ICT.imp);
    const ict = { E: te, I: ti, lossMU: te - ti, loss: te > 0 ? 100 * (te - ti) / te : null };
    const hours = 24 * gap;
    const loadMW = bal.SS.I * 1000 / hours;
    const ictMW = [1, 2].map(n => ((inc[`H${n}E`] || 0) - (inc[`H${n}I`] || 0)) / hours);
    const ictPct = ictMW.map(m => 100 * m / (this.s.ictRatingMVA * this.s.pf));
    return { date: d, prev: p, gap, inc, mw, bal, ict, loadMW, ictMW, ictPct, exportMW: bal.SS.E * 1000 / hours };
  }
  // learned behaviour from the last 120 entered days
  norms() {
    if (this._norms) return this._norms;
    const ds = this.dates.slice(-121), days = ds.map(d => this.day(d)).filter(Boolean);
    const typ = {}, ratio = {};
    for (const c of CHANNELS) typ[c.key] = median(days.map(x => x.inc[c.key] / x.gap).filter(v => v != null && v >= 0 && v < 1e6)) || 0;
    const pairs = [...CHANNELS.filter(c => c.twin).map(c => [c.key, c.twin]), ...Object.entries(SAME_ICT)];
    for (const [a, b] of pairs) {
      const r = days.map(x => (x.inc[b] > 500 && x.inc[a] > 0) ? x.inc[a] / x.inc[b] : null).filter(v => v && v > 0.6 && v < 1.6);
      ratio[a + '/' + b] = r.length > 15 ? median(r) : null;
    }
    const good = days.filter(x => x.bal.SS.loss != null && Math.abs(x.bal.SS.loss) < 1);
    const avgLoss = { SS: this.s.ssAvgLoss, B4: median(good.map(x => x.bal.B4.loss)) ?? this.s.b4AvgLoss, B2: median(good.map(x => x.bal.B2.loss)) ?? this.s.b2AvgLoss };
    const sh = (a, b) => median(good.map(x => (x.inc[a] > 500 && x.inc[b] > 500) ? x.inc[a] / (x.inc[a] + x.inc[b]) : null).filter(v => v && v > 0.3 && v < 0.7)) ?? 0.5;
    const share = { H1E: sh('H1E', 'H2E'), L1I: sh('L1I', 'L2I') }; share.H2E = 1 - share.H1E; share.L2I = 1 - share.L1I;
    return (this._norms = { typ, ratio, avgLoss, share, n: days.length });
  }
  loading7(d) {
    const out = [];
    let x = this.prevDate(d);
    while (x && out.length < 7) { const y = this.day(x); if (y && Math.abs(y.bal.SS.loss ?? 99) < 2) out.push(y); x = this.prevDate(x); }
    return { loadMW: avg(out.map(y => y.loadMW)), mw: Object.fromEntries(CHANNELS.map(c => [c.key, avg(out.map(y => y.mw[c.key]).filter(v => v != null))])) };
  }
  missingDates(until) {
    if (!this.dates.length) return [];
    const out = []; let d = this.dates[0]; const end = until || iso(new Date(Date.now() - DAY));
    while (d <= end) { if (!this.has(d)) out.push(d); d = addDays(d, 1); }
    return out;
  }
  dupDates() { return this.dates.filter(d => this.byDate.get(d).all.length > 1); }
  intrOf(d, bay) { const x = (this.intr[d] || {})[bay]; return x && x.type && x.type !== 'No interruption' ? x : null; }

  // ---------- checks for one reading ----------
  checkReading(d, k, ov) {
    const n = this.norms(), c = CH[k], out = [];
    const p = this.prevDate(d), v = this.val(d, k, ov);
    if (v == null) { if (c.kind !== 'spare') out.push({ level: 'warn', code: 'blank', text: 'No reading entered' }); return out; }
    if (!p) return out;
    const pv = this.val(p, k, ov), gap = Math.round((parse(d) - parse(p)) / DAY), x = this.diff(pv, v), t = n.typ[k] * gap;
    if (x == null) return out;
    if (x < 0) out.push({ level: 'bad', code: 'below', text: `Below the last reading (${fmt(pv)}) by ${fmt(-x)} MWh` });
    const nx = this.nextDate(d), nv = nx ? this.val(nx, k, ov) : null;
    if (nv != null && x >= 0 && this.diff(v, nv) < 0) out.push({ level: 'bad', code: 'abovenext', text: `Above the next day's reading (${fmt(nv)}): ${fmtDate(nx)} would run backwards` });
    else if (t < 50 && x > 50) out.push({ level: 'bad', code: 'idle', text: `Register is normally idle but moved ${fmt(x)} MWh` });
    else if (t > 500 && x > Math.max(3 * t, t + 15000)) out.push({ level: 'bad', code: 'high', text: `${(x / 1000).toFixed(2)} MU is far above normal ${(t / 1000).toFixed(2)} MU` });
    else if (t > 500 && x < 5 && !this.intrOf(d, c.bay)) out.push({ level: 'warn', code: 'stuck', text: 'Same as previous reading, but this register normally moves' });
    const twin = c.twin || SAME_ICT[k];
    for (const tw of [c.twin, SAME_ICT[k]].filter(Boolean)) {
      const r = n.ratio[k + '/' + tw]; if (!r) continue;
      const ti = this.diff(this.val(p, tw, ov), this.val(d, tw, ov));
      if (ti == null || ti < 300 || x < 0) continue;
      if (this.intrOf(d, c.bay) || this.intrOf(d, CH[tw].bay)) continue;
      const exp = ti * r, dev = x - exp;
      if (Math.abs(dev) > Math.max(300, 0.05 * exp)) out.push({ level: 'warn', code: 'twin', text: `${CH[tw].name} gives ${(exp / 1000).toFixed(3)} MU; this reading gives ${(x / 1000).toFixed(3)} MU (${dev > 0 ? '+' : ''}${(dev / 1000).toFixed(3)})` });
    }
    void twin;
    const tw = out.filter(z => z.code === 'twin');
    if (tw.length >= 2) tw.forEach(z => { z.level = 'bad'; });
    return out;
  }

  // ---------- estimates, in order of evidence ----------
  estimates(d, k, ov = {}) {
    const n = this.norms(), c = CH[k], p = this.prevDate(d); if (!p) return [];
    const pv = this.val(p, k, ov); if (pv == null) return [];
    const gap = Math.round((parse(d) - parse(p)) / DAY), out = [];
    const self = this.intrOf(d, c.bay);
    if (n.typ[k] < 50 / 1) out.push({ v: pv, how: 'Idle register: same as previous reading', rank: 1 });
    const ictP = SAME_ICT[k];
    if (ictP && n.ratio[k + '/' + ictP]) {
      const pi = this.diff(this.val(p, ictP, ov), this.val(d, ictP, ov));
      if (pi != null && pi > 0.3 * n.typ[ictP] * gap) out.push({ v: pv + pi * n.ratio[k + '/' + ictP], how: `Same day, same ICT: ${CH[ictP].name} × normal ratio ${n.ratio[k + '/' + ictP].toFixed(4)}`, rank: 2 });
    }
    const ictBus = { H1E: ['B4', 'H2E', 1], H2E: ['B4', 'H1E', 2], L1I: ['B2', 'L2I', 1], L2I: ['B2', 'L1I', 2] }[k];
    if (ictBus) {
      const dd = this.day(d, ov);
      if (dd) {
        const [b, other, no] = ictBus, def = BALANCES[b], a = n.avgLoss[b] / 100, inc = x => Math.max(0, dd.inc[x] || 0);
        const ictKeys = b === 'B4' ? ['H1E', 'H2E'] : ['L1I', 'L2I'];
        // 400 kV: ICT HV export = (1 − loss) × all import − line export.  220 kV: ICT LV import = all export ÷ (1 − loss) − feeder import.
        const restI = def.imp.filter(x => !ictKeys.includes(x)).reduce((t, x) => t + inc(x), 0), restE = def.exp.filter(x => !ictKeys.includes(x)).reduce((t, x) => t + inc(x), 0);
        const total = b === 'B4' ? (1 - a) * restI - restE : restE / (1 - a) - restI;
        const oOut = this.intrOf(d, CH[other].bay), sOut = this.intrOf(d, c.bay);
        const sh = sOut && !oOut ? 0 : oOut && !sOut ? 1 : n.share[k];
        if (total > 0) out.push({ v: pv + total * sh, how: `${b === 'B4' ? '400 kV lines' : '220 kV feeders'} leave ${(total / 1000).toFixed(3)} MU for the ICTs (bus loss ${n.avgLoss[b].toFixed(2)} %); ICT-${no} share ${(100 * sh).toFixed(1)} %${sh === n.share[k] ? ' by normal duty' : ', other ICT out'}`, rank: 2.5 });
        // the same ICT seen from the other bus, through the ICT's own normal loss
        const pair = SAME_ICT[k], r = n.ratio[k + '/' + pair];
        if (pair && r) {
          const ob = b === 'B4' ? 'B2' : 'B4', od = BALANCES[ob], oa = n.avgLoss[ob] / 100, oKeys = ob === 'B4' ? ['H1E', 'H2E'] : ['L1I', 'L2I'];
          const oI = od.imp.filter(x => !oKeys.includes(x)).reduce((t, x) => t + inc(x), 0), oE = od.exp.filter(x => !oKeys.includes(x)).reduce((t, x) => t + inc(x), 0);
          const oTot = ob === 'B4' ? (1 - oa) * oI - oE : oE / (1 - oa) - oI, osh = sOut && !oOut ? 0 : oOut && !sOut ? 1 : n.share[pair];
          if (oTot > 0) out.push({ v: pv + oTot * osh * r, how: `Seen from the ${ob === 'B4' ? '400 kV' : '220 kV'} bus: ICT-${no} ${pair.startsWith('H') ? 'HV' : 'LV'} ${(oTot * osh / 1000).toFixed(3)} MU × normal ICT ratio ${r.toFixed(4)}`, rank: 2.7 });
        }
      }
    }
    if (c.twin && n.ratio[k + '/' + c.twin]) {
      const twinOut = this.intrOf(d, CH[c.twin].bay);
      const ti = this.diff(this.val(p, c.twin, ov), this.val(d, c.twin, ov));
      if (!twinOut && !self && ti != null && ti > 0.15 * n.typ[c.twin] * gap) out.push({ v: pv + ti * n.ratio[k + '/' + c.twin], how: `Same day, twin ${CH[c.twin].name} × normal ratio ${n.ratio[k + '/' + c.twin].toFixed(4)} (both in service)`, rank: 3 });
    }
    const b = ['SS', 'B4', 'B2'].find(x => BALANCES[x].imp.includes(k) || BALANCES[x].exp.includes(k));
    if (b) {
      const dd = this.day(d, ov);
      if (dd) {
        const a = n.avgLoss[b] / 100, own = dd.inc[k] || 0, I = dd.bal[b].I * 1000, E = dd.bal[b].E * 1000;
        const need = BALANCES[b].imp.includes(k) ? E / (1 - a) - (I - own) : (1 - a) * I - (E - own);
        if (need >= 0) out.push({ v: pv + need, how: `Same-day ${BALANCES[b].label} balance at average loss ${n.avgLoss[b].toFixed(2)} %`, rank: 4 });
      }
    }
    if (self && n.typ[k] > 50) {
      const h = +self.hours || 0;
      out.push({ v: pv + n.typ[k] * gap * Math.max(0, 24 * gap - h) / (24 * gap), how: `Outage ${h} h recorded: normal flow for hours in service`, rank: 5 });
    }
    const nx = this.nextDate(d);
    if (nx && this.val(nx, k, ov) != null && n.typ[k] > 50) {
      const tot = this.diff(pv, this.val(nx, k, ov));
      const tw = c.twin && !self && !this.intrOf(d, CH[c.twin].bay) && !this.intrOf(nx, CH[c.twin].bay) ? c.twin : null;
      const part = SAME_ICT[k] || tw;
      const keys = part ? [part] : BALANCES.SS.imp.filter(x => x !== k);
      const a1 = keys.reduce((a, x) => a + Math.max(0, this.inc(d, x, ov) || 0), 0), a2 = keys.reduce((a, x) => a + Math.max(0, this.inc(nx, x, ov) || 0), 0);
      if (tot != null && tot >= 0 && a1 + a2 > 0) out.push({ v: pv + tot * a1 / (a1 + a2), how: `Two-day total (to ${fmtDate(nx)}) split like ${part ? CH[part].name : 'substation loading'}`, rank: part ? 3.5 : 6 });
    }
    if (nx && this.val(nx, k, ov) != null) {
      const nv = this.val(nx, k, ov), g2 = Math.round((parse(nx) - parse(p)) / DAY);
      out.push({ v: pv + this.diff(pv, nv) * gap / g2, how: 'Neighbouring days (last resort)', rank: 9 });
    }
    return out.sort((a, b) => a.rank - b.rank).map(o => ({ ...o, v: round2(o.v, pv) }));
  }

  // typing patterns of the typed value, matched to the best same-day estimate
  suggestions(d, k, ov = {}) {
    const typed = this.val(d, k, ov), ests = this.estimates(d, k, ov);
    const best = ests[0];
    const out = [];
    if (typed != null && best) {
      const p = this.prevDate(d), pv = this.val(p, k, ov), dd = this.diff(pv, best.v) || 0;
      const tol = Math.max(30, 0.02 * Math.abs(dd));
      const vs = variants(typed).filter(z => Math.abs(z.v - best.v) <= tol && Math.abs(z.v - typed) > 3 * tol)
        .sort((a, b) => Math.abs(a.v - best.v) - Math.abs(b.v - best.v)).slice(0, 2);
      vs.forEach(z => out.push({ v: z.v, how: `Typing error (${z.kind}) – matches ${best.how.toLowerCase()}`, rank: 0, exact: true }));
    }
    ests.forEach(e => { if (!out.some(o => Math.abs(o.v - e.v) < 1)) out.push(e); });
    const ref = this.loading7(d).mw[k];
    return out.map(s => ({ ...s, ref, effect: this.effect(d, k, s.v, ov) }))
      .filter(s => !(s.effect.d && s.effect.d.mw < -0.05) && !(s.effect.n && s.effect.n.mw < -0.05)).slice(0, 5);
  }
  // what changes if this value is used: loss and average loading, today and the next day
  effect(d, k, v, ov = {}) {
    const after = { ...ov, [d]: { ...(ov[d] || {}), [k]: v } };
    const nx = this.nextDate(d);
    const pick = x => x && { ss: x.bal.SS.loss, b4: x.bal.B4.loss, b2: x.bal.B2.loss, load: x.loadMW, mw: x.mw[k] };
    return { d: pick(this.day(d, after)), d0: pick(this.day(d, ov)), n: pick(nx && this.day(nx, after)), n0: pick(nx && this.day(nx, ov)) };
  }

  month(y, m, ov) {
    const end = iso(new Date(y, m, 0)), start = iso(new Date(y, m - 1, 0));
    if (!this.has(end) || !this.has(start)) return null;
    const rows = CHANNELS.filter(c => c.kind !== 'spare').map(c => {
      const a = this.val(start, c.key, ov), b = this.val(end, c.key, ov);
      return { ...c, start: a, end: b, mwh: this.diff(a, b) };
    });
    const by = Object.fromEntries(rows.map(r => [r.key, r.mwh || 0]));
    const sum = ks => ks.reduce((a, k) => a + (by[k] || 0), 0) / 1000;
    const bal = {};
    for (const [b, def] of Object.entries(BALANCES)) { const I = sum(def.imp), E = sum(def.exp); bal[b] = { I, E, lossMU: I - E, loss: I ? 100 * (I - E) / I : null }; }
    const te = sum(ICT.exp), ti = sum(ICT.imp);
    const days = new Date(y, m, 0).getDate();
    return { y, m, start, end, rows, bal, ict: { E: te, I: ti, lossMU: te - ti, loss: te ? 100 * (te - ti) / te : null }, loadMW: bal.SS.I * 1000 / (24 * days) };
  }

  // plain-language findings for a day
  insights(d) {
    const x = this.day(d); if (!x) return [];
    const n = this.norms(), out = [], l7 = this.loading7(d);
    const ss = x.bal.SS.loss;
    if (ss == null) out.push({ level: 'bad', text: 'Substation import is zero: readings may be copies of the previous day.' });
    else if (Math.abs(ss) < this.s.ignoreBelow) out.push({ level: 'good', text: `Substation loss ${ss.toFixed(2)} % (${x.bal.SS.lossMU.toFixed(3)} MU) is within the normal band; average is ${n.avgLoss.SS.toFixed(2)} %.` });
    else out.push({ level: Math.abs(ss) > this.s.alertAbove ? 'bad' : 'warn', text: `Substation loss ${ss.toFixed(2)} % is outside the band. ${this.explain(d)}` });
    if (l7.loadMW) {
      const ch = 100 * (x.loadMW - l7.loadMW) / l7.loadMW;
      const top = CHANNELS.filter(c => ['line', 'feeder', 'ictHV'].includes(c.kind) && l7.mw[c.key] > 5 && x.mw[c.key] != null)
        .map(c => ({ c, dmw: x.mw[c.key] - l7.mw[c.key] })).sort((a, b) => Math.abs(b.dmw) - Math.abs(a.dmw))[0];
      out.push({ level: Math.abs(ch) > 15 ? 'warn' : 'info', text: `Average loading ${x.loadMW.toFixed(0)} MW, ${ch >= 0 ? 'up' : 'down'} ${Math.abs(ch).toFixed(1)} % on the 7-day average${top ? `; largest change ${top.c.name} ${top.dmw >= 0 ? '+' : ''}${top.dmw.toFixed(0)} MW` : ''}.` });
    }
    x.ictPct.forEach((p, i) => { if (p > 80) out.push({ level: 'warn', text: `ICT-${i + 1} average loading ${x.ictMW[i].toFixed(0)} MW (${p.toFixed(0)} % of rating).` }); });
    for (const c of CHANNELS) {
      for (const f of this.checkReading(d, c.key)) if (f.level === 'bad' || f.code === 'twin') out.push({ level: f.level, text: `${c.name}: ${f.text}.`, key: c.key });
    }
    const miss = this.missingDates();
    if (miss.length) out.push({ level: 'bad', text: `${miss.length} date${miss.length > 1 ? 's' : ''} not entered: ${miss.slice(-5).map(fmtDate).join(', ')}.` });
    return out.slice(0, 9);
  }
  changeSet(d, changes, ov = {}) {
    const after = { ...ov, [d]: { ...(ov[d] || {}) } };
    for (const c of changes) after[d][c.k] = c.v;
    const nx = this.nextDate(d), out = { readings: changes.map(c => ({ ...c, name: CH[c.k].name, from: this.val(d, c.k, ov) })), days: [] };
    for (const day of [d, nx].filter(Boolean)) {
      const a = this.day(day, ov), b = this.day(day, after); if (!a && !b) continue;
      const rows = [];
      for (const c of changes) {
        rows.push({ lab: `${CH[c.k].name}`, u: 'MU', dp: 3, a: a && a.inc[c.k] / 1000, b: b && b.inc[c.k] / 1000 });
        rows.push({ lab: `${CH[c.k].bayName} average`, u: 'MW', dp: 0, a: a && a.mw[c.k], b: b && b.mw[c.k], ref: this.loading7(day).mw[c.k] });
      }
      for (const [k, lab] of [['SS', 'Substation'], ['B4', '400 kV bus'], ['B2', '220 kV bus']]) {
        rows.push({ lab: `${lab} loss`, u: '%', dp: 2, a: a?.bal[k].loss, b: b?.bal[k].loss, loss: true });
        rows.push({ lab: `${lab} loss`, u: 'MU', dp: 3, a: a?.bal[k].lossMU, b: b?.bal[k].lossMU });
      }
      rows.push({ lab: 'ICT loss', u: '%', dp: 2, a: a?.ict.loss, b: b?.ict.loss, loss: true });
      rows.push({ lab: 'Average loading', u: 'MW', dp: 0, a: a?.loadMW, b: b?.loadMW });
      [0, 1].forEach(i => rows.push({ lab: `ICT-${i + 1} loading`, u: 'MW', dp: 0, a: a?.ictMW[i], b: b?.ictMW[i] }));
      rows.forEach(r => { r.moved = r.a == null || r.b == null ? r.a !== r.b : Math.abs(r.b - r.a) >= (r.u === 'MW' ? 0.5 : r.u === '%' ? 0.005 : 0.0005); });
      out.days.push({ date: day, next: day !== d, rows });
    }
    return out;
  }

  explain(d) {
    const x = this.day(d), y = this.day(this.nextDate(d) || '');
    if (x && y && Math.abs(x.bal.B4.loss ?? 0) < 1 && Math.abs(x.bal.B2.loss ?? 0) >= 1) {
      const I = x.bal.B2.I + y.bal.B2.I, E = x.bal.B2.E + y.bal.B2.E;
      if (I > 0 && Math.abs(100 * (I - E) / I) < 1) return '400 kV side balances; the 220 kV side does not, and the two-day total is normal. Panels were read at different times – no reading needs changing.';
    }
    const bad = CHANNELS.map(c => ({ c, f: this.checkReading(d, c.key) })).filter(z => z.f.length);
    if (bad.length) return `Check ${bad.slice(0, 3).map(z => z.c.name).join(', ')}.`;
    return 'No single reading explains it. Check the log book for an outage or TBC transfer.';
  }
}

export function fmt(v, dp) {
  if (v == null || Number.isNaN(v)) return '–';
  const d = dp ?? (Math.abs(v) >= 1000 ? 0 : 2);
  return v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function round2(v, like) { return Number.isInteger(like) ? Math.round(v) : Math.round(v * 100) / 100; }

// typing patterns of a typed number
export function variants(x) {
  const txt = Number.isInteger(x) ? String(x) : String(+x.toFixed(2));
  const out = [];
  for (let i = 0; i < txt.length; i++) {
    if (!/\d/.test(txt[i])) continue;
    for (const g of '0123456789') if (g !== txt[i]) out.push({ kind: 'one digit wrong', t: txt.slice(0, i) + g + txt.slice(i + 1) });
    out.push({ kind: 'extra digit', t: txt.slice(0, i) + txt.slice(i + 1) });
    if (i + 1 < txt.length && /\d/.test(txt[i + 1]) && txt[i] !== txt[i + 1]) out.push({ kind: 'two digits interchanged', t: txt.slice(0, i) + txt[i + 1] + txt[i] + txt.slice(i + 2) });
  }
  for (let i = 0; i <= txt.length; i++) for (const g of '0123456789') out.push({ kind: 'digit missing', t: txt.slice(0, i) + g + txt.slice(i) });
  for (const f of [10, 100, 1000, 0.1, 0.01, 0.001]) out.push({ kind: 'decimal point shifted', t: String(+(x * f).toFixed(4)) });
  return out.map(o => ({ kind: o.kind, v: +o.t })).filter(o => Number.isFinite(o.v) && o.v >= 0);
}
