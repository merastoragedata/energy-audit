// Reading time: days when the meters were read at another hour than usual. A reading taken late puts extra
// hours into one day and takes them from the next, on every meter together, so the daily MU and the average
// load jump up and down while the losses stay normal (import and export move alike). The check finds such runs
// (most meters off the same way on a day, the next days off the other way) and proposes readings in between,
// spread evenly in time between two readings that were on time: the total over the run is kept, and every
// day of the run then follows the moving average. Nothing is changed until the operator accepts a day.
import { fmtDate } from './engine.js';
import { CHANNELS, CH, AUX } from './channels.js';
import { $, $$, esc, icon, toast, modal } from './ui.js';
import { S, canEdit } from './state.js';
import { api } from './api.js';
import { top, chkSeg, reload, route } from './app.js';
import { chart } from './chart.js';

const ok = v => v != null && Number.isFinite(v);
const f = (v, dp = 2) => ok(v) ? v.toFixed(dp) : '–';
const med = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const DAY = 864e5, P = d => new Date(d + 'T00:00:00'), gapOf = (p, d) => Math.round((P(d) - P(p)) / DAY);
const KEYS = [...CHANNELS.filter(c => c.kind !== 'spare').map(c => c.key), 'AUX'];
const LIM = 0.06, COH = 0.7;

/** Per day: the median deviation of every active meter from its own level in the days around (s), and how many agree (coh). */
export function timingScan() {
  const a = S.audit; if (!a || a.dates.length < 12) return { days: [], runs: [] };
  const ds = a.dates, per = {};   // per[k][i] = MWh a day ending ds[i]
  for (const k of KEYS) per[k] = ds.map((d, i) => { if (!i) return null; const g = gapOf(ds[i - 1], d), x = a.diff(a.raw(ds[i - 1], k), a.raw(d, k)); return ok(x) && x >= 0 && g >= 1 ? x / g : null; });
  const days = ds.map((d, i) => {
    if (!i || gapOf(ds[i - 1], d) !== 1) return { d, i, s: null };
    const qs = [];
    for (const k of KEYS) { const v = per[k][i]; if (!ok(v)) continue;
      const w = []; for (let j = i - 8; j <= i + 8; j++) if (Math.abs(j - i) >= 2 && ok(per[k][j])) w.push(per[k][j]);
      const b = med(w); if (!b || b < (k === 'AUX' ? 20 : 15) || w.length < 6) continue; qs.push(v / b - 1); }
    if (qs.length < 4) return { d, i, s: null };
    const s = med(qs), coh = qs.filter(q => Math.sign(q) === Math.sign(s) && Math.abs(q) > 0.02).length / qs.length;
    return { d, i, s, coh, n: qs.length, flag: Math.abs(s) >= LIM && coh >= COH };
  });
  // runs: flagged days that swing up and down (at most one quiet day between two of them)
  const fl = days.filter(x => x.flag), runs = [];
  for (let k = 0; k < fl.length; k++) {
    const g = [fl[k]];
    while (k + 1 < fl.length && fl[k + 1].i - g.at(-1).i <= 2 && Math.sign(fl[k + 1].s) !== Math.sign(g.at(-1).s)) g.push(fl[++k]);
    if (g.length < 2) continue;
    const first = g[0], last = g.at(-1), inside = days.slice(first.i, last.i + 1);
    const net = inside.reduce((t, x) => t + (x.s || 0), 0), swing = inside.reduce((t, x) => t + Math.abs(x.s || 0), 0);
    // hours moved between days cancel out over the run, and at least one day is clearly off (ordinary day-to-day
    // swings of the load, a few per cent, also alternate, so they are not taken for a reading time)
    if (Math.abs(net) > 0.5 * swing || Math.max(...g.map(x => Math.abs(x.s))) < 0.1) continue;
    runs.push({ from: ds[first.i - 1], to: last.d, days: inside, net, swing, hours: hoursOff(inside) });
  }
  return { days, runs };
}
// the hours each reading was off: a day 6 % high was about 1.4 h longer than 24 h
function hoursOff(inside) { let t = 0; return inside.slice(0, -1).map(x => { t += 24 * (x.s || 0); return { d: x.d, h: t }; }); }

/** Readings between the anchors A (kept) and B (kept), spread evenly in time; every meter, the station supply too. */
export function alignPlan(A, B) {
  const a = S.audit, ds = a.dates.filter(d => d > A && d < B); if (!ds.length) return null;
  const H = gapOf(A, B), changes = {};
  for (const d of ds) changes[d] = [];
  for (const k of [...CHANNELS.map(c => c.key), 'AUX']) {
    const ra = a.raw(A, k), rb = a.raw(B, k); if (!ok(ra) || !ok(rb) || rb < ra) continue;
    for (const d of ds) { const now = a.raw(d, k), v = +(ra + (rb - ra) * gapOf(A, d) / H).toFixed(2);
      if (!ok(now) || Math.abs(now - v) < 0.005) continue; changes[d].push({ k, from: now, v }); }
  }
  // the substation's daily import before and after, over the run and a week either side
  const ov = {}; for (const d of ds) { ov[d] = {}; changes[d].forEach(c => { ov[d][c.k] = c.v; }); }
  const lo = a.dates.indexOf(A), hi = a.dates.indexOf(B), span = a.dates.slice(Math.max(1, lo - 7), Math.min(a.dates.length, hi + 8));
  const cmp = span.map(d => { const b = a.day(d), x = a.day(d, ov); return { d, inRun: d > A && d <= B, b: b?.bal.SS.I, x: x?.bal.SS.I, lb: b?.bal.SS.loss, lx: x?.bal.SS.loss, mwb: b?.loadMW, mwx: x?.loadMW }; });
  return { A, B, ds, changes, cmp };
}

export function timingPage(main, arg) {
  const { days, runs } = timingScan();
  const [qa, qb] = String(arg || '').split('_');
  const valid = d => S.audit.has(d);
  const pick = valid(qa) && valid(qb) && qa < qb ? { from: qa, to: qb } : runs.at(-1) || null;
  const plan = pick ? alignPlan(pick.from, pick.to) : null;
  const dates = S.audit.dates.slice(-120);
  main.innerHTML = top('Reading check', 'Reading time: days read at another hour than usual') + chkSeg('timing') + `
  <section class="card tm-intro"><p><b>${icon('clock')} Why this matters.</b> When the meters are read later than usual one morning and at the usual time the next, the first day gets more than 24 hours of energy and the next day less. Every meter moves together, so the losses stay right, but the daily MU and the average load jump up and down and the moving average is disturbed. Spreading the readings in between evenly in time, between two readings taken on time, keeps the energy of the run and lets each day follow the trend.</p></section>
  <section class="card"><header class="mr-ch"><b>${icon('review')} Runs found</b><span class="small muted">most meters ${LIM * 100} % or more off their own level the same way, then the other way</span></header>
    ${runs.length ? `<div class="tm-runs">${runs.slice().reverse().map(r => `<a class="tm-run${pick && r.from === pick.from && r.to === pick.to ? ' on' : ''}" href="#/timing/${r.from}_${r.to}"><b>${fmtDate(r.days[0].d)} to ${fmtDate(r.to)}</b><span>${r.days.map(x => `<i class="${x.s > 0 ? 'up' : 'dn'}" title="${fmtDate(x.d)}: ${x.s == null ? '–' : (x.s > 0 ? '+' : '') + (100 * x.s).toFixed(1) + ' %'}">${x.s == null ? '·' : (x.s > 0 ? '+' : '') + (100 * x.s).toFixed(0).replace(/^-0$/, '0')}</i>`).join('')}</span><small>readings of ${r.days.slice(0, -1).map(x => fmtDate(x.d).slice(0, 6)).join(', ')} · about ${r.hours.map(h => (h.h > 0 ? '+' : '') + h.h.toFixed(1) + ' h').join(', ')}</small></a>`).join('')}</div>`
      : `<div class="mr-none">${icon('check')} No run of readings taken at another hour in the record.</div>`}
    <div class="tm-pick"><label class="f">Last reading on time<select id="tmA">${dates.map(d => `<option value="${d}"${plan && d === plan.A ? ' selected' : ''}>${fmtDate(d)}</option>`).join('')}</select></label>
      <label class="f">Next reading on time<select id="tmB">${dates.map(d => `<option value="${d}"${plan && d === plan.B ? ' selected' : ''}>${fmtDate(d)}</option>`).join('')}</select></label>
      <button class="btn" id="tmGo">${icon('wand')} Work out the readings in between</button></div>
    <p class="small muted" style="margin:6px 0 0">Choose any two readings you trust; every reading between them is proposed again. Example: 9-Dec and 13-Dec propose the readings of 10, 11 and 12 Dec.</p></section>
  ${plan ? planHtml(plan) : ''}
  <section class="card"><header class="mr-ch"><b>${icon('chart')} Each day against its neighbours</b><span class="small muted">median of all meters, % off their own level · the last 120 days</span></header><div id="tmScan"></div></section>`;
  document.body.dataset.page = 'timing';
  $('#tmGo').onclick = () => { const A = $('#tmA').value, B = $('#tmB').value; if (A >= B) return toast('The first reading must be before the second.', 'warn'); location.hash = `#/timing/${A}_${B}`; };
  const last = days.slice(-120);
  chart($('#tmScan'), { label: 'Daily deviation', labels: last.map(x => String(+x.d.slice(8))), tipLabels: last.map(x => fmtDate(x.d) + (x.flag ? ' · off' : '')), h: 220, unit: '%', fmt: v => v.toFixed(1), band: [-LIM * 100, LIM * 100], axis: 'zero', toggle: false, bars: true,
    series: [{ name: 'Deviation of the day', values: last.map(x => x.s == null ? null : 100 * x.s), color: '#6366f1', type: 'bar', colorOf: v => Math.abs(v) >= LIM * 100 ? '#c2410c' : '#6366f1' }] });
  if (plan) {
    chart($('#tmCmp'), { label: 'Substation import MU', labels: plan.cmp.map(x => String(+x.d.slice(8))), tipLabels: plan.cmp.map(x => fmtDate(x.d) + (x.inRun ? ' · in the run' : '')), h: 240, unit: 'MU', fmt: v => v.toFixed(2), axis: 'fit',
      series: [{ name: 'Proposed', values: plan.cmp.map(x => x.x), color: '#0f766e', type: 'line', main: true }, { name: 'Now', values: plan.cmp.map(x => x.b), color: '#94a3b8', type: 'line', labels: false }] });
    $$('[data-acc]', main).forEach(b => b.onclick = () => accept(plan, b.dataset.acc === 'all' ? plan.ds : [b.dataset.acc]));
  }
}

function planHtml(p) {
  const n = p.ds.reduce((t, d) => t + p.changes[d].length, 0), editable = p.ds.every(canEdit);
  const row = x => `<tr class="${x.inRun ? 'tm-in' : ''}"><td class="l">${fmtDate(x.d)}</td><td class="num">${f(x.b, 3)}</td><td class="num"><b>${f(x.x, 3)}</b></td><td class="num">${f(x.mwb, 0)}</td><td class="num"><b>${f(x.mwx, 0)}</b></td><td class="num">${f(x.lb)} %</td><td class="num">${f(x.lx)} %</td></tr>`;
  return `<section class="card"><header class="mr-ch"><b>${icon('wand')} Proposed: ${p.ds.length} reading${p.ds.length > 1 ? 's' : ''} between ${fmtDate(p.A)} and ${fmtDate(p.B)}</b>
      ${n && editable ? `<button class="btn pri sm" data-acc="all">${icon('check')} Accept all ${p.ds.length} days</button>` : ''}</header>
    <p class="small muted" style="margin:2px 0 10px">The readings of ${fmtDate(p.A)} and ${fmtDate(p.B)} stay. Every meter's reading in between is set at its share of the time (one day of ${Math.round((P(p.B) - P(p.A)) / DAY)} = ${(100 / Math.round((P(p.B) - P(p.A)) / DAY)).toFixed(0)} %), so the energy of the run stays as metered and each day's loss becomes the run's average.${editable ? '' : ' <b>Only the Admin can change dates before last month.</b>'}</p>
    <div id="tmCmp"></div>
    <div class="scroll"><table class="tbl"><thead><tr><th class="l">Day</th><th>Import MU now</th><th>Proposed</th><th>Load MW now</th><th>Proposed</th><th>Loss now</th><th>Proposed</th></tr></thead><tbody>${p.cmp.map(row).join('')}</tbody></table></div>
    <div class="tm-days">${p.ds.map(d => `<details class="tm-d"><summary><b>${fmtDate(d)}</b> · ${p.changes[d].length} reading${p.changes[d].length === 1 ? '' : 's'} ${p.changes[d].length && canEdit(d) ? `<button class="btn sm" data-acc="${d}">${icon('check')} Accept this day</button>` : ''}</summary>
      <div class="scroll"><table class="tbl"><thead><tr><th class="l">Meter</th><th>Now</th><th>Proposed</th><th>Change</th></tr></thead><tbody>${p.changes[d].map(c => `<tr><td class="l">${esc(k2n(c.k))}</td><td class="num">${f(c.from)}</td><td class="num"><b>${f(c.v)}</b></td><td class="num">${(c.v >= c.from ? '+' : '') + f(c.v - c.from)}</td></tr>`).join('')}</tbody></table></div></details>`).join('')}</div></section>`;
}
const k2n = k => k === 'AUX' ? AUX.name + ' (kWh)' : CH[k]?.name || k;

function accept(p, list) {
  const n = list.reduce((t, d) => t + p.changes[d].length, 0);
  modal(`<h3>${icon('check')} Save ${n} reading${n > 1 ? 's' : ''} for ${list.length} day${list.length > 1 ? 's' : ''}?</h3>
    <p>${list.map(fmtDate).join(', ')}: every meter's reading spread evenly between ${fmtDate(p.A)} and ${fmtDate(p.B)}. Each is saved in the first row of its date, with the reason in the change log.</p>
    <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn" data-close>Cancel</button><button class="btn pri" id="tmOk">${icon('save')} Save</button></div>`, (card, close) => {
    $('#tmOk', card).onclick = async () => { const b = $('#tmOk', card); b.disabled = true;
      try {
        for (const d of list) { const values = {}, reasons = {};
          p.changes[d].forEach(c => { const idx = c.k === 'AUX' ? AUX.idx : CH[c.k].idx; values[idx] = c.v; reasons[idx] = `Reading time aligned: spread evenly between ${fmtDate(p.A)} and ${fmtDate(p.B)}`; });
          b.textContent = `Saving ${fmtDate(d)}…`;
          const r = await api.run('save', { date: d, values, reasons, flags: [], note: 'Reading time aligned' }); if (r && r.ok === false) throw new Error(`${fmtDate(d)}: ${r.error}`); }
        close(); toast(`Saved ${list.length} day${list.length > 1 ? 's' : ''}.`, 'good'); await reload(); route();
      } catch (err) { toast(err.message, 'bad', 7000); b.disabled = false; b.innerHTML = icon('save') + ' Save'; } };
  });
}
