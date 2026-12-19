// Report cards: one page per substation, bus, transformer and bay.
// The month day by day (energy in and out, average load, loss), the month's load-duration curve,
// and the whole history since the first reading, month by month.
import { S } from './state.js';
import { fmtDate, addDays, iso } from './engine.js';
import { BAYS } from './channels.js';
import { $, $$, esc, icon, toast } from './ui.js';
import { chart, spark, lossMeter } from './chart.js';
import { top, repSeg } from './app.js';
import { addExport } from './pageexport.js';
import { MAXEL } from './channels.js';
import { rating, loadPct, auditAvg, rowsOf, rowAt, mvaOf, checks, sev, trio } from './maxload.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ok = v => v != null && Number.isFinite(v);
const f = (v, dp = 2) => ok(v) ? v.toFixed(dp) : '–';
const avg = a => { const v = a.filter(ok); return v.length ? v.reduce((p, q) => p + q, 0) / v.length : null; };
const ymLabel = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const ymShift = (ym, k) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5) - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const ELM = Object.fromEntries(MAXEL.map(x => [x.id, x]));
const SQ3 = Math.sqrt(3);
// average loading on the rating, from the energy audit: ICT MW at pf against 501 MVA, a line's MW as amps against its rating
function avgPct(e, mw) {
  const el = ELM[e.id]; if (!el || !ok(mw)) return null;
  const R = rating(el), pf = S.audit?.s.pf || 0.98;
  return R.u === 'MVA' ? 100 * mw / pf / R.v : 100 * (mw * 1000 / (SQ3 * el.kv * pf)) / R.v;
}
// loading is not a loss: plain ink, amber above 80 % (green and red are kept for losses)
const pctCls = p => p > 80 ? 'warn' : 'ok';
const bayName = b => BAYS.find(x => x.bay === b)?.name || b;

// ---------- what each card measures ----------
export const ENT = [
  { id: 'ss', grp: 'Substation', name: 'Whole substation', sub: '400/220 kV R.S. Karjat', kind: 'bal', bal: 'SS', inL: 'Import', outL: 'Export', color: 'var(--a1)' },
  { id: 'b4', grp: 'Buses', name: '400 kV bus', sub: 'Lines and ICT HV', kind: 'bal', bal: 'B4', inL: 'Into bus', outL: 'Out of bus', color: 'var(--a2)' },
  { id: 'b2', grp: 'Buses', name: '220 kV bus', sub: 'Feeders and ICT LV', kind: 'bal', bal: 'B2', inL: 'Into bus', outL: 'Out of bus', color: 'var(--a3)' },
  { id: 'ict1', grp: 'Transformers', name: '501 MVA 400/220 kV ICT-1', sub: 'HV bay 403, LV bay 204', kind: 'ict', n: 1, inL: 'HV → LV (400 kV side)', outL: 'At 220 kV side', color: 'var(--a4)' },
  { id: 'ict2', grp: 'Transformers', name: '501 MVA 400/220 kV ICT-2', sub: 'HV bay 406, LV bay 203', kind: 'ict', n: 2, inL: 'HV → LV (400 kV side)', outL: 'At 220 kV side', color: 'var(--a4)' },
  ...['404', '407', '410', '413'].map(b => ({ id: b, grp: '400 kV lines', name: bayName(b), sub: `400 kV line · bay ${b}`, kind: 'bay', bay: b, inL: 'Import', outL: 'Export', color: 'var(--a1)' })),
  ...['205', '206', '209', '210', '211', '212'].map(b => ({ id: b, grp: '220 kV feeders', name: bayName(b), sub: `220 kV feeder · bay ${b}`, kind: 'bay', bay: b, inL: 'Import', outL: 'Export', color: 'var(--a3)' })),
];
const byId = Object.fromEntries(ENT.map(e => [e.id, e]));

/** One day of one card: energy in / out (MU), loss % (balances and ICTs), average MW, signed net MW for bays. */
export function metric(e, x) {
  if (!x) return null;
  const h = 24 * x.gap, I = k => x.inc[k] || 0;
  if (e.kind === 'bal') { const b = x.bal[e.bal]; return { inMU: b.I, outMU: b.E, loss: b.loss, lossMU: b.lossMU, mw: b.I * 1000 / h }; }
  if (e.kind === 'ict') {
    const hv = (I(`H${e.n}E`) - I(`H${e.n}I`)) / 1000, lv = (I(`L${e.n}I`) - I(`L${e.n}E`)) / 1000;
    return { inMU: hv, outMU: lv, loss: hv > 0.05 ? 100 * (hv - lv) / hv : null, lossMU: hv - lv, mw: hv * 1000 / h, pct: x.ictPct[e.n - 1] };
  }
  const im = I(e.bay + 'I') / 1000, ex = I(e.bay + 'E') / 1000, net = im - ex;
  return { inMU: im, outMU: ex, net, mw: Math.abs(net) * 1000 / h, smw: net * 1000 / h, intr: S.audit.intrOf(x.date, e.bay) };
}
const lossOK = l => ok(l) && Math.abs(l) < 5;

// every reading day, cached per audit
export function days() {
  const a = S.audit;
  if (a._cardDays) return a._cardDays;
  return (a._cardDays = a.dates.map(d => a.day(d)).filter(Boolean));
}
export function monthDays(ym) {
  const [y, m] = ym.split('-').map(Number), n = new Date(y, m, 0).getDate(), a = S.audit, out = [];
  for (let i = 1; i <= n; i++) { const d = `${ym}-${String(i).padStart(2, '0')}`; out.push({ d, x: a.has(d) ? a.day(d) : null }); }
  return out;
}
export function lifetime(e) {
  const g = new Map();
  for (const x of days()) { const k = x.date.slice(0, 7), m = metric(e, x); if (!m) continue; (g.get(k) || g.set(k, []).get(k)).push(m); }
  return [...g.entries()].map(([ym, ms]) => {
    const mw = ms.map(m => e.kind === 'bay' ? m.smw : m.mw).filter(ok), I = ms.reduce((a, m) => a + (m.inMU || 0), 0), O = ms.reduce((a, m) => a + (m.outMU || 0), 0);
    return { ym, n: ms.length, avg: avg(mw), lo: Math.min(...mw), hi: Math.max(...mw), I, O, loss: e.kind === 'bay' ? null : I > 0 ? 100 * (I - O) / I : null };
  });
}

// ---------- hub ----------
// each row of the hub is filled to the edge: tiles, then a panel that compares them
const bars = (items, unit, cls = () => '') => `<div class="hp-b">${items.map(({ name, v, w, href }) => `<a class="hpr" ${href ? `href="${href}"` : ''}><span class="hpn">${esc(name)}</span><span class="hpt"><i class="${cls(v)}" style="width:${Math.max(1, Math.min(100, w)).toFixed(1)}%"></i></span><b class="num">${ok(v) ? v.toFixed(unit === '%' ? 2 : unit === 'MU' ? 3 : 0) : '–'}<small> ${unit}</small></b></a>`).join('')}</div>`;
const lossC = v => !ok(v) ? '' : Math.abs(v) < 1 ? 'good' : Math.abs(v) < 2 ? 'warn' : 'bad';
const ROWS = [
  ['Substation and buses', ['ss', 'b4', 'b2'], (sum, ym) => { const ids = ['ss', 'b4', 'b2', 'ict1', 'ict2'], mx = Math.max(1, ...ids.map(i => Math.abs(sum[i].loss || 0)));
    return `<div class="card hp"><div class="t-n">Loss this month</div><div class="t-s">Under 1 % is normal</div>${bars(ids.map(i => ({ name: byId[i].name, v: sum[i].loss, w: 100 * Math.abs(sum[i].loss || 0) / mx, href: `#/card/${i}/${ym}` })), '%', lossC)}</div>`; }],
  ['Transformers', ['ict1', 'ict2'], (sum, ym) => { const t = (sum.ict1.I || 0) + (sum.ict2.I || 0) || 1;
    return `<div class="card hp span2"><div class="t-n">ICT-1 and ICT-2 together</div><div class="t-s">Share of the energy through the transformers · ${ymLabel(ym)}</div>
      <div class="share"><i style="width:${(100 * sum.ict1.I / t).toFixed(1)}%"></i><i style="width:${(100 * sum.ict2.I / t).toFixed(1)}%"></i></div>
      <div class="share-l"><span><b>ICT-1</b> ${f(100 * sum.ict1.I / t, 1)} % · ${f(sum.ict1.I, 3)} MU</span><span><b>ICT-2</b> ${f(100 * sum.ict2.I / t, 1)} % · ${f(sum.ict2.I, 3)} MU</span></div>
      <p class="small muted" style="margin:10px 0 0">Twin transformers in parallel share load almost equally. A split far from 50 : 50 on a normal month points to a meter or an outage.</p></div>`; }],
  ['400 kV lines', ['404', '407', '410', '413']],
  ['220 kV feeders', ['205', '206', '209', '210', '211', '212'], (sum, ym) => { const ids = ['205', '206', '209', '210', '211', '212'], v = ids.map(i => sum[i].O - sum[i].I), mx = Math.max(1, ...v.map(Math.abs)), tot = v.reduce((p, q) => p + q, 0);
    return `<div class="card hp span2"><div class="t-n">Where the 220 kV energy goes</div><div class="t-s">Net export of each feeder · ${f(tot, 3)} MU in all</div>${bars(ids.map((i, k) => ({ name: byId[i].name, v: v[k], w: 100 * Math.abs(v[k]) / mx, href: `#/card/${i}/${ym}` })), 'MU')}</div>`; }],
];
export function cardsPage(main, arg) {
  const a = S.audit, last = a.dates.at(-1);
  if (!last) { main.innerHTML = top('Report cards') + '<div class="card empty">No readings yet.</div>'; return; }
  const first = a.dates[0].slice(0, 7), lastYm = last.slice(0, 7);
  const ym = /^\d{4}-\d{2}$/.test(arg || '') && arg >= first && arg <= lastYm ? arg : lastYm;
  const end = ym === lastYm ? last : `${ym}-31`, recent = days().filter(x => x.date <= end).slice(-60);
  const months = []; for (let x = lastYm; x >= first; x = ymShift(x, -1)) months.push(x);
  const grp = [...new Set(ENT.map(e => e.grp))];
  // one pass over every card for the month: the strip at the top and the tiles share it
  const md = monthDays(ym), nDays = md.filter(o => o.x).length, upto = ym === lastYm ? +last.slice(8) : md.length;
  const sum = Object.fromEntries(ENT.map(e => {
    const ms = md.map(o => metric(e, o.x)).filter(Boolean), mw = avg(ms.map(m => m.mw)), I = ms.reduce((p, m) => p + m.inMU, 0), O = ms.reduce((p, m) => p + m.outMU, 0);
    const el = ELM[e.id], mr = el ? rowAt(el.id, ym) : null;
    return [e.id, { mw, I, O, loss: e.kind === 'bay' ? null : I > 0 ? 100 * (I - O) / I : null, ap: avgPct(e, mw), mr, pp: mr ? loadPct(el, mr) : null, ck: el && mr ? sev(checks(el, mr, ym)) : null }];
  }));
  const lossy = ENT.filter(e => e.kind !== 'bay' && ok(sum[e.id].loss)).sort((p, q) => Math.abs(sum[q.id].loss) - Math.abs(sum[p.id].loss))[0];
  const busy = ENT.filter(e => ok(sum[e.id].ap)).sort((p, q) => sum[q.id].ap - sum[p.id].ap)[0];
  const pkd = ENT.filter(e => ok(sum[e.id].pp)).sort((p, q) => sum[q.id].pp - sum[p.id].pp)[0];
  const nMax = ENT.filter(e => sum[e.id].mr).length, nFlag = ENT.filter(e => sum[e.id].ck === 'bad' || sum[e.id].ck === 'warn').length;
  const ss = sum.ss, lc = l => Math.abs(l) < 1 ? 'good' : Math.abs(l) < 2 ? 'warn' : 'bad';
  const strip = `<div class="hstrip">
    <a class="hs" href="#/entry"><span class="lab">Days entered</span><b class="num">${nDays}<small>/${upto}</small></b><span class="ft">${nDays < upto ? `${upto - nDays} day${upto - nDays > 1 ? 's' : ''} missing` : 'none missing'}</span></a>
    <a class="hs" href="#/card/ss/${ym}"><span class="lab">Substation loss</span><b class="num ${ok(ss.loss) ? lc(ss.loss) + '-t' : ''}">${f(ss.loss)}<small>%</small></b><span class="ft">${f(ss.I - ss.O, 3)} MU</span></a>
    ${lossy ? `<a class="hs" href="#/card/${lossy.id}/${ym}"><span class="lab">Highest loss</span><b>${esc(lossy.name)}</b><span class="ft">${f(sum[lossy.id].loss)} %</span></a>` : ''}
    ${busy ? `<a class="hs" href="#/card/${busy.id}/${ym}"><span class="lab">Most loaded on average</span><b>${esc(busy.name)}</b><span class="ft">${f(sum[busy.id].ap, 0)} % of rating</span></a>` : ''}
    <a class="hs" href="#/maxload/${ym}"><span class="lab">Maximum loading</span><b>${nMax ? (pkd ? esc(pkd.name) : `${nMax} entered`) : 'Not entered'}</b><span class="ft">${nMax ? `${pkd ? `peak ${f(sum[pkd.id].pp, 0)} % · ` : ''}${nFlag ? `${nFlag} to check` : 'checks clear'}` : `for ${ymLabel(ym)}`}</span></a>
  </div>`;
  main.innerHTML = top('Report cards', `Every bay, bus and transformer · ${ymLabel(ym)}${ym === lastYm ? ' so far' : ''}`,
    `<div class="row mpick"><a class="btn sm" ${ym > first ? `href="#/cards/${ymShift(ym, -1)}"` : 'aria-disabled="true"'} aria-label="Previous month">‹</a>
      <select id="hmon" aria-label="Month">${months.map(x => `<option value="${x}" ${x === ym ? 'selected' : ''}>${ymLabel(x)}</option>`).join('')}</select>
      <a class="btn sm" ${ym < lastYm ? `href="#/cards/${ymShift(ym, 1)}"` : 'aria-disabled="true"'} aria-label="Next month">›</a>
      <a class="btn sm" href="#/report/${ym}">${icon('report')}<span>Monthly audit</span></a></div>`) + repSeg('cards') +
    strip + ROWS.map(([title, ids, panel]) => `<section class="card rg"><header class="rg-h"><h2>${esc(title)}</h2></header>
      <div class="rg-l" role="list"><div class="rg-r rg-hd" aria-hidden="true"><span>Element</span><span>Average</span><span>Loading on rating · average and peak</span><span>Loss / flow</span><span>Energy, MU</span><span>Last 60 days</span></div>${ids.map(id => byId[id]).map(e => {
      const { mw, I, O, loss, ap, pp, ck } = sum[e.id], net = I - O;
      const sv = recent.map(x => { const m = metric(e, x); return m ? (e.kind === 'bay' ? m.smw : m.mw) : null; });
      return `<a class="rg-r" role="listitem" href="#/card/${e.id}/${ym}" style="--c:${e.color}">
        <span class="rg-n"><i></i><span><b>${esc(e.name)}</b><small>${esc(e.sub)}</small></span></span>
        <span class="rg-v"><b class="num">${f(mw, 0)}</b> <small>MW</small></span>
        <span class="rg-ld">${ok(ap) ? `<span class="tl-bar" title="Average loading on the rating${ok(pp) ? '; the mark is the month\'s maximum' : ''}"><i style="width:${Math.min(100, ap).toFixed(1)}%"></i>${ok(pp) ? `<u style="left:${Math.min(100, pp).toFixed(1)}%"></u>` : ''}</span>
          <span class="rg-lt"><b>${f(ap, 0)} %</b> avg${ok(pp) ? ` · <b class="${pctCls(pp)}-t">${f(pp, 0)} %</b> peak` : ''}${ck === 'bad' || ck === 'warn' ? ` <span class="status warn">check</span>` : ''}</span>` : '<span class="rg-lt muted">no rating</span>'}</span>
        <span class="rg-s">${loss != null ? `<span class="status ${Math.abs(loss) < 1 ? 'good' : Math.abs(loss) < 2 ? 'warn' : 'bad'}">${f(loss)} % loss</span>` : `<span class="status info">${net >= 0 ? 'net import' : 'net export'}</span>`}</span>
        <span class="rg-e num">${e.kind === 'bay' ? `${f(I, 3)} in<br>${f(O, 3)} out` : `${f(I, 3)} in<br>${f(O, 3)} out`}</span>
        <span class="rg-sp">${spark(sv, { color: e.color, h: 34 })}</span></a>`;
    }).join('')}</div>${panel ? `<div class="rg-x">${panel(sum, ym).replace(/class="card hp( span2)?"/, 'class="rg-p"')}</div>` : ''}</section>`).join('');
  $('#hmon').onchange = ev => { location.hash = '#/cards/' + ev.target.value; };
  addExport(main, { name: `Report-cards-${ym}`, footer: `Report cards · ${ymLabel(ym)} · 400 kV Karjat` });
}

// ---------- one card ----------
export function cardPage(main, arg) {
  const a = S.audit, last = a.dates.at(-1);
  const [id0, ym0] = String(arg || '').split('/');
  const e = byId[id0] || ENT[0];
  if (!last) { main.innerHTML = top(e.name) + '<div class="card empty">No readings yet.</div>'; return; }
  const first = a.dates[0].slice(0, 7), lastYm = last.slice(0, 7);
  const ym = /^\d{4}-\d{2}$/.test(ym0 || '') && ym0 >= first && ym0 <= lastYm ? ym0 : lastYm;
  const months = lifetime(e).map(r => r.ym).reverse();
  const sw = ENT.map(x => `<a class="chip ${x.id === e.id ? 'on' : ''}" href="#/card/${x.id}/${ym}" ${x.id === e.id ? 'aria-current="page"' : ''}>${esc(x.name)}</a>`).join('');
  const C0 = cardBody(e, ym);
  main.innerHTML = top(`${esc(e.name)}`, `${esc(e.grp)} · ${esc(e.sub)}`,
    `<div class="row mpick"><a class="btn sm" ${ym > first ? `href="#/card/${e.id}/${ymShift(ym, -1)}"` : 'aria-disabled="true"'} aria-label="Previous month">‹</a>
      <select id="mon" aria-label="Month">${months.map(x => `<option value="${x}" ${x === ym ? 'selected' : ''}>${ymLabel(x)}</option>`).join('')}</select>
      <a class="btn sm" ${ym < lastYm ? `href="#/card/${e.id}/${ymShift(ym, 1)}"` : 'aria-disabled="true"'} aria-label="Next month">›</a>
      <button class="btn sm" id="cprint">${icon('print')}<span>Print</span></button></div>`) + repSeg('cards') +
  `<nav class="chips swr" aria-label="Other report cards">${sw}</nav>
  <div id="rcprint"><div id="rcmain">${C0.html}</div>
  <section class="rc-more"><h3 class="rc-mh">${icon('cards')} The other elements · ${ymLabel(ym)}<span class="sp"></span><button class="btn ghost sm" id="rcall">Open all</button></h3>
    ${ENT.filter(x => x.id !== e.id).map(x => `<details class="rc-x" data-id="${x.id}" style="--c:${x.color}"><summary>${summaryOf(x, ym)}</summary><div class="rc-xb"></div></details>`).join('')}
  </section></div>`;
  C0.draw($('#rcmain'));
  $('#mon').onchange = ev => { location.hash = `#/card/${e.id}/${ev.target.value}`; };
  const fill = d => { const b = d.querySelector('.rc-xb'); if (b.dataset.done) return; const x = byId[d.dataset.id], c = cardBody(x, ym); b.innerHTML = c.html; c.draw(b); b.dataset.done = 1; };
  $$('.rc-x').forEach(d => d.addEventListener('toggle', () => { if (d.open) fill(d); }));
  $('#rcall').onclick = () => { const all = $$('.rc-x'), open = all.some(d => !d.open); all.forEach(d => { if (open) fill(d); d.open = open; }); $('#rcall').textContent = open ? 'Close all' : 'Open all'; };
  addExport(main, { name: () => `${e.name}-${ym}`, footer: `${e.name} · report card · ${ymLabel(ym)} · 400 kV Karjat`, el: () => $('#rcprint') });
  // Print: the page exactly as shown (with any opened elements), as an A4 portrait PDF
  $('#cprint').onclick = async () => {
    const b = $('#cprint'), lab = b.innerHTML; b.disabled = true; b.innerHTML = '<span>Preparing…</span>';
    try { const { printCopy } = await import('./pdf.js'); await printCopy($('#rcprint'), `${e.name.replace(/[^A-Za-z0-9]+/g, '-')}-${ym}`, `${e.name} · report card · ${ymLabel(ym)} · 400 kV Karjat`); }
    catch (err) { toast('Could not prepare the print: ' + err.message, 'bad', 6000); } finally { b.disabled = false; b.innerHTML = lab; }
  };
}

// the closed line for an element: its month at a glance
function summaryOf(e, ym) {
  const got = monthDays(ym).map(o => metric(e, o.x)).filter(Boolean), I = got.reduce((p, m) => p + m.inMU, 0), O = got.reduce((p, m) => p + m.outMU, 0);
  const mw = avg(got.map(m => m.mw)), loss = e.kind === 'bay' ? null : I > 0 ? 100 * (I - O) / I : null, el = ELM[e.id], r = el ? rowAt(el.id, ym) : null;
  return `<span class="rx-n"><i></i><b>${esc(e.name)}</b><small>${esc(e.grp)}</small></span>
    <span class="rx-v"><small>Average</small><b>${f(mw, 0)} MW</b></span>
    ${loss != null ? `<span class="rx-v"><small>Loss</small><b class="${lossC(loss)}-t">${f(loss)} %</b></span>` : `<span class="rx-v"><small>Net</small><b>${f(Math.abs(I - O), 3)} MU</b></span>`}
    ${el ? `<span class="rx-v rx-m"><small>Maximum</small><b>${r ? trio(el, r) : '–'}</b></span>` : '<span class="rx-v rx-m"></span>'}
    <span class="rx-c" aria-hidden="true">${icon('down')}</span>`;
}

/** One report card for one element and month: its HTML, and a draw step for its graphs (scoped to a root). */
function cardBody(e, ym) {
  const a = S.audit, last = a.dates.at(-1), first = a.dates[0].slice(0, 7), lastYm = last.slice(0, 7);
  const md = monthDays(ym), rows = md.map(o => ({ ...o, m: metric(e, o.x) })), got = rows.filter(r => r.m);
  const lt = lifetime(e), prevM = lt.find(r => r.ym === ymShift(ym, -1));
  const sumI = got.reduce((p, r) => p + r.m.inMU, 0), sumO = got.reduce((p, r) => p + r.m.outMU, 0);
  const isBay = e.kind === 'bay', lossM = isBay ? null : sumI > 0 ? 100 * (sumI - sumO) / sumI : null;
  const mwv = got.map(r => isBay ? r.m.smw : r.m.mw), mwAvg = avg(got.map(r => r.m.mw)), sAvg = avg(mwv);
  const pk = got.reduce((p, r) => !p || r.m.mw > p.m.mw ? r : p, null), lo = got.reduce((p, r) => !p || r.m.mw < p.m.mw ? r : p, null);
  const ch = prevM && ok(prevM.avg) && Math.abs(prevM.avg) > 1 ? 100 * (sAvg - prevM.avg) / Math.abs(prevM.avg) : null;
  const usual = e.kind === 'bal' ? a.norms().avgLoss[e.bal] : null;
  const hiLoss = isBay ? [] : got.filter(r => ok(r.m.loss) && Math.abs(r.m.loss) >= 1);
  const outs = isBay ? got.filter(r => r.m.intr) : [];
  const ld = isBay ? (sumI >= sumO ? 'net import into the substation' : 'net export from the substation') : '';
  const say = [
    `${ymLabel(ym)}: ${got.length} of ${md.length} days entered.`,
    `Average load ${f(mwAvg, 0)} MW${ch != null ? `, ${Math.abs(ch).toFixed(1)} % ${ch >= 0 ? 'above' : 'below'} ${ymLabel(ymShift(ym, -1))}` : ''}.`,
    pk ? `Highest ${f(pk.m.mw, 0)} MW on ${fmtDate(pk.d)}, lowest ${f(lo.m.mw, 0)} MW on ${fmtDate(lo.d)}.` : '',
    !isBay && ok(lossM) ? `Loss for the month ${f(lossM)} % (${f(sumI - sumO, 3)} MU)${usual != null ? `, usual ${f(usual)} %` : ''}; ${hiLoss.length ? `${hiLoss.length} day${hiLoss.length > 1 ? 's' : ''} at 1 % or more.` : 'every day under 1 %.'}` : '',
    (() => { const su = got.filter(r => new Date(r.d + 'T00:00').getDay() === 0), wk = got.filter(r => new Date(r.d + 'T00:00').getDay() !== 0);
      const a1 = avg(su.map(r => r.m.mw)), a2 = avg(wk.map(r => r.m.mw));
      return su.length && wk.length && ok(a1) && ok(a2) && a2 > 1 && Math.abs(a1 - a2) / a2 > 0.03 ? `Sundays averaged ${f(a1, 0)} MW against ${f(a2, 0)} MW on other days.` : ''; })(),
    isBay ? `${f(sumI, 3)} MU in and ${f(sumO, 3)} MU out: ${ld}.${outs.length ? ` Interruptions on ${outs.length} day${outs.length > 1 ? 's' : ''}.` : ''}` : '',
  ].filter(Boolean).join(' ');
  const k = (lab, v, unit, foot = '', cls = '') => `<div class="ck ${cls}"><span class="lab">${lab}</span><b class="num">${v}<small>${unit}</small></b>${foot ? `<span class="ft">${foot}</span>` : ''}</div>`;
  const html = `<article class="rcard" style="--c:${e.color}">
    <header class="rc-hd"><div><div class="eyebrow">Report card · ${ymLabel(ym)}</div><h2>${esc(e.name)}</h2><div class="muted">${esc(e.sub)}</div></div>
      ${!isBay ? `<div class="rc-loss">${lossMeter(lossM, { usual, label: e.name + ' loss' })}</div>` : ''}</header>
    <p class="rc-say">${esc(say)}</p>
    <div class="ckpis">
      ${k(esc(e.inL), f(sumI, 3), 'MU')}
      ${k(esc(e.outL), f(sumO, 3), 'MU')}
      ${isBay ? k('Net', f(Math.abs(sumI - sumO), 3), 'MU', sumI >= sumO ? 'into the substation' : 'out of the substation') : k('Loss', f(lossM), '%', `${f(sumI - sumO, 3)} MU`, ok(lossM) ? (Math.abs(lossM) < 1 ? 'good' : Math.abs(lossM) < 2 ? 'warn' : 'bad') : '')}
      ${k('Average load', f(mwAvg, 0), 'MW', ch != null ? `${ch >= 0 ? '▲' : '▼'} ${Math.abs(ch).toFixed(1)} % on last month` : '')}
      ${k('Highest day', pk ? f(pk.m.mw, 0) : '–', 'MW', pk ? fmtDate(pk.d) : '')}
      ${k('Lowest day', lo ? f(lo.m.mw, 0) : '–', 'MW', lo ? fmtDate(lo.d) : '')}
      ${ELM[e.id] ? k('Average loading', f(avgPct(e, mwAvg), 0), '%', `of ${rating(ELM[e.id]).v} ${rating(ELM[e.id]).u}`) : k('Days entered', got.length, `/${md.length}`)}
    </div>
    <section class="card"><h3>${icon('report')} Average load, day by day · ${ymLabel(ym)}<span class="sp"></span><span class="muted small">tap a day to open its readings</span></h3><div class="c-cm"></div></section>
    <div class="grid g21">
      <section class="card"><h3>${icon('cal')} Daily table</h3><div class="scroll tblw">${table(e, rows)}</div></section>
      <section class="card"><h3>${icon('bolt')} Load duration · ${ymLabel(ym)}</h3><div class="c-dur"></div><p class="small muted">Days sorted from the highest average load to the lowest. A flat curve means a steady load; a steep end shows a few light days.</p></section>
    </div>
    ${ELM[e.id] ? maxSection(e, ym, mwAvg) : ''}
    <section class="card"><h3>${icon('clock')} Since the first reading · ${ymLabel(first)} to ${ymLabel(lastYm)}<span class="sp"></span><span class="muted small">monthly average, with the range of daily averages</span></h3><div class="c-life"></div></section>
  </article>`;
  const draw = root => {
    const q = c => root.querySelector(c);
    const labs = md.map(o => String(+o.d.slice(8))), tips = md.map(o => fmtDate(o.d));
    const pick = i => { if (md[i]) location.hash = '#/entry/' + md[i].d; };
    const mv = rows.map(r => r.m ? (isBay ? r.m.smw : r.m.mw) : null);
    if (isBay) chart(q('.c-cm'), { label: 'Average MW per day', labels: labs, tipLabels: tips, h: 280, pick, unit: 'MW', fmt: v => v.toFixed(0),
      series: [{ name: 'Average MW (+ import, − export)', values: mv, color: e.color, type: 'bar', colorOf: v => v >= 0 ? 'var(--a1)' : 'var(--a3)', fmt: v => `${Math.abs(v).toFixed(1)} MW ${v >= 0 ? 'import' : 'export'}` }],
      ref: ok(sAvg) ? [{ v: sAvg, label: `month avg ${Math.abs(sAvg).toFixed(0)} MW` }] : [],
      tipExtra: i => rows[i].m ? `<div class="small muted">${f(rows[i].m.inMU, 3)} in · ${f(rows[i].m.outMU, 3)} out MU${rows[i].m.intr ? ` · ${esc(rows[i].m.intr.type)}` : ''}</div>` : '<div class="small muted">not entered</div>' });
    else chart(q('.c-cm'), { label: 'Average MW per day', labels: labs, tipLabels: tips, h: 280, pick, unit: 'MW', fmt: v => v.toFixed(0),
      series: [{ name: 'Average MW', values: mv, color: e.color, type: 'bar', fmt: v => v.toFixed(0) + ' MW' }],
      ref: ok(mwAvg) ? [{ v: mwAvg, label: `month avg ${mwAvg.toFixed(0)} MW` }] : [],
      tipExtra: i => rows[i].m ? `<div class="small muted">${f(rows[i].m.inMU, 3)} → ${f(rows[i].m.outMU, 3)} MU</div>` : '<div class="small muted">not entered</div>' });
    const dur = got.map(r => r.m.mw).sort((p, q2) => q2 - p);
    chart(q('.c-dur'), { label: 'Load duration', labels: dur.map((_, i) => String(i + 1)), tipLabels: dur.map((_, i) => `${i + 1} of ${dur.length} days at or above`), h: 220, unit: 'MW', fmt: v => v.toFixed(0),
      series: [{ name: 'Average MW', values: dur, color: e.color, type: 'area', fmt: v => v.toFixed(0) + ' MW' }] });
    const ll = lt.map(r => `${MON[+r.ym.slice(5) - 1]} ${r.ym.slice(2, 4)}`), lsel = lt.findIndex(r => r.ym === ym), lpick = i => { location.hash = `#/card/${e.id}/${lt[i].ym}`; };
    chart(q('.c-life'), { label: 'Monthly average load since the first reading', labels: ll, tipLabels: lt.map(r => `${ymLabel(r.ym)} · ${r.n} days`), h: 260, sel: lsel, pick: lpick, unit: 'MW', fmt: v => v.toFixed(0),
      series: [{ name: 'Range of daily averages', type: 'range', lo: lt.map(r => r.lo), hi: lt.map(r => r.hi), color: e.color, fmt: v => v.toFixed(0) },
        { name: 'Monthly average', values: lt.map(r => r.avg), color: e.color, type: 'line', dots: true, fmt: v => v.toFixed(0) + ' MW' }] });
    if (ELM[e.id]) maxCharts(e, ym, root);
  };
  return { html, draw };
}

// ---------- maximum loading, from the register, set against this card's energy ----------
function maxSection(e, ym, mwAvg) {
  const el = ELM[e.id], r = rowAt(el.id, ym), R = rating(el), au = auditAvg(el, ym), rows = rowsOf(el.id);
  const link = `<a class="btn sm" href="#/maxload/el/${el.id}">${icon('gauge')}<span>Maximum loading page</span></a>`;
  if (!r && !rows.length) return `<section class="card"><h3>${icon('gauge')} Maximum loading · ${ymLabel(ym)}<span class="sp"></span>${link}</h3><p class="muted">Nothing in the maximum loading register for ${esc(e.name)} yet.</p></section>`;
  const p = r ? loadPct(el, r) : null, lf = r && au && ok(r.MW) && r.MW > 0 ? 100 * au.mw / r.MW : null, cs = r ? checks(el, r, ym) : [];
  const k = (lab, v, unit, foot = '', cls = '') => `<div class="ck ${cls}"><span class="lab">${lab}</span><b class="num">${v}<small>${unit}</small></b>${foot ? `<span class="ft">${foot}</span>` : ''}</div>`;
  return `<section class="card mlsec"><h3>${icon('gauge')} Maximum loading · ${ymLabel(ym)}<span class="sp"></span>${link}</h3>
    ${r ? `<div class="ckpis">
      <div class="ck"><span class="lab">Maximum · Amp / MW / % loading</span><b class="num tri">${trio(el, r)}</b><span class="ft">${f(mvaOf(r), 0)} MVA · ${f(r.MVAr, 1)} MVAr · ${f(r.kV, 0)} kV</span></div>
      ${k('When', r.date ? fmtDate(r.date) : '–', '', esc(r.time || ''))}
      ${k('Average, energy audit', f(au?.mw ?? mwAvg, 0), 'MW', `${f(avgPct(e, au?.mw ?? mwAvg), 0)} % of rating`, 'c-avg')}
      ${k('Load factor', f(lf, 0), '%', 'average ÷ maximum MW')}
    </div>
    ${cs.length ? `<div class="mlcks">${cs.map(c => `<div class="mlck ${c.lv}">${esc(c.t)}</div>`).join('')}</div>` : '<p class="small muted" style="margin:10px 2px 0">The maximum agrees with the energy audit: no checks raised.</p>'}`
    : `<p class="muted">${ymLabel(ym)} is not in the register yet.</p>`}
    ${rows.length > 1 ? '<div class="c-ml" style="margin-top:10px"></div>' : ''}</section>`;
}
function maxCharts(e, ym, root = document) {
  const el = ELM[e.id], rows = rowsOf(el.id).slice(-24), box = root.querySelector('.c-ml');
  if (!box || rows.length < 2) return;
  const sel = rows.findIndex(r => r.ym === ym);
  chart(box, { label: 'Maximum against the average load', labels: rows.map(r => `${MON[+r.ym.slice(5) - 1]} ${r.ym.slice(2, 4)}`), tipLabels: rows.map(r => ymLabel(r.ym)), h: 220, unit: '%', fmt: v => v.toFixed(0), sel,
    pick: i => { location.hash = `#/card/${e.id}/${rows[i].ym}`; }, ref: [{ v: 80, label: '80 %' }],
    series: [{ name: 'Maximum, % of rating', values: rows.map(r => loadPct(el, r)), color: 'var(--a2)', type: 'bar', role: 'max', colorOf: v => v > 80 ? 'var(--warn)' : 'var(--a2)', fmt: v => v.toFixed(0) + ' %' },
      { name: 'Average, % of rating', values: rows.map(r => { const a = auditAvg(el, r.ym); return a ? avgPct(e, a.mw) : null; }), color: 'var(--amber)', type: 'line', role: 'avg', dots: true, fmt: v => v.toFixed(0) + ' %' }] });
}

function table(e, rows) {
  const isBay = e.kind === 'bay', last = S.audit.dates.at(-1);
  const got = rows.filter(r => r.m), mx = Math.max(1, ...got.map(r => r.m.mw || 0));
  let tI = 0, tO = 0; got.forEach(r => { tI += r.m.inMU; tO += r.m.outMU; });
  const wd = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short' });
  const lossCls = l => Math.abs(l) < 1 ? 'good' : Math.abs(l) < 2 ? 'warn' : 'bad';
  // newest day first; days after the last entry are left out
  const body = rows.filter(r => r.d <= last).reverse().map(r => {
    const dc = `<td class="dt"><a href="#/entry/${r.d}"><b>${+r.d.slice(8)}</b> <span>${MON[+r.d.slice(5, 7) - 1]}</span></a><small>${wd(r.d)}</small></td>`;
    if (!r.m) return `<tr class="miss">${dc}<td colspan="4"><span class="status bad">not entered</span></td></tr>`;
    const lc = isBay ? `<td class="r num"><span class="net ${r.m.net >= 0 ? 'in' : 'out'}">${r.m.net >= 0 ? '+' : '−'}${f(Math.abs(r.m.net), 3)}</span>${r.m.intr ? `<small class="nt">${esc(r.m.intr.type)}</small>` : ''}</td>`
      : `<td class="r">${ok(r.m.loss) ? `<span class="lp ${lossCls(r.m.loss)}">${f(r.m.loss)} %</span>` : '–'}</td>`;
    return `<tr>${dc}<td class="r num">${f(r.m.inMU, 3)}</td><td class="r num">${f(r.m.outMU, 3)}</td>
      <td class="r num mwc"><i style="width:${(100 * (r.m.mw || 0) / mx).toFixed(1)}%"></i><span>${f(r.m.mw, 0)}</span></td>${lc}</tr>`;
  }).join('');
  const tl = isBay ? `${tI - tO >= 0 ? '+' : '−'}${f(Math.abs(tI - tO), 3)}` : tI > 0 ? `<span class="lp ${lossCls(100 * (tI - tO) / tI)}">${f(100 * (tI - tO) / tI)} %</span>` : '–';
  return `<table class="tbl ct"><thead><tr><th>Date</th><th class="r">${isBay ? 'Import' : 'In'}<small>MU</small></th><th class="r">${isBay ? 'Export' : 'Out'}<small>MU</small></th><th class="r">Avg load<small>MW</small></th><th class="r">${isBay ? 'Net' : 'Loss'}<small>${isBay ? 'MU' : '%'}</small></th></tr>
    <tr class="tot"><th>Month · ${got.length} days</th><th class="r num">${f(tI, 3)}</th><th class="r num">${f(tO, 3)}</th><th class="r num">${f(avg(got.map(r => r.m.mw)), 0)}</th><th class="r num">${tl}</th></tr></thead>
    <tbody>${body}</tbody></table>`;
}
