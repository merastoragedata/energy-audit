// Energy flow diagram of 400/220 kV R.S. Karjat: buses, bays and ICTs with the day's average MW and MU.
// For the energy audit only: no breakers, isolators or CTs.
import { S } from './state.js';
import { fmtDate } from './engine.js';
import { $, $$, esc, icon, reduced } from './ui.js';
import { chart } from './chart.js';
import { top } from './app.js';
import { MAXEL, bayFull, split2 } from './channels.js';
import { monthX, loadingRows, trend } from './flowdata.js';
import { lvToggle, bindLv, spanLabel, spanToggle } from './lv.js';
import { atDT } from './maxload.js';
import { hasMin, asMin } from './maxmin.js';

const CARD = { B4: 'b4', B2: 'b2', ICT1: 'ict1', ICT2: 'ict2', 404: '404', 407: '407', 410: '410', 413: '413', 205: '205', 206: '206', 209: '209', 210: '210', 211: '211', 212: '212' };
const W = 1400, H = 860, Y4 = 270, Y2 = 590;
const LINES = [['404', bayFull('404'), 'Aurangabad side', 210], ['407', bayFull('407'), 'Aurangabad side', 420], ['410', bayFull('410'), 'Pune side', 980], ['413', bayFull('413'), 'Pune side', 1190]];
const ICTS = [[1, 560], [2, 840]];
const FEED = [['205', bayFull('205'), 160], ['206', bayFull('206'), 375], ['209', bayFull('209'), 590], ['210', bayFull('210'), 805], ['211', bayFull('211'), 1020], ['212', bayFull('212'), 1235]];
const NAME = Object.fromEntries([...LINES.map(l => [l[0], l[1]]), ...FEED.map(f => [f[0], f[1]]), ['ICT1', '501 MVA 400/220 kV ICT-1'], ['ICT2', '501 MVA 400/220 kV ICT-2']]);

// net MW of a bay: + means into the substation
const net = (x, bay) => x ? (x.mw[bay + 'I'] ?? 0) - (x.mw[bay + 'E'] ?? 0) : 0;
const f0 = v => v == null || !isFinite(v) ? '–' : String(Math.round(v));
const f3 = v => v == null || !isFinite(v) ? '–' : v.toFixed(3);

function bay(id, x, y1, y2, label, sub, side) {
  const nl = split2(label), two = nl.length > 1, ty = side === 'top' ? y1 - 52 - (two ? 24 : 0) : y2 + 46;
  return `<g class="fb" data-id="${id}" tabindex="0" role="button" aria-label="${esc(label)}">
    <path class="wire" d="M${x} ${y1}V${y2}"/><path class="cur" data-f="${id}" d="M${x} ${y1}V${y2}"/>
    <circle class="node" cx="${x}" cy="${side === 'top' ? y1 : y2}" r="13"/>
    <text class="nm" x="${x}" y="${ty}" text-anchor="middle">${nl.map((t, i) => `<tspan x="${x}" dy="${i ? 24 : 0}">${esc(t)}</tspan>`).join('')}</text><text class="sb" x="${x}" y="${ty + 22 + (two ? 24 : 0)}" text-anchor="middle">${esc(sub)}</text>
    <g class="pill" data-p="${id}" transform="translate(${x + 14} ${(y1 + y2) / 2})"><rect x="0" y="-18" rx="11" height="36" width="118"/><text x="12" y="6"></text></g>
  </g>`;
}
function build() {
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Energy flow diagram">
  <defs><linearGradient id="g4" x1="0" x2="1"><stop offset="0" stop-color="var(--a2)"/><stop offset="1" stop-color="var(--a3)"/></linearGradient>
  <linearGradient id="g2" x1="0" x2="1"><stop offset="0" stop-color="var(--a1)"/><stop offset="1" stop-color="var(--a3)"/></linearGradient>
  <filter id="gl" x="-5%" y="-200%" width="110%" height="500%"><feGaussianBlur stdDeviation="6"/></filter></defs>`;
  for (const [id, n, sub, x] of LINES) s += bay(id, x, 120, Y4, n, sub + ' · 400 kV', 'top');
  for (const [n, x] of ICTS) { const m = (Y4 + Y2) / 2; s += `<g class="fb ict" data-id="ICT${n}" tabindex="0" role="button" aria-label="ICT-${n}">
    <path class="wire" d="M${x} ${Y4}V${Y2}"/><path class="cur" data-f="ICT${n}" d="M${x} ${Y4}V${Y2}"/>
    <circle class="tx" cx="${x}" cy="${m - 18}" r="30"/><circle class="tx" cx="${x}" cy="${m + 18}" r="30"/>
    <text class="nm" x="${x - 46}" y="${m + 4}" text-anchor="end">ICT-${n}</text><text class="sb" x="${x - 46}" y="${m + 26}" text-anchor="end">501 MVA</text>
    <g class="pill" data-p="ICT${n}" transform="translate(${x + 42} ${m})"><rect x="0" y="-18" rx="11" height="36" width="118"/><text x="12" y="6"></text></g></g>`; }
  for (const [id, n, x] of FEED) s += bay(id, x, Y2, 740, n, '220 kV feeder', 'bottom');
  for (const [k, y, g, t] of [['B4', Y4, 'g4', '400 kV bus'], ['B2', Y2, 'g2', '220 kV bus']]) s += `<g class="busg" data-bus="${k}" tabindex="0" role="button" aria-label="${t}">
    <rect x="90" y="${y - 8}" width="1220" height="16" rx="8" fill="url(#${g})" filter="url(#gl)" opacity=".7"/><rect class="bus" x="90" y="${y - 6}" width="1220" height="12" rx="6" fill="url(#${g})"/>
    <text class="busl" x="96" y="${y - 18}">${t}</text><g class="bb" id="bb${k}" transform="translate(1110 ${k === 'B4' ? y + 24 : y - 84})"></g></g>`;
  return s + '</svg>';
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymL = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const okn = v => v != null && Number.isFinite(v);

export function sldPage(main, arg) {
  const a = S.audit, last = a.dates.at(-1);
  if (!last) { main.innerHTML = top('Energy flow') + '<div class="card empty">No readings yet.</div>'; return; }
  const months = [...new Set(a.dates.map(z => z.slice(0, 7)))];
  let d = S.sldDay && a.has(S.sldDay) ? S.sldDay : S.sel && a.has(S.sel) ? S.sel : last, unit = 'MW', sel = arg && NAME[arg] ? arg : null, timer = null;
  let mode = S.sldMode || 'day', ym = S.sldYm && months.includes(S.sldYm) ? S.sldYm : d.slice(0, 7), tel = S.sldEl || 'ict1';
  main.innerHTML = top('Energy flow', '400/220 kV R.S. Karjat · average power and energy, bay by bay, for a day or a month') +
  `<div class="card toolbar flow-tools">
    <div class="seg" aria-label="Period"><button data-m="day" aria-selected="${mode === 'day'}">Day</button><button data-m="month" aria-selected="${mode === 'month'}">Month</button></div>
    <div class="row" style="gap:6px" id="dayctl"><button class="btn sm" id="dp" aria-label="Previous day">‹</button><input type="date" id="dd" value="${d}" max="${last}" aria-label="Day"><button class="btn sm" id="dn" aria-label="Next day">›</button>
      <button class="btn sm" id="play" aria-label="Play the last 30 days">${icon('play')}<span>Play 30 days</span></button></div>
    <div class="row" style="gap:6px" id="monctl"><button class="btn sm" id="mp" aria-label="Previous month">‹</button><select id="mm" aria-label="Month">${months.slice().reverse().map(x => `<option value="${x}">${ymL(x)}</option>`).join('')}</select><button class="btn sm" id="mn" aria-label="Next month">›</button></div>
    <div class="seg" aria-label="Show"><button data-u="MW" aria-selected="true">Average MW</button><button data-u="MU" aria-selected="false">Energy MU</button></div>
    <span class="sp"></span><div id="bals" class="row" style="gap:8px;flex-wrap:wrap"></div>
  </div>
  <div class="fstage"><div class="fcanvas" id="cv">${build()}</div><aside class="card sld-panel" id="sp" aria-live="polite" aria-label="Details"></aside></div>
  <div class="row small muted" style="margin-top:10px;gap:16px;flex-wrap:wrap"><span>${icon('info')} Click a bay, an ICT or a bus for its figures and its last 30 days.</span><span><i class="lg cur"></i>moving line: direction of power, faster means more MW</span><span><i class="lg off"></i>interruption recorded</span></div>
  <div class="grid g2" style="margin-top:16px">
    <section class="card"><h3>${icon('cal')} Daily · last 60 days<span class="sp"></span><span class="small muted">tap a day to open it</span></h3><div id="chd"></div></section>
    <section class="card"><h3>${icon('report')} Monthly · since the first reading<span class="sp"></span><span class="small muted">tap a month to open it</span></h3><div id="chm"></div></section>
  </div>
  <section class="card" style="margin-top:16px"><h3>${icon('gauge')} Loading of ICTs and lines<span class="sp"></span><span class="small muted" id="ldh"></span>${lvToggle()}${spanToggle()}</h3><div class="scroll"><div id="ldt"></div></div></section>
  <section class="card" style="margin-top:16px"><h3>${icon('clock')} Yearly trend · average and maximum loading<span class="sp"></span><span class="small muted">tap a month to open it</span></h3>
    <nav class="chips" id="tch" aria-label="Element">${MAXEL.map(e => `<button class="chip ${e.id === tel ? 'on' : ''}" data-el="${e.id}" title="${esc(e.name)}">${esc(e.short)}</button>`).join('')}</nav><div id="cht"></div></section>`;
  bindLv(main);
  const svg = $('#cv svg');
  const paint = () => {
    S.sldDay = d; S.sldMode = mode; S.sldYm = ym; $('#dd').value = d; $('#mm').value = ym;
    $('#dayctl').hidden = mode !== 'day'; $('#monctl').hidden = mode !== 'month';
    $$('[data-m]').forEach(b => b.setAttribute('aria-selected', b.dataset.m === mode));
    const x = mode === 'day' ? a.day(d) : monthX(ym);
    const out = (id, v) => {   // v > 0: power flows down the drawing
      const p = svg.querySelector(`[data-f="${id}"]`), g = p.closest('.fb'), mag = Math.abs(v || 0), intr = mode === 'day' && /^\d/.test(id) && a.intrOf(d, id);
      p.style.strokeWidth = (3 + Math.min(7, mag / 60)).toFixed(1);
      p.style.animationDuration = Math.max(.45, 5 - mag / 80).toFixed(2) + 's';
      p.classList.toggle('rev', v < 0); p.classList.toggle('idle', mag < 1);
      g.classList.toggle('off', !!intr); g.classList.toggle('on', sel === id);
      svg.querySelector(`[data-p="${id}"] text`).textContent = !x ? '–' : unit === 'MW' ? `${f0(mag)} MW` : `${f3(mag * 24 * x.gap / 1000)} MU`;
    };
    for (const [id] of LINES) out(id, net(x, id));                 // import comes down the line into the 400 kV bus
    for (const [n] of ICTS) out('ICT' + n, x ? x.ictMW[n - 1] : 0); // 400 → 220 kV
    for (const [id] of FEED) out(id, -net(x, id));                 // export leaves the 220 kV bus downward
    $$('.busg', svg).forEach(g => g.classList.toggle('on', sel === g.dataset.bus));
    for (const [k, lab] of [['B4', '400 kV bus'], ['B2', '220 kV bus']]) { const v = x?.bal[k], c = v?.loss == null ? 'bad' : Math.abs(v.loss) <= 1 ? 'good' : Math.abs(v.loss) <= 2 ? 'warn' : 'bad';
      svg.querySelector('#bb' + k).innerHTML = `<rect x="0" y="0" rx="12" width="196" height="58" class="bbx ${c}"/><text x="14" y="23" class="sb">${lab} loss</text><text x="14" y="46" class="v">${v?.loss == null ? '–' : v.loss.toFixed(2) + ' %'} · ${v ? f3(v.lossMU) : '–'} MU</text>`; }
    const chip = (lab, v) => `<span class="status ${v == null ? 'bad' : Math.abs(v) < 1 ? 'good' : Math.abs(v) < 2 ? 'warn' : 'bad'}">${lab} ${v == null ? '–' : v.toFixed(2) + ' %'}</span>`;
    $('#bals').innerHTML = x ? `${mode === 'month' ? `<span class="status info">${ymL(ym)} · ${x.days} days</span>` : ''}${chip('Substation', x.bal.SS.loss)}${chip('ICT', x.ict.loss)}<span class="status info">Loading ${mode === 'month' || x.full ? f0(x.loadMW) + ' MW' : '– (a reading is blank)'}</span>` : '<span class="status bad">No readings for this day</span>';
    panel(); charts(); loading();
  };
  const series = id => {
    const ds = a.dates.filter(z => z <= d).slice(-30);
    return { labels: ds.map(z => fmtDate(z).replace(/-\d{4}$/, '')), values: ds.map(z => { const y = a.day(z); if (!y) return null; return id.startsWith('ICT') ? y.ictMW[+id[3] - 1] : id === 'B4' || id === 'B2' ? y.bal[id].loss : Math.abs(net(y, id)); }) };
  };
  const panel = () => {
    const sp = $('#sp'), x = a.day(d);
    if (!sel) { sp.classList.remove('open'); return; }
    let rows;
    if (sel === 'B4' || sel === 'B2') { const v = x?.bal[sel]; rows = `<div class="facts"><div><small>Import</small><b>${f3(v?.I)} MU</b></div><div><small>Export</small><b>${f3(v?.E)} MU</b></div><div><small>Loss</small><b>${v?.loss == null ? '–' : v.loss.toFixed(2) + ' %'}</b></div><div><small>Loss MU</small><b>${f3(v?.lossMU)}</b></div></div>`; }
    else if (sel.startsWith('ICT')) { const n = +sel[3]; rows = `<div class="facts"><div><small>HV in</small><b>${f3((x?.inc[`H${n}E`] || 0) / 1000)} MU</b></div><div><small>LV out</small><b>${f3((x?.inc[`L${n}I`] || 0) / 1000)} MU</b></div><div><small>Average</small><b>${f0(x?.ictMW[n - 1])} MW</b></div><div><small>Loading</small><b>${x ? x.ictPct[n - 1].toFixed(0) : '–'} %</b></div></div>`; }
    else { const l7 = a.loading7(d), i = (x?.inc[sel + 'I'] || 0) / 1000, e = (x?.inc[sel + 'E'] || 0) / 1000, avg7 = Math.abs((l7.mw[sel + 'I'] ?? 0) - (l7.mw[sel + 'E'] ?? 0)), it = a.intrOf(d, sel);
      rows = `<div class="facts"><div><small>Import</small><b>${f3(i)} MU</b></div><div><small>Export</small><b>${f3(e)} MU</b></div><div><small>Average</small><b>${f0(Math.abs(net(x, sel)))} MW</b></div><div><small>7-day average</small><b>${f0(avg7)} MW</b></div></div>${it ? `<div class="banner" style="margin-top:10px">${icon('alert')} ${esc(it.type)}</div>` : ''}`; }
    const nm = sel === 'B4' ? '400 kV bus' : sel === 'B2' ? '220 kV bus' : NAME[sel], pct = sel === 'B4' || sel === 'B2';
    sp.innerHTML = `<h3>${esc(nm)}<span class="sp"></span><button class="btn ghost sm" id="spx" aria-label="Close">${icon('x')}</button></h3><div class="small muted" style="margin:-6px 0 12px">${fmtDate(d)}</div>${rows}
      <div class="small muted" style="margin:16px 0 4px">${pct ? 'Loss %' : 'Average MW'}, last 30 days</div><div id="spc"></div>
      <div class="row" style="margin-top:12px"><a class="btn sm" href="#/entry/${d}">${icon('edit')} Readings of ${fmtDate(d)}</a>${CARD[sel] ? `<a class="btn sm" href="#/card/${CARD[sel]}/${d.slice(0, 7)}">${icon('cards')} Report card</a>` : ''}</div>`;
    const sr = series(sel), fm = v => pct ? v.toFixed(2) + ' %' : v.toFixed(0) + ' MW';
    chart($('#spc'), { labels: sr.labels, h: 190, unit: pct ? '%' : 'MW', fmt: v => pct ? v.toFixed(2) : v.toFixed(0), band: pct ? [0, 1] : null,
      series: [{ name: pct ? 'Loss' : 'Average MW', values: sr.values, color: pct ? 'var(--a2)' : 'var(--a1)', type: 'area', fmt: fm }] });
    sp.classList.add('open'); $('#spx').onclick = () => { sel = null; paint(); };
  };
  // the two graphs under the diagram: a day or a month opens on tap
  const dd = a.dates.slice(-60), dx = dd.map(z => a.day(z));
  const mx = months.map(monthX);
  const charts = () => {
    chart($('#chd'), { label: 'Daily average load and substation loss', labels: dd.map(z => String(+z.slice(8))), tipLabels: dd.map(z => fmtDate(z)), h: 230, unit: 'MW', runit: 'loss %',
      sel: mode === 'day' ? dd.indexOf(d) : -1, pick: i => { mode = 'day'; d = dd[i]; paint(); }, fmt: v => v.toFixed(0), rfmt: v => v.toFixed(2),
      series: [{ name: 'Average load', values: dx.map(y => y?.full ? y.loadMW : null), color: 'var(--a1)', type: 'bar', fmt: v => v.toFixed(0) + ' MW' },
        { name: 'Substation loss', values: dx.map(y => y?.full && okn(y.bal.SS.loss) && Math.abs(y.bal.SS.loss) < 5 ? y.bal.SS.loss : null), color: 'var(--amber)', type: 'line', axis: 'r', dots: true, fmt: v => v.toFixed(2) + ' %' }] });
    chart($('#chm'), { label: 'Monthly average load and substation loss', labels: months.map(z => `${MON[+z.slice(5) - 1]} ${z.slice(2, 4)}`), tipLabels: months.map(z => ymL(z)), h: 230, unit: 'MW', runit: 'loss %',
      sel: mode === 'month' ? months.indexOf(ym) : months.indexOf(d.slice(0, 7)), pick: i => { mode = 'month'; ym = months[i]; paint(); }, fmt: v => v.toFixed(0), rfmt: v => v.toFixed(2),
      series: [{ name: 'Average load', values: mx.map(y => y?.loadMW ?? null), color: 'var(--a2)', type: 'bar', fmt: v => v.toFixed(0) + ' MW' },
        { name: 'Substation loss', values: mx.map(y => y && okn(y.bal.SS.loss) && Math.abs(y.bal.SS.loss) < 5 ? y.bal.SS.loss : null), color: 'var(--amber)', type: 'line', axis: 'r', dots: true, fmt: v => v.toFixed(2) + ' %' }] });
  };
  // loading of every ICT and line: the day, the month, the month's maximum from the register, the all-time maximum
  const loading = () => {
    const lm = mode === 'month' ? ym : d.slice(0, 7), R = loadingRows(mode === 'day' ? d : null, lm), pc = p => okn(p) ? `<span class="${p > 80 ? 'warn-t' : ''}">${p.toFixed(0)} %</span><i class="lb2"><b style="width:${Math.min(100, p).toFixed(0)}%" class="${p > 80 ? 'w' : ''}"></b></i>` : '–';
    $('#ldh').textContent = mode === 'day' ? `${fmtDate(d)} and ${ymL(lm)}` : ymL(lm);
    $('#ldt').innerHTML = `<table class="tbl ldt"><thead><tr><th class="l">Element</th><th>Rating</th>${mode === 'day' ? '<th class="c-avg">Day<small>MW</small></th><th class="c-avg">Day<small>% rating</small></th>' : ''}<th class="c-avg">Month average<small>MW</small></th><th class="c-avg">Month average<small>% rating</small></th><th class="c-max">Month maximum<small>A · MW</small></th><th class="c-max">Maximum<small>% rating</small></th><th class="c-max">When</th><th class="c-max">Month minimum<small>A · MW</small></th><th>Load factor</th><th class="c-max">Highest<small>${spanLabel()} · A · %</small></th></tr></thead><tbody>
      ${R.map(r => `<tr><td class="l"><a href="#/maxload/el/${r.e.id}"><b>${esc(r.e.name)}</b></a></td><td>${r.R.v} ${r.R.u}</td>${mode === 'day' ? `<td class="c-avg">${f0(r.dmw)}</td><td class="pc c-avg">${pc(r.dp)}</td>` : ''}<td class="c-avg"><b>${f0(r.mmw)}</b></td><td class="pc c-avg">${pc(r.mp)}</td>
        <td class="c-max">${r.r ? `<b>${f0(r.r.A)}</b> · ${f0(r.r.MW)}` : '<span class="muted">not entered</span>'}</td><td class="pc c-max">${pc(r.rp)}</td><td class="c-max">${r.r ? atDT(r.r, false) : '–'}</td><td class="c-max">${hasMin(r.r) ? `<b>${r.r.mnA != null ? r.r.mnA.toFixed(0) : '–'}</b> · ${r.r.mnMW != null ? +r.r.mnMW.toFixed(1) : '–'}<br>${atDT(asMin(r.r), false)}` : '–'}</td>
        <td>${okn(r.lf) ? r.lf.toFixed(0) + ' %' : '–'}</td><td class="c-max">${r.all ? `${f0(r.all.A)} · ${f0(r.allp)} %` : '–'}</td></tr>`).join('')}</tbody></table>`;
    const e = MAXEL.find(z => z.id === tel), tr = trend(e, lm);
    chart($('#cht'), { label: `${e.name}: average and maximum loading`, labels: tr.map(t => `${MON[+t.ym.slice(5) - 1]} ${t.ym.slice(2, 4)}`), tipLabels: tr.map(t => ymL(t.ym)), h: 250, unit: '%', fmt: v => v.toFixed(0),
      sel: tr.length - 1, pick: i => { if (months.includes(tr[i].ym)) { mode = 'month'; ym = tr[i].ym; paint(); } }, ref: [{ v: 80, label: '80 %' }],
      series: [{ name: 'Maximum, % of rating', values: tr.map(t => t.max), color: 'var(--a2)', type: 'bar', role: 'max', colorOf: v => v > 80 ? 'var(--warn)' : 'var(--a2)', fmt: v => v.toFixed(0) + ' %' },
        { name: 'Average, % of rating', values: tr.map(t => t.avg), color: 'var(--a1)', type: 'line', role: 'avg', dots: true, fmt: v => v.toFixed(0) + ' %' }] });
  };
  $('#tch').onclick = ev => { const b = ev.target.closest('[data-el]'); if (!b) return; tel = S.sldEl = b.dataset.el; $$('#tch .chip').forEach(c => c.classList.toggle('on', c === b)); loading(); };
  $$('[data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; if (mode === 'month' && !months.includes(ym)) ym = d.slice(0, 7); paint(); });
  const mstep = k => { const i = months.indexOf(ym), j = Math.max(0, Math.min(months.length - 1, i + k)); ym = months[j]; paint(); };
  $('#mp').onclick = () => mstep(-1); $('#mn').onclick = () => mstep(1); $('#mm').onchange = e => { ym = e.target.value; paint(); };
  const step = k => { const i = a.dates.indexOf(d), j = Math.max(0, Math.min(a.dates.length - 1, i + k)); d = a.dates[j]; paint(); };
  $('#dp').onclick = () => step(-1); $('#dn').onclick = () => step(1);
  $('#dd').onchange = e => { const v = e.target.value; d = a.has(v) ? v : a.dates.filter(z => z <= v).pop() || d; paint(); };
  const stop = () => { clearInterval(timer); timer = null; const b = $('#play span'); if (b) b.textContent = 'Play 30 days'; };
  $('#play').onclick = () => {
    if (timer) return stop();
    const ds = a.dates.slice(-30); let i = 0; $('#play span').textContent = 'Stop';
    timer = setInterval(() => { if (!document.body.contains(svg) || i >= ds.length) return stop(); d = ds[i++]; paint(); }, 700);
  };
  $$('[data-u]').forEach(b => b.onclick = () => { unit = b.dataset.u; $$('[data-u]').forEach(z => z.setAttribute('aria-selected', z === b)); paint(); });
  const pick = t => { const g = t.closest('.fb'), b = t.closest('.busg'); if (g) sel = g.dataset.id; else if (b) sel = b.dataset.bus; else return false; paint(); return true; };
  svg.addEventListener('click', e => pick(e.target));
  svg.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && pick(e.target)) e.preventDefault(); });
  paint();
  if (!reduced()) $$('.fb', svg).forEach((g, i) => { g.style.animation = `rise .6s var(--ease-out) ${i * 45}ms both`; });
}
