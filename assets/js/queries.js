// "Values to check": every value that does not fit, however it came in (portal, Google Form, sheet or an upload).
// One query for each wrong value, not one for every day it disturbs. Nothing is changed by this: a person decides.
import { addDays, fmtDate, variants } from './engine.js';
import { CHANNELS, CH } from './channels.js';

const HAIR = 1;   // MWh: a step back smaller than this is the meter's last digit, not a wrong reading
const num = v => String(+(+v).toFixed(2)), mu = v => (v / 1000).toFixed(2) + ' MU';
const hash = s => { let h = 5381; for (const c of s) h = (h * 33 ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };
/** The name a query is remembered by. The values are in it, so a changed value is asked again. */
export const qKey = q => q.key;
const key = (id, vals) => `okq.${id}.${hash(JSON.stringify(vals))}`;

/** The days whose reading breaks the climb of a register: what is left after the longest run that never falls. */
function breaks(pts) {
  const n = pts.length, len = Array(n).fill(1), from = Array(n).fill(-1); let end = 0;
  for (let i = 0; i < n; i++) { for (let j = 0; j < i; j++) if (pts[i].v >= pts[j].v - HAIR && len[j] + 1 >= len[i]) { len[i] = len[j] + 1; from[i] = j; } if (len[i] >= len[end]) end = i; }
  const keep = new Set(); for (let i = end; i >= 0; i = from[i]) keep.add(i);
  return keep;
}
const likely = (v, lo, hi) => { const s = [...new Set(variants(v).map(o => o.v).filter(x => x >= lo && x <= hi))]; return s.length === 1 ? s[0] : null; };

export function readingQueries(a, { days = 62, ok = {} } = {}) {
  const last = a.dates.at(-1); if (!last) return [];
  const from = addDays(last, 1 - days), span = a.dates.filter(d => d >= addDays(from, -10)), out = [], wrong = new Set();
  const put = q => { if (q.dates.some(d => d >= from) && !(q.key in ok)) out.push({ kind: 'reading', ...q }); };
  for (const c of CHANNELS) { if (c.kind === 'spare') continue;
    const k = c.key, pts = span.map(d => ({ d, v: a.val(d, k) })).filter(p => p.v != null), at = new Map(pts.map((p, i) => [p.d, i]));
    if (pts.some((p, i) => i && a.diff(pts[i - 1].v, p.v) < -HAIR || i && a.checkReading(p.d, k).some(f => f.code === 'high'))) {
      const keep = breaks(pts);
      for (let i = 0; i < pts.length; i++) { if (keep.has(i)) continue;
        let j = i; while (j + 1 < pts.length && !keep.has(j + 1)) j++;
        const g = pts.slice(i, j + 1), lo = pts[i - 1]?.v, hi = pts[j + 1]?.v; g.forEach(p => wrong.add(k + p.d));
        const fix = lo != null && hi != null ? g.map(p => likely(p.v, lo - 0.005, hi + 0.005)) : [];
        const must = lo != null && hi != null ? (num(lo) === num(hi) ? `it stood at ${num(lo)} before and after` : `it must lie between ${num(lo)} and ${num(hi)}`) : lo != null ? `the reading before is ${num(lo)}` : `the next reading is ${num(hi)}`;
        put({ k, lv: 'bad', dates: g.map(p => p.d), name: c.name, t: `${g.map(p => num(p.v)).join(', ')} ${g.length > 1 ? 'do' : 'does'} not fit: ${must}${fix.length && fix.every(x => x != null) ? `. Likely ${[...new Set(fix.map(num))].join(', ')}` : ''}.`, key: key(`r.${k}.${g[0].d}`, g.map(p => p.v)) });
        i = j; } }
    // far above its usual day, or an idle register that moved: asked only while no later reading confirms it
    const i = at.get(last);
    if (i > 0 && !wrong.has(k + last)) { const f = a.checkReading(last, k).find(x => x.code === 'high' || x.code === 'idle'); if (f) put({ k, lv: f.code === 'high' ? 'bad' : 'warn', dates: [last], name: c.name, t: `${num(pts[i].v)}: ${f.text}.`, key: key(`r.${k}.${last}`, [pts[i].v]) }); }
  }
  // stuck registers, and circuits or ICTs that should have carried alike: one query for the pair
  const pairs = new Map();   // pair -> its days that do not agree
  for (const d of span) { const p = a.prevDate(d); if (!p) continue;
    const bad = k => wrong.has(k + d) || wrong.has(k + p), vals = k => [a.val(p, k), a.val(d, k)], day = new Map();
    for (const c of CHANNELS) { if (c.kind === 'spare' || bad(c.key)) continue;
      const f = a.checkReading(d, c.key);
      if (f.some(x => x.code === 'stuck')) { put({ k: c.key, lv: 'warn', dates: [d], name: c.name, t: `${num(a.val(d, c.key))} is the same as the day before, though this register moves every day.`, key: key(`s.${c.key}.${d}`, vals(c.key)) }); continue; }
      if (!f.some(x => x.code === 'twin')) continue;
      for (const pe of a.parallels(d, c.key)) { if (!pe.usable || pe.exp == null || bad(pe.key)) continue;
        const dev = a.diff(...vals(c.key)) - pe.exp, over = Math.abs(dev) / Math.max(pe.tolAbs, pe.tolRel * pe.exp); if (over <= 1) continue;
        const ict = /^[HL][12]/.test(c.key), id = ict ? 'ICT' : [c.key, pe.key].sort().join('~'), was = day.get(id);
        if (!was || over > was.over) day.set(id, { d, p, c, pe, dev, over, lim: Math.max(pe.tolAbs, pe.tolRel * pe.exp) }); } }
    for (const [id, x] of day) pairs.set(id, [...(pairs.get(id) || []), x]); }
  for (const [id, L] of pairs) for (let i = 0; i < L.length; i++) { const x = L[i], y = L[i + 1], k = x.c.key, o = x.pe.key, net = (q, r) => a.diff(a.val(x.p, q), a.val(r, q));
    // too much one day and as much too little the next: the reading between the two days is off
    const both = y && y.p === x.d && Math.abs(net(k, y.d) - net(o, y.d) * x.pe.ratio) <= 1.5 * x.lim; if (both) i++;
    put({ k, lv: 'warn', dates: [x.d], name: x.c.name, t: `${mu(net(k, x.d))} against ${mu(net(o, x.d))} on ${CH[o].name}; they normally carry alike. ${both ? `The two days together agree, so one of the two readings of ${fmtDate(x.d)} is off or was taken at another hour.` : 'Check both readings, or enter the outage.'}`,
      key: key(`p.${id}.${x.d}`, [k, o].flatMap(q => [a.val(x.p, q), a.val(x.d, q)])) }); }
  return out.sort((x, y) => (x.lv === 'bad' ? 0 : 1) - (y.lv === 'bad' ? 0 : 1) || y.dates[0].localeCompare(x.dates[0]));
}

/** The electrical checks of the monthly maximum and minimum (maxload.js checks), for the last months that have entries. */
export function maxQueries(els, rows, checks, { months = 3, ok = {} } = {}) {
  const yms = [...new Set(rows.filter(r => !r.der && (r.MW != null || r.mnMW != null)).map(r => r.ym))].sort().reverse(), top = yms[0]; if (!top) return [];
  const [y, m] = top.split('-').map(Number), first = new Date(Date.UTC(y, m - months, 1)).toISOString().slice(0, 7), out = [], all = [];
  for (const ym of yms.filter(x => x >= first)) for (const e of els) { const r = rows.find(x => x.el === e.id && x.ym === ym); if (!r || r.der) continue;
    const cs = checks(e, r, ym).filter(c => c.lv !== 'info'), vals = [r.MW, r.A, r.MVAr, r.kV, r.mnMW, r.mnA, r.mnMVAr, r.mnKV];
    for (const c of cs) { const same = all.find(x => x.ym === ym && x.t === c.t); if (same) { same.els.push(e); same.vals.push(...vals); } else all.push({ ym, lv: c.lv, t: c.t, min: !!c.min, els: [e], vals: [...vals] }); } }
  // what concerns one element is one query with all its doubts
  const box = new Map(); for (const x of all) { const id = `${x.els.map(e => e.id).join('+')}.${x.ym}`, b = box.get(id); if (b) { b.ts.push(x); } else box.set(id, { ...x, ts: [x] }); }
  for (const [id, b] of box) { const k = key('m.' + id, [b.vals, b.ts.map(x => x.t)]); if (k in ok) continue;
    out.push({ kind: 'max', el: b.els[0].id, ym: b.ym, lv: b.ts.some(x => x.lv === 'bad') ? 'bad' : 'warn', name: b.els.map(e => e.short || e.name).join(', '), t: b.ts.map(x => x.t.replace(/\.?$/, '.')).join('\n'), min: b.ts.every(x => x.min), max: b.ts.every(x => !x.min), key: k }); }
  return out.sort((a, b) => (a.lv === 'bad' ? 0 : 1) - (b.lv === 'bad' ? 0 : 1) || b.ym.localeCompare(a.ym));
}
