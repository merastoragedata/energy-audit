// Report cards: one page per substation, bus, transformer and bay.
// The month day by day (energy in and out, average load, loss), the month's load-duration curve,
// and the whole history since the first reading, month by month.
import { S } from './state.js';
import { fmtDate, addDays, iso } from './engine.js';
import { BAYS } from './channels.js';
import { $, $$, esc, icon } from './ui.js';
import { chart, spark, lossMeter } from './chart.js';
import { top } from './app.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ok = v => v != null && Number.isFinite(v);
const f = (v, dp = 2) => ok(v) ? v.toFixed(dp) : '–';
const avg = a => { const v = a.filter(ok); return v.length ? v.reduce((p, q) => p + q, 0) / v.length : null; };
const ymLabel = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const ymShift = (ym, k) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5) - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const bayName = b => BAYS.find(x => x.bay === b)?.name || b;

// ---------- what each card measures ----------
export const ENT = [
  { id: 'ss', grp: 'Substation', name: 'Whole substation', sub: '400/220 kV R.S. Karjat', kind: 'bal', bal: 'SS', inL: 'Import', outL: 'Export', color: 'var(--a1)' },
  { id: 'b4', grp: 'Buses', name: '400 kV bus', sub: 'Lines and ICT HV', kind: 'bal', bal: 'B4', inL: 'Into bus', outL: 'Out of bus', color: 'var(--a2)' },
  { id: 'b2', grp: 'Buses', name: '220 kV bus', sub: 'Feeders and ICT LV', kind: 'bal', bal: 'B2', inL: 'Into bus', outL: 'Out of bus', color: 'var(--a3)' },
  { id: 'ict1', grp: 'Transformers', name: 'ICT-1', sub: '501 MVA 400/220 kV · HV bay 403, LV bay 204', kind: 'ict', n: 1, inL: 'HV → LV (400 kV side)', outL: 'At 220 kV side', color: 'var(--a4)' },
  { id: 'ict2', grp: 'Transformers', name: 'ICT-2', sub: '501 MVA 400/220 kV · HV bay 406, LV bay 203', kind: 'ict', n: 2, inL: 'HV → LV (400 kV side)', outL: 'At 220 kV side', color: 'var(--a4)' },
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
export function cardsPage(main, arg) {
  const a = S.audit, last = a.dates.at(-1);
  if (!last) { main.innerHTML = top('Report cards') + '<div class="card empty">No readings yet.</div>'; return; }
  const first = a.dates[0].slice(0, 7), lastYm = last.slice(0, 7);
  const ym = /^\d{4}-\d{2}$/.test(arg || '') && arg >= first && arg <= lastYm ? arg : lastYm;
  const end = ym === lastYm ? last : `${ym}-31`, recent = days().filter(x => x.date <= end).slice(-60);
  const months = []; for (let x = lastYm; x >= first; x = ymShift(x, -1)) months.push(x);
  const grp = [...new Set(ENT.map(e => e.grp))];
  main.innerHTML = top('Report cards', `Every bay, bus and transformer · ${ymLabel(ym)}${ym === lastYm ? ' so far' : ''}`,
    `<div class="row mpick"><a class="btn sm" ${ym > first ? `href="#/cards/${ymShift(ym, -1)}"` : 'aria-disabled="true"'} aria-label="Previous month">‹</a>
      <select id="hmon" aria-label="Month">${months.map(x => `<option value="${x}" ${x === ym ? 'selected' : ''}>${ymLabel(x)}</option>`).join('')}</select>
      <a class="btn sm" ${ym < lastYm ? `href="#/cards/${ymShift(ym, 1)}"` : 'aria-disabled="true"'} aria-label="Next month">›</a>
      <a class="btn sm" href="#/report/${ym}">${icon('report')}<span>Monthly audit</span></a></div>`) +
    grp.map(g => `<section class="hub-g"><h2 class="hub-h">${esc(g)}</h2><div class="hub">${ENT.filter(e => e.grp === g).map(e => {
      const ms = monthDays(ym).map(o => metric(e, o.x)).filter(Boolean), mw = avg(ms.map(m => m.mw)), I = ms.reduce((p, m) => p + m.inMU, 0), O = ms.reduce((p, m) => p + m.outMU, 0);
      const loss = e.kind === 'bay' ? null : I > 0 ? 100 * (I - O) / I : null, net = I - O;
      const sv = recent.map(x => { const m = metric(e, x); return m ? (e.kind === 'bay' ? m.smw : m.mw) : null; });
      return `<a class="card tile" href="#/card/${e.id}/${ym}" style="--c:${e.color}"><div class="t-n">${esc(e.name)}</div><div class="t-s">${esc(e.sub)}</div>
        <div class="t-v"><b class="num">${f(mw, 0)}</b><small>MW avg</small>${loss != null ? `<span class="status ${Math.abs(loss) < 1 ? 'good' : Math.abs(loss) < 2 ? 'warn' : 'bad'}">${f(loss)} %</span>` : `<span class="status info">${net >= 0 ? 'net import' : 'net export'}</span>`}</div>
        ${spark(sv, { color: e.color, h: 36 })}<div class="t-f small muted">${e.kind === 'bay' ? `${f(I, 3)} in · ${f(O, 3)} out MU` : `${f(I, 3)} → ${f(O, 3)} MU`}</div></a>`;
    }).join('')}</div></section>`).join('');
  $('#hmon').onchange = ev => { location.hash = '#/cards/' + ev.target.value; };
}

// ---------- one card ----------
export function cardPage(main, arg) {
  const a = S.audit, last = a.dates.at(-1);
  const [id0, ym0] = String(arg || '').split('/');
  const e = byId[id0] || ENT[0];
  if (!last) { main.innerHTML = top(e.name) + '<div class="card empty">No readings yet.</div>'; return; }
  const first = a.dates[0].slice(0, 7), lastYm = last.slice(0, 7);
  const ym = /^\d{4}-\d{2}$/.test(ym0 || '') && ym0 >= first && ym0 <= lastYm ? ym0 : lastYm;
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
    isBay ? `${f(sumI, 3)} MU in and ${f(sumO, 3)} MU out: ${ld}.${outs.length ? ` Interruptions on ${outs.length} day${outs.length > 1 ? 's' : ''}.` : ''}` : '',
  ].filter(Boolean).join(' ');
  const sw = ENT.map(x => `<a class="chip ${x.id === e.id ? 'on' : ''}" href="#/card/${x.id}/${ym}" ${x.id === e.id ? 'aria-current="page"' : ''}>${esc(x.name)}</a>`).join('');
  const months = lt.map(r => r.ym).reverse();
  const k = (lab, v, unit, foot = '', cls = '') => `<div class="ck ${cls}"><span class="lab">${lab}</span><b class="num">${v}<small>${unit}</small></b>${foot ? `<span class="ft">${foot}</span>` : ''}</div>`;
  main.innerHTML = top(`${esc(e.name)}`, `${esc(e.grp)} · ${esc(e.sub)}`,
    `<div class="row mpick"><a class="btn sm" ${ym > first ? `href="#/card/${e.id}/${ymShift(ym, -1)}"` : 'aria-disabled="true"'} aria-label="Previous month">‹</a>
      <select id="mon" aria-label="Month">${months.map(x => `<option value="${x}" ${x === ym ? 'selected' : ''}>${ymLabel(x)}</option>`).join('')}</select>
      <a class="btn sm" ${ym < lastYm ? `href="#/card/${e.id}/${ymShift(ym, 1)}"` : 'aria-disabled="true"'} aria-label="Next month">›</a>
      <button class="btn sm" id="cprint">${icon('print')}<span>Print</span></button></div>`) +
  `<nav class="chips swr" aria-label="Other report cards">${sw}</nav>
  <article class="rcard" style="--c:${e.color}">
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
      ${e.kind === 'ict' ? k('Loading', f(avg(got.map(r => r.m.pct)), 0), '%', 'of 501 MVA') : k('Days entered', got.length, `/${md.length}`)}
    </div>
    <section class="card"><h3>${icon('report')} Day by day · ${ymLabel(ym)}<span class="sp"></span><span class="muted small">click a day to open its readings</span></h3><div id="cm"></div></section>
    <div class="grid g21">
      <section class="card"><h3>${icon('cal')} Daily table</h3><div class="scroll tblw">${table(e, rows)}</div></section>
      <section class="card"><h3>${icon('bolt')} Load duration · ${ymLabel(ym)}</h3><div id="cdur"></div><p class="small muted">Days sorted from the highest average load to the lowest. A flat curve means a steady load; a steep end shows a few light days.</p></section>
    </div>
    <section class="card"><h3>${icon('clock')} Since the first reading · ${ymLabel(first)} to ${ymLabel(lastYm)}<span class="sp"></span><span class="muted small">monthly average, with the range of daily averages</span></h3><div id="clife"></div>${!isBay ? '<div id="clife2" style="margin-top:8px"></div>' : ''}</section>
  </article>`;
  $('#mon').onchange = ev => { location.hash = `#/card/${e.id}/${ev.target.value}`; };
  $('#cprint').onclick = () => { document.body.classList.add('print-card'); window.print(); setTimeout(() => document.body.classList.remove('print-card'), 500); };
  const labs = md.map(o => String(+o.d.slice(8))), tips = md.map(o => fmtDate(o.d));
  const pick = i => { if (md[i]) location.hash = '#/entry/' + md[i].d; };
  const mv = rows.map(r => r.m ? (isBay ? r.m.smw : r.m.mw) : null);
  if (isBay) chart($('#cm'), { label: 'Average MW per day', labels: labs, tipLabels: tips, h: 280, pick, unit: 'MW', fmt: v => v.toFixed(0),
    series: [{ name: 'Average MW (+ import, − export)', values: mv, color: e.color, type: 'bar', colorOf: v => v >= 0 ? 'var(--a1)' : 'var(--a3)', fmt: v => `${Math.abs(v).toFixed(1)} MW ${v >= 0 ? 'import' : 'export'}` }],
    ref: ok(sAvg) ? [{ v: sAvg, label: `month avg ${Math.abs(sAvg).toFixed(0)} MW` }] : [],
    tipExtra: i => rows[i].m ? `<div class="small muted">${f(rows[i].m.inMU, 3)} in · ${f(rows[i].m.outMU, 3)} out MU${rows[i].m.intr ? ` · ${esc(rows[i].m.intr.type)}` : ''}</div>` : '<div class="small muted">not entered</div>' });
  else chart($('#cm'), { label: 'Average MW and loss per day', labels: labs, tipLabels: tips, h: 280, pick, unit: 'MW', runit: 'loss %', fmt: v => v.toFixed(0), rfmt: v => v.toFixed(2),
    series: [{ name: 'Average MW', values: mv, color: e.color, type: 'bar', fmt: v => v.toFixed(0) + ' MW' },
      { name: 'Loss %', values: rows.map(r => r.m && lossOK(r.m.loss) ? r.m.loss : null), color: 'var(--amber)', type: 'line', axis: 'r', dots: true, fmt: v => v.toFixed(2) + ' %' }],
    ref: ok(mwAvg) ? [{ v: mwAvg, label: `month avg ${mwAvg.toFixed(0)} MW` }] : [],
    tipExtra: i => rows[i].m ? `<div class="small muted">${f(rows[i].m.inMU, 3)} → ${f(rows[i].m.outMU, 3)} MU</div>` : '<div class="small muted">not entered</div>' });
  const dur = got.map(r => r.m.mw).sort((p, q) => q - p);
  chart($('#cdur'), { label: 'Load duration', labels: dur.map((_, i) => String(i + 1)), tipLabels: dur.map((_, i) => `${i + 1} of ${dur.length} days at or above`), h: 220, unit: 'MW', fmt: v => v.toFixed(0),
    series: [{ name: 'Average MW', values: dur, color: e.color, type: 'area', fmt: v => v.toFixed(0) + ' MW' }] });
  const ll = lt.map(r => `${MON[+r.ym.slice(5) - 1]} ${r.ym.slice(2, 4)}`), lsel = lt.findIndex(r => r.ym === ym), lpick = i => { location.hash = `#/card/${e.id}/${lt[i].ym}`; };
  chart($('#clife'), { label: 'Monthly average load since the first reading', labels: ll, tipLabels: lt.map(r => `${ymLabel(r.ym)} · ${r.n} days`), h: 260, sel: lsel, pick: lpick, unit: 'MW', fmt: v => v.toFixed(0),
    series: [{ name: 'Range of daily averages', type: 'range', lo: lt.map(r => r.lo), hi: lt.map(r => r.hi), color: e.color, fmt: v => v.toFixed(0) },
      { name: 'Monthly average', values: lt.map(r => r.avg), color: e.color, type: 'line', dots: true, fmt: v => v.toFixed(0) + ' MW' }] });
  if (!isBay) chart($('#clife2'), { label: 'Monthly loss since the first reading', labels: ll, tipLabels: lt.map(r => ymLabel(r.ym)), h: 200, sel: lsel, pick: lpick, unit: 'loss %', fmt: v => v.toFixed(2), band: [0, 1],
    ref: usual != null ? [{ v: usual, label: `usual ${usual.toFixed(2)} %` }] : [],
    series: [{ name: 'Monthly loss', values: lt.map(r => lossOK(r.loss) ? r.loss : null), color: 'var(--amber)', type: 'bar', colorOf: v => Math.abs(v) < 1 ? 'var(--good)' : Math.abs(v) < 2 ? 'var(--warn)' : 'var(--bad)', fmt: v => v.toFixed(2) + ' %' }] });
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
