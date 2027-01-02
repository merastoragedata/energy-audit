// Energy audit engine: daily and monthly balances, average loading, checks and
// estimates. Pure functions over the readings; the same code runs on live and demo data.
import { CHANNELS, CH, BALANCES, ICT, SAME_ICT, BAYS } from './channels.js';
import { daily } from './assess.js';

export const LIM = { lo: 1.5, hi: 3 };
export const DEFAULTS = {
  rollover: 4294969, ssAvgLoss: 0.31, b4AvgLoss: 0.055, b2AvgLoss: 0.061,
  ignoreBelow: 1.5, alertAbove: 3, ictRatingMVA: 501, pf: 0.98, ratingA400: 1672, ratingA220: 737,
};
const DAY = 864e5;
const SSK = [...BALANCES.SS.imp, ...BALANCES.SS.exp];
export const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => iso(new Date(parse(s).getTime() + n * DAY));
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];   // fixed: some browsers write Sept
export const fmtDate = s => { const d = parse(s); return `${String(d.getDate()).padStart(2, '0')}-${MON3[d.getMonth()]}-${d.getFullYear()}`; };
/** A date and time as 20-Dec-2026 14:30 (local time), the portal's one date format. */
export const fmtDT = t => { const d = t instanceof Date ? t : new Date(t); if (isNaN(d)) return ''; const p = n => String(n).padStart(2, '0'); return `${p(d.getDate())}-${MON3[d.getMonth()]}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

export class Audit {
  constructor(rows, opts = {}) {
    this.s = { ...DEFAULTS, ...(opts.settings || {}) };
    LIM.lo = +this.s.ignoreBelow || 1.5; LIM.hi = Math.max(LIM.lo, +this.s.alertAbove || 3);
    this.intr = opts.interruptions || {};   // date -> { bay: {type, hours, ...} }
    this.byDate = new Map();
    for (const r of rows) {
      if (!this.byDate.has(r.date)) this.byDate.set(r.date, { first: r, all: [r] });
      else this.byDate.get(r.date).all.push(r);
    }
    this.dates = [...this.byDate.keys()].sort();
    this._norms = null;
    this.asmDay = daily(opts.assess);   // register -> date -> MWh assessed
    this.pickDups(opts.picks || {});
  }
  // A date with more than one row: use the row that fits the checks best. The sheet itself (MWh Data) always
  // reads the first row, so e.sheet keeps that one; the portal never writes anything here.
  pickDups(picks) {
    const typ = { SS: this.s.ssAvgLoss, B4: this.s.b4AvgLoss, B2: this.s.b2AvgLoss };
    for (const d of this.dates) {
      const e = this.byDate.get(d); e.sheet = e.all[0]; e.pick = null;
      if (e.all.length < 2) continue;
      const nx = this.nextDate(d);
      const score = r => { e.first = r; let sc = 0;
        for (const x of [d, nx]) { if (!x) continue; const y = this.day(x); if (!y) { sc += 5; continue; }
          for (const b of ['SS', 'B4', 'B2']) sc += y.bal[b].loss == null ? 3 : Math.min(20, Math.abs(y.bal[b].loss - typ[b])) * (b === 'SS' ? 2 : 1);
          for (const c of CHANNELS) if (y.inc[c.key] != null && y.inc[c.key] < 0) sc += 5; }      // a register running backwards
        CHANNELS.forEach(c => { if (c.kind !== 'spare' && r.vals[c.idx] == null) sc += 0.5; });  // blanks
        return sc; };
      const cands = e.all.map(r => ({ r, sc: score(r) }));
      let best = cands[0];
      const chosen = picks[d] && cands.find(c => c.r.row === +picks[d]);
      if (chosen) best = chosen;
      else for (const c of cands.slice(1)) if (c.sc < best.sc - 0.2) best = c;   // the first row unless another is clearly better
      e.first = best.r;
      e.pick = { row: best.r.row, sheetRow: e.sheet.row, how: chosen ? 'chosen' : best.r === e.sheet ? 'first' : 'better',
        cands: cands.map(c => ({ row: c.r.row, sc: c.sc })) };
    }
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
    if (x < 0 && prev > 3.5e6 && prev < this.s.rollover && cur < 1.5e6) x += this.s.rollover;   // a register past the rollover point never rolls over: a short reading is a typing error
    return x;
  }
  /** MWh assessed for a register after the reading of p, up to and with d: a day without a reading passes it on to the next reading. */
  asm(p, d, k) { const m = this.asmDay.get(k); if (!m) return 0; let s = 0; for (const [x, v] of m) if (x > p && x <= d) s += v; return s; }
  /** Final MWh between two readings: the reading difference plus the assessment. */
  net(p, d, k, ov) { const x = this.diff(this.val(p, k, ov), this.val(d, k, ov)); return x == null ? null : x + this.asm(p, d, k); }
  /** Runs fn as if these were the saved assessments. */
  trial(rows, fn) { const o = this.asmDay; this.asmDay = daily(rows); try { return fn(); } finally { this.asmDay = o; } }
  inc(d, k, ov) { const p = this.prevDate(d); return p ? this.net(p, d, k, ov) : null; }
  // one day: increments, balances, loading
  /** Average loading of the ICTs on MVA. The meters give MW only; s.pfIct gives each ICT's own power factor from its MW and MVAr in the register. */
  ictPct(mw) { return mw.map((m, i) => 100 * m / (this.s.ictRatingMVA * (this.s.pfIct ? this.s.pfIct(i) : this.s.pf))); }
  day(d, ov) {
    const p = this.prevDate(d);
    if (!p || !this.has(d) && !(ov && ov[d])) return null;
    const gap = Math.round((parse(d) - parse(p)) / DAY);
    const inc = {}, mw = {}, reg = {}, asm = {};
    for (const c of CHANNELS) {
      const g = this.diff(this.val(p, c.key, ov), this.val(d, c.key, ov)), z = this.asm(p, d, c.key), x = g == null ? null : g + z;
      reg[c.key] = g; asm[c.key] = z; inc[c.key] = x; mw[c.key] = x == null ? null : x / (24 * gap);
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
    const pct = () => this.ictPct(ictMW);   // worked out when read: the power factor comes from the register, which may load after the readings
    const ictN = [1, 2].map(n => { const hv = (inc[`H${n}E`] || 0) - (inc[`H${n}I`] || 0), lv = (inc[`L${n}I`] || 0) - (inc[`L${n}E`] || 0); return { hv, lv, loss: hv > 0 ? 100 * (hv - lv) / hv : null }; });
    // a register that is blank, runs backwards or gives more than 2500 MW on average is not a usable reading:
    // the day still shows its balance (so the checks can find the error) but is left out of every average
    const bad = new Set(CHANNELS.filter(c => c.kind !== 'spare' && (inc[c.key] == null || inc[c.key] < 0 || inc[c.key] / hours > 2500)).map(c => c.key));
    const full = !SSK.some(k => bad.has(k));
    return { date: d, prev: p, gap, inc, reg, asm, mw, bal, ict, ictN, loadMW, ictMW, get ictPct() { return pct(); }, exportMW: bal.SS.E * 1000 / hours, bad, full, okk: ks => !ks.some(k => bad.has(k)) };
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
    const good = days.filter(x => x.bal.SS.loss != null && Math.abs(x.bal.SS.loss) < this.s.ignoreBelow);
    // usual loss: the all-time average, energy-weighted (all loss MU ÷ all energy in) over every entered day whose
    // balance is believable (|loss| under 5 %); the settings are used only until there are readings
    const all = this.dates.map(d => this.day(d)).filter(Boolean), wavg = (get, fb) => { let l = 0, i = 0;
      for (const x of all) { const b = get(x); if (b && b.loss != null && Math.abs(b.loss) < 5 && b.I > 0) { l += b.lossMU; i += b.I; } }
      return i > 0 ? 100 * l / i : fb; };
    const avgLoss = { SS: wavg(x => x.bal.SS, this.s.ssAvgLoss), B4: wavg(x => x.bal.B4, this.s.b4AvgLoss), B2: wavg(x => x.bal.B2, this.s.b2AvgLoss), ICT: wavg(x => ({ loss: x.ict.loss, lossMU: x.ict.lossMU, I: x.ict.E }), null), days: all.length };
    const sh = (a, b) => median(good.map(x => (x.inc[a] > 500 && x.inc[b] > 500) ? x.inc[a] / (x.inc[a] + x.inc[b]) : null).filter(v => v && v > 0.3 && v < 0.7)) ?? 0.5;
    const share = { H1E: sh('H1E', 'H2E'), L1I: sh('L1I', 'L2I') }; share.H2E = 1 - share.H1E; share.L2I = 1 - share.L1I;
    return (this._norms = { typ, ratio, avgLoss, share, n: days.length });
  }
  loading7(d) {
    const out = [];
    let x = this.prevDate(d);
    while (x && out.length < 7) { const y = this.day(x); if (y && y.full && Math.abs(y.bal.SS.loss ?? 99) < 2) out.push(y); x = this.prevDate(x); }
    return { loadMW: avg(out.map(y => y.loadMW)), mw: Object.fromEntries(CHANNELS.map(c => [c.key, avg(out.map(y => y.mw[c.key]).filter(v => v != null))])) };
  }
  missingDates(until) {
    if (!this.dates.length) return [];
    // daily entry starts where the readings become daily: month-end opening readings at the start
    // of the sheet (e.g. 31-Jul, then 31-Aug, then 1-Sep onwards) are not followed by "missing" days
    let i0 = this.dates.findIndex(d => !this.byDate.get(d).first.hist); if (i0 < 0) return [];   // older register: not the form's to fill
    while (i0 < this.dates.length - 1 && (parse(this.dates[i0 + 1]) - parse(this.dates[i0])) / DAY > 15) i0++;
    const out = []; let d = this.dates[i0]; const end = until || iso(new Date(Date.now() - DAY));
    while (d <= end) { if (!this.has(d)) out.push(d); d = addDays(d, 1); }
    return out;
  }
  dupDates() { return this.dates.filter(d => this.byDate.get(d).all.length > 1); }
  intrOf(d, bay) { const x = (this.intr[d] || {})[bay]; return x && x.type && x.type !== 'No interruption' ? x : null; }

  // parallel elements of one reading for the same day, with the MU each implies for this register
  parallels(d, k, ov) {
    const n = this.norms(), c = CH[k], p = this.prevDate(d), out = [];
    if (!p) return out;
    const ictOut = ['H1E', 'H2E'].some(z => this.intrOf(d, CH[z].bay)) || ['L1I', 'L2I'].some(z => this.intrOf(d, CH[z].bay));
    const selfOut = this.intrOf(d, c.bay);
    const add = (key, rel, label, r, tolAbs, tolRel, blocked) => {
      const mu = this.net(p, d, key, ov);
      const outage = this.intrOf(d, CH[key].bay);
      const usable = !!r && mu != null && mu >= 300 && !blocked && !outage && !selfOut;
      out.push({ key, rel, label, mu, ratio: r, exp: mu != null && r ? mu * r : null, usable, tolAbs, tolRel,
        why: !r ? 'no steady ratio learned yet' : outage || selfOut ? 'outage recorded – not compared' : blocked ? 'an ICT has an outage – ICTs not compared' : mu == null ? 'not entered' : mu < 300 ? 'too little flow to compare' : '' });
    };
    const own = SAME_ICT[k];
    if (own) add(own, 'own', `Own ICT, ${own.startsWith('H') ? 'HV' : 'LV'} side`, n.ratio[k + '/' + own], 300, 0.05, false);
    const sameSide = { H1E: 'H2E', H2E: 'H1E', L1I: 'L2I', L2I: 'L1I' }[k];
    if (sameSide) add(sameSide, 'ict', `Other ICT, ${k.startsWith('H') ? 'HV to HV' : 'LV to LV'}`, n.share[k] / n.share[sameSide], 500, 0.08, ictOut);
    if (c.twin) add(c.twin, 'twin', 'Twin circuit', n.ratio[k + '/' + c.twin], 300, 0.05, false);
    return out;
  }

  // MSEDCL station-supply meter (kWh, cumulative). Checked on its own: it is not in any balance.
  auxCheck(d, ov) {
    const p = this.prevDate(d), v = this.val(d, 'AUX', ov), out = { checks: [], sugs: [], inc: null, typ: null };
    const incs = this.dates.slice(-121).map(x => { const q = this.prevDate(x); if (!q) return null; const a = this.raw(q, 'AUX'), b = this.raw(x, 'AUX'); const g = Math.round((parse(x) - parse(q)) / DAY); return a != null && b != null && b >= a ? (b - a) / g : null; }).filter(x => x != null && x < 5000);
    const typ = median(incs); out.typ = typ;
    if (v == null || !p) return out;
    const pv = this.val(p, 'AUX', ov); if (pv == null) return out;
    const gap = Math.round((parse(d) - parse(p)) / DAY), x = v - pv; out.inc = x;
    if (x < 0) out.checks.push({ level: 'bad', text: `Below the last reading (${fmt(pv)}) by ${fmt(-x)} kWh` });
    else if (typ && x > Math.max(4 * typ * gap, typ * gap + 600)) out.checks.push({ level: 'bad', text: `${fmt(x)} kWh in ${gap} day${gap > 1 ? 's' : ''}; normal is about ${fmt(typ * gap, 0)} kWh` });
    if (out.checks.length && typ) {
      const est = pv + typ * gap;
      variants(v).filter(z => z.v >= pv && Math.abs(z.v - est) < Math.max(150, typ * gap)).sort((a, b) => Math.abs(a.v - est) - Math.abs(b.v - est)).slice(0, 2)
        .forEach(z => out.sugs.push({ v: z.v, how: `Typing error (${z.kind}) – close to the normal ${fmt(typ, 0)} kWh/day`, exact: true }));
      out.sugs.push({ v: Math.round(est), how: `Previous reading + normal use ${fmt(typ, 0)} kWh/day` });
    }
    return out;
  }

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
    else if (t > 500 && x < 5 && !this.intrOf(d, c.bay) && !this.asm(p, d, k)) out.push({ level: 'warn', code: 'stuck', text: 'Same as previous reading, but this register normally moves' });
    // parallel elements, in order: own ICT other side, then other ICT same side (no cross-ICT check
    // if either ICT has an outage), then the twin circuit (skipped if either circuit has an outage)
    const z = this.asm(p, d, k), fin = x + z;   // compared on the final energy, as the others are
    for (const pe of this.parallels(d, k, ov)) {
      if (!pe.usable || pe.exp == null || x < 0) continue;
      const dev = fin - pe.exp;
      if (Math.abs(dev) > Math.max(pe.tolAbs, pe.tolRel * pe.exp)) out.push({ level: 'warn', code: 'twin', rel: pe.rel, text: `${pe.label}: ${CH[pe.key].name} gives ${(pe.exp / 1000).toFixed(3)} MU; this reading ${z ? 'with its assessment ' : ''}gives ${(fin / 1000).toFixed(3)} MU (${dev > 0 ? '+' : ''}${(dev / 1000).toFixed(3)})` });
    }
    const tw = out.filter(z => z.code === 'twin');
    if (tw.length >= 2) tw.forEach(z => { z.level = 'bad'; });
    return out;
  }

  // ---------- estimates, in order of evidence ----------
  estimates(d, k, ov = {}) {
    const n = this.norms(), c = CH[k], p = this.prevDate(d); if (!p) return [];
    const pv = this.val(p, k, ov); if (pv == null) return [];
    const gap = Math.round((parse(d) - parse(p)) / DAY), out = [];
    const self = this.intrOf(d, c.bay), zz = this.asm(p, d, k), pb = pv - zz;   // what the others imply is the final energy: the reading shows it less the assessment
    if (n.typ[k] < 50 / 1) out.push({ v: pv, how: 'Idle register: same as previous reading', rank: 1 });
    const ictP = SAME_ICT[k];
    if (ictP && n.ratio[k + '/' + ictP]) {
      const pi = this.net(p, d, ictP, ov);
      if (pi != null && pi > 0.3 * n.typ[ictP] * gap) out.push({ v: pb + pi * n.ratio[k + '/' + ictP], how: `Same day, same ICT: ${CH[ictP].name} × normal ratio ${n.ratio[k + '/' + ictP].toFixed(4)}`, rank: 2 });
    }
    const sameSide = { H1E: 'H2E', H2E: 'H1E', L1I: 'L2I', L2I: 'L1I' }[k];
    if (sameSide) {
      const anyIctOut = ['H1E', 'H2E', 'L1I', 'L2I'].some(z => this.intrOf(d, CH[z].bay));
      const oi = this.net(p, d, sameSide, ov), r = n.share[k] / n.share[sameSide];
      if (!anyIctOut && oi != null && oi > 0.3 * n.typ[sameSide] * gap) out.push({ v: pb + oi * r, how: `Same day, other ICT ${k.startsWith('H') ? 'HV to HV' : 'LV to LV'}: ${CH[sameSide].name} × normal sharing ${r.toFixed(3)} (both ICTs in service)`, rank: 2.2 });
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
        if (total > 0) out.push({ v: pb + total * sh, how: `${b === 'B4' ? '400 kV lines' : '220 kV feeders'} leave ${(total / 1000).toFixed(3)} MU for the ICTs (bus loss ${n.avgLoss[b].toFixed(2)} %); ICT-${no} share ${(100 * sh).toFixed(1)} %${sh === n.share[k] ? ' by normal duty' : ', other ICT out'}`, rank: 2.5 });
        // the same ICT seen from the other bus, through the ICT's own normal loss
        const pair = SAME_ICT[k], r = n.ratio[k + '/' + pair];
        if (pair && r) {
          const ob = b === 'B4' ? 'B2' : 'B4', od = BALANCES[ob], oa = n.avgLoss[ob] / 100, oKeys = ob === 'B4' ? ['H1E', 'H2E'] : ['L1I', 'L2I'];
          const oI = od.imp.filter(x => !oKeys.includes(x)).reduce((t, x) => t + inc(x), 0), oE = od.exp.filter(x => !oKeys.includes(x)).reduce((t, x) => t + inc(x), 0);
          const oTot = ob === 'B4' ? (1 - oa) * oI - oE : oE / (1 - oa) - oI, osh = sOut && !oOut ? 0 : oOut && !sOut ? 1 : n.share[pair];
          if (oTot > 0) out.push({ v: pb + oTot * osh * r, how: `Seen from the ${ob === 'B4' ? '400 kV' : '220 kV'} bus: ICT-${no} ${pair.startsWith('H') ? 'HV' : 'LV'} ${(oTot * osh / 1000).toFixed(3)} MU × normal ICT ratio ${r.toFixed(4)}`, rank: 2.7 });
        }
      }
    }
    if (c.twin && n.ratio[k + '/' + c.twin]) {
      const twinOut = this.intrOf(d, CH[c.twin].bay);
      const ti = this.net(p, d, c.twin, ov);
      if (!twinOut && !self && ti != null && ti > 0.15 * n.typ[c.twin] * gap) out.push({ v: pb + ti * n.ratio[k + '/' + c.twin], how: `Same day, twin ${CH[c.twin].name} × normal ratio ${n.ratio[k + '/' + c.twin].toFixed(4)} (both in service)`, rank: 3 });
    }
    const b = ['SS', 'B4', 'B2'].find(x => BALANCES[x].imp.includes(k) || BALANCES[x].exp.includes(k));
    if (b) {
      const dd = this.day(d, ov);
      if (dd) {
        const a = n.avgLoss[b] / 100, own = dd.inc[k] || 0, I = dd.bal[b].I * 1000, E = dd.bal[b].E * 1000;
        const need = BALANCES[b].imp.includes(k) ? E / (1 - a) - (I - own) : (1 - a) * I - (E - own);
        if (need >= 0) out.push({ v: pb + need, how: `Same-day ${BALANCES[b].label} balance at average loss ${n.avgLoss[b].toFixed(2)} %`, rank: 4 });
      }
    }
    if (self && n.typ[k] > 50) {
      const h = +self.hours || 0;
      out.push({ v: pb + n.typ[k] * gap * Math.max(0, 24 * gap - h) / (24 * gap), how: `Outage ${h} h recorded: normal flow for hours in service`, rank: 5 });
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
    return out.filter(o => !zz || o.v >= pv).sort((a, b) => a.rank - b.rank).map(o => ({ ...o, v: round2(o.v, pv) }));
  }

  // typing patterns of the typed value, matched to the best same-day estimate
  suggestions(d, k, ov = {}) {
    const typed = this.val(d, k, ov), ests = this.estimates(d, k, ov);
    const best = ests[0];
    const out = [];
    if (typed != null && best) {
      const p = this.prevDate(d), pv = this.val(p, k, ov), dd = this.diff(pv, best.v) || 0;
      // a slip of one key is accepted near the best estimate (6 % of the day's MU) when it also sits
      // between the day before and the day after, so the register never runs backwards
      const tol = Math.max(30, 0.06 * Math.abs(dd)), nx = this.nextDate(d), nv = nx ? this.val(nx, k, ov) : null;
      const fits = z => (pv == null || this.diff(pv, z.v) >= 0) && (nv == null || this.diff(z.v, nv) >= 0);
      const vs = variants(typed).filter(z => Math.abs(z.v - best.v) <= tol && Math.abs(z.v - typed) > 3 * tol && fits(z))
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
      const reg = this.diff(a, b), asm = this.asm(start, end, c.key);
      return { ...c, start: a, end: b, reg, asm, mwh: reg == null ? null : reg + asm };   // mwh is final: difference + assessment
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
    if (l7.loadMW && x.full) {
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
        if (c.k === 'AUX') continue;
        rows.push({ lab: `${CH[c.k].name}`, u: 'MU', dp: 3, a: a && a.inc[c.k] / 1000, b: b && b.inc[c.k] / 1000 });
        rows.push({ lab: `${CH[c.k].bayName} average`, u: 'MW', dp: 0, a: a && a.mw[c.k], b: b && b.mw[c.k], ref: this.loading7(day).mw[c.k] });
      }
      for (const [k, lab] of [['SS', 'Substation'], ['B4', '400 kV bus'], ['B2', '220 kV bus']]) {
        rows.push({ lab: `${lab} loss`, u: '%', dp: 2, a: a?.bal[k].loss, b: b?.bal[k].loss, loss: true });
        rows.push({ lab: `${lab} loss`, u: 'MU', dp: 3, a: a?.bal[k].lossMU, b: b?.bal[k].lossMU });
      }
      rows.push({ lab: 'ICT loss', u: '%', dp: 2, a: a?.ict.loss, b: b?.ict.loss, loss: true });
      [0, 1].forEach(i => rows.push({ lab: `ICT-${i + 1} own loss`, u: '%', dp: 2, a: a?.ictN[i].loss, b: b?.ictN[i].loss, loss: true }));
      rows.push({ lab: 'Average loading', u: 'MW', dp: 0, a: a?.loadMW, b: b?.loadMW });
      [0, 1].forEach(i => rows.push({ lab: `ICT-${i + 1} loading`, u: 'MW', dp: 0, a: a?.ictMW[i], b: b?.ictMW[i] }));
      rows.forEach(r => { r.moved = r.a == null || r.b == null ? r.a !== r.b : Math.abs(r.b - r.a) >= (r.u === 'MW' ? 0.5 : r.u === '%' ? 0.005 : 0.0005); });
      out.days.push({ date: day, next: day !== d, rows });
    }
    return out;
  }

  // ---------- settlement plan ----------
  // Walks the days in order. Where a balance is outside the band, it tries the flagged readings'
  // suggestions (typing errors first, then same-day evidence) and keeps the one that brings the day
  // and the next day closest to normal. Changes are carried forward. Nothing is saved: the operator
  // reviews each day and chooses.
  settlePlan(from, to) {
    const n = this.norms(), band = this.s.alertAbove, ign = this.s.ignoreBelow;
    const avgICT = median(this.dates.slice(-121).map(d => this.day(d)).filter(x => x && Math.abs(x.bal.SS.loss ?? 9) < ign).map(x => x.ict.loss).filter(v => v != null)) ?? 0.3;
    const ref = { SS: n.avgLoss.SS, B4: n.avgLoss.B4, B2: n.avgLoss.B2 };
    const devs = x => x ? ['SS', 'B4', 'B2'].map(b => Math.min(50, Math.abs((x.bal[b].loss ?? 50) - ref[b]))).concat(Math.min(50, Math.abs((x.ict.loss ?? 50) - avgICT))) : [0, 0, 0, 0];
    const cost = (d, ov) => { const nx = this.nextDate(d); return [...devs(this.day(d, ov)), ...devs(nx && this.day(nx, ov))].reduce((a, v) => a + v, 0); };
    const off = x => x && (['SS', 'B4', 'B2'].some(b => x.bal[b].loss == null || Math.abs(x.bal[b].loss) > band) || x.ict.loss == null || Math.abs(x.ict.loss) > band);
    const snap = x => x && { SS: x.bal.SS.loss, B4: x.bal.B4.loss, B2: x.bal.B2.loss, ICT: x.ict.loss, load: x.loadMW };
    const ov = {}, plan = [];
    for (const d of this.dates.filter(x => (!from || x >= from) && (!to || x <= to))) {
      const before = this.day(d, ov); if (!before || !off(before)) continue;
      const changes = [];
      for (let step = 0; step < 4; step++) {
        const x = this.day(d, ov); if (!off(x)) break;
        const base = cost(d, ov);
        const flagged = CHANNELS.filter(c => c.kind !== 'spare' && this.checkReading(d, c.key, ov).length);
        const pool = flagged.length ? flagged : CHANNELS.filter(c => c.kind !== 'spare');
        let best = null, bestExact = null;
        for (const c of pool) {
          if (changes.some(z => z.k === c.key)) continue;
          for (const sg of this.suggestions(d, c.key, ov)) {
            if (sg.rank >= 9) continue;
            const t = { ...ov, [d]: { ...(ov[d] || {}), [c.key]: sg.v } }, cc = cost(d, t);
            const cand = { k: c.key, v: sg.v, how: sg.how, rank: sg.rank, cost: cc };
            if (!best || cc < best.cost) best = cand;
            if (sg.exact && (!bestExact || cc < bestExact.cost)) bestExact = cand;
          }
        }
        // the operator's own digits with one slip corrected beat a derived value that settles only a little better
        if (bestExact && best && bestExact.cost <= best.cost + 0.5) best = bestExact;
        if (!best || best.cost > base - 0.3) break;
        changes.push({ k: best.k, name: CH[best.k].name, from: this.val(d, best.k, ov), v: best.v, how: best.how, rank: best.rank });
        ov[d] = { ...(ov[d] || {}), [best.k]: best.v };
      }
      const after = this.day(d, ov), nx = this.nextDate(d);
      const twoDay = !changes.length && this.explain(d).startsWith('400 kV side balances');
      plan.push({ date: d, next: nx, before: snap(before), after: snap(after), nextBefore: snap(nx && this.day(nx)), nextAfter: snap(nx && this.day(nx, ov)),
        changes, settled: !off(after), note: changes.length ? '' : twoDay ? this.explain(d) : `No reading change settles it. ${this.explain(d)}` });
    }
    return { plan, ov, band, ign };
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
  return v.toFixed(d);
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
