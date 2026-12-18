// Download: energy flow and loading. The day's and the month's energy flow drawn for paper, the loading of every
// ICT and line on its rating (average from the energy audit, maximum from the register), and a yearly trend for each.
import { S } from './state.js';
import { fmtDate } from './engine.js';
import { MAXEL } from './channels.js';
import { esc } from './ui.js';
import { C, nice, header, foot, xlsx } from './download.js';
import { monthX, avgMW, avgPct, loadingRows, trend } from './flowdata.js';

const ok = v => v != null && Number.isFinite(v);
const f = (v, dp = 2) => ok(v) ? v.toFixed(dp) : '–';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymL = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const ymS = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(2, 4)}`;
const wd = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'long' });
const lossCls = v => !ok(v) ? '' : Math.abs(v) < 1 ? 'g' : Math.abs(v) >= 2 ? 'r' : '';
const EL = Object.fromEntries(MAXEL.map(e => [e.id, e]));
const T = (x, y, s, st = '', a = 'middle') => `<text x="${x}" y="${y}" text-anchor="${a}" style="font-family:Arimo Rep,Arial,sans-serif;${st}">${esc(String(s))}</text>`;

// ---------- the flow, drawn for paper: lines on top, ICTs between the buses, feeders below ----------
const LINES = [['404', 'Girawali 1', 95], ['407', 'Girawali 2', 235], ['410', 'Lonikand 1', 483], ['413', 'Lonikand 2', 623]];
const FEED = [['205', 'Ahilyanagar', 68], ['206', 'Bhose (Belwandi)', 184], ['209', 'Shirsuphal', 300], ['210', 'Bhigwan', 418], ['211', 'Jeur 1', 534], ['212', 'Jeur 2', 650]];
const Y4 = 176, Y2 = 340;
function flowSVG(x) {
  const net = b => (x.mw[b + 'I'] || 0) - (x.mw[b + 'E'] || 0);
  const max = Math.max(50, ...LINES.map(([b]) => Math.abs(net(b))), ...x.ictMW.map(Math.abs));
  const sw = v => (2 + 7 * Math.min(1, Math.abs(v) / max)).toFixed(1);
  // a wire from y1 to y2 at x; power flows down when down is true; the box carries MW and the loading on the rating
  const wire = (X, y1, y2, v, down, col, pc) => {
    const m = (y1 + y2) / 2, a = down ? 1 : -1;
    return `<line x1="${X}" y1="${y1}" x2="${X}" y2="${y2}" stroke="${col}" stroke-width="${sw(v)}" stroke-linecap="round"/>
      <polygon points="${X - 7},${m - 7 * a} ${X + 7},${m - 7 * a} ${X},${m + 6 * a}" fill="${col}"/>
      <rect x="${X + 9}" y="${m - 17}" width="64" height="${pc == null ? 20 : 32}" rx="4" fill="#fff" stroke="${C.grid}"/>
      ${T(X + 41, m - 3, `${Math.abs(v).toFixed(0)} MW`, `font-size:11px;font-weight:700;fill:${C.ink}`)}
      ${pc == null ? '' : T(X + 41, m + 10, `${pc.toFixed(0)} % rating`, `font-size:8.5px;fill:${pc > 80 ? C.amb : C.ink2};font-weight:${pc > 80 ? 700 : 400}`)}`;
  };
  let s = `<svg viewBox="0 0 718 470" width="100%" class="g">`;
  for (const [b, n, X] of LINES) {
    const v = net(b), into = v >= 0;
    s += T(X, 22, n, `font-size:12px;font-weight:700;fill:${C.ink}`) + T(X, 35, into ? '400 kV · import' : '400 kV · export', `font-size:9px;fill:${C.ink2}`)
      + `<circle cx="${X}" cy="52" r="5" fill="${into ? C.blue : C.vio}"/>` + wire(X, 58, Y4 - 6, v, into, into ? C.blue : C.vio, avgPct(EL[b], avgMW(EL[b], x)));
  }
  for (const [n, X] of [[1, 330], [2, 540]]) {
    const v = x.ictMW[n - 1], m = (Y4 + Y2) / 2;
    s += `<line x1="${X}" y1="${Y4 + 6}" x2="${X}" y2="${Y2 - 6}" stroke="${C.teal}" stroke-width="${sw(v)}"/>
      <circle cx="${X}" cy="${m - 11}" r="16" fill="#fff" stroke="${C.teal}" stroke-width="2"/><circle cx="${X}" cy="${m + 11}" r="16" fill="#fff" stroke="${C.teal}" stroke-width="2" fill-opacity=".6"/>
      ${T(X - 24, m - 3, `ICT-${n}`, `font-size:12px;font-weight:700;fill:${C.ink}`, 'end')}${T(X - 24, m + 10, '501 MVA', `font-size:9px;fill:${C.ink2}`, 'end')}
      <rect x="${X + 22}" y="${m - 17}" width="64" height="32" rx="4" fill="#fff" stroke="${C.grid}"/>
      ${T(X + 54, m - 3, `${Math.abs(v).toFixed(0)} MW`, `font-size:11px;font-weight:700;fill:${C.ink}`)}${T(X + 54, m + 10, `${f(x.ictPct[n - 1], 0)} % rating`, `font-size:8.5px;fill:${x.ictPct[n - 1] > 80 ? C.amb : C.ink2}`)}`;
  }
  for (const [b, n, X] of FEED) {
    const v = -net(b), out = v >= 0;
    s += wire(X, Y2 + 6, 424, v, out, out ? C.vio : C.amb, avgPct(EL[b], avgMW(EL[b], x)))
      + `<circle cx="${X}" cy="430" r="5" fill="${out ? C.vio : C.amb}"/>` + T(X, 449, n, `font-size:11px;font-weight:700;fill:${C.ink}`) + T(X, 462, out ? '220 kV · export' : '220 kV · import', `font-size:9px;fill:${C.ink2}`);
  }
  for (const [k, y, col, lab] of [['B4', Y4, C.blue, '400 kV bus'], ['B2', Y2, C.vio, '220 kV bus']]) {
    const v = x.bal[k];
    s += `<rect x="20" y="${y - 5}" width="678" height="10" rx="5" fill="${col}"/>` + T(22, y - 10, lab, `font-size:11px;font-weight:700;fill:${col}`, 'start')
      + T(696, k === 'B4' ? y + 20 : y - 10, `loss ${f(v.loss)} % · ${f(v.lossMU, 3)} MU`, `font-size:10px;font-weight:700;fill:${Math.abs(v.loss) >= 2 ? C.bad : Math.abs(v.loss) < 1 ? C.good : C.ink2}`, 'end');
  }
  return s + '</svg>';
}
const legend = () => `<div class="dlg"><span><i style="background:${C.blue}"></i>400 kV import</span><span><i style="background:${C.vio}"></i>export</span><span><i style="background:${C.teal}"></i>ICT, 400 → 220 kV</span><span><i style="background:${C.amb}"></i>a feeder importing</span><span>Line width follows the MW; the arrow shows the direction of power.</span></div>`;
const kp = (l, v, u, e = '', c = '') => `<div class="${c}"><span>${l}</span><b>${v}</b><small>${u}</small>${e ? `<em>${e}</em>` : ''}</div>`;
function kpis(x) {
  return `<div class="kp k6">${kp('Average load', f(x.loadMW, 0), 'MW', `${f(x.bal.SS.I, 3)} MU in`)}${kp('Substation loss', f(x.bal.SS.loss), '%', `${f(x.bal.SS.lossMU, 3)} MU`, lossCls(x.bal.SS.loss))}
    ${kp('400 kV bus loss', f(x.bal.B4.loss), '%', '', lossCls(x.bal.B4.loss))}${kp('220 kV bus loss', f(x.bal.B2.loss), '%', '', lossCls(x.bal.B2.loss))}
    ${kp('ICT-1 loading', f(x.ictPct[0], 0), '%', `${f(x.ictMW[0], 0)} MW`)}${kp('ICT-2 loading', f(x.ictPct[1], 0), '%', `${f(x.ictMW[1], 0)} MW`)}</div>`;
}

// each ICT and line in the period: energy both ways, average, loading, and a comparison column
function elTable(X, extra) {
  const grp = [...new Set(MAXEL.map(e => e.grp))];
  return `<table class="lt"><thead><tr><th class="l">Element</th><th>Import<small style="display:block;font-weight:400">MU</small></th><th>Export<small style="display:block;font-weight:400">MU</small></th><th>Average<small style="display:block;font-weight:400">MW</small></th><th>Loading<small style="display:block;font-weight:400">% of rating</small></th><th>${extra.h}</th></tr></thead>
    <tbody>${grp.map(g => `<tr class="sec"><td class="l" colspan="6">${esc(g)}</td></tr>` + MAXEL.filter(e => e.grp === g).map(e => { const b = e.avg[0].slice(0, -1), mw = avgMW(e, X), p = avgPct(e, mw);
      return `<tr><td class="l"><b>${esc(e.short)}</b></td><td>${f((X.inc[b + 'I'] || 0) / 1000, 3)}</td><td>${f((X.inc[b + 'E'] || 0) / 1000, 3)}</td><td><b>${f(mw, 0)}</b></td><td class="${p > 80 ? 'a' : ''}">${f(p, 0)}</td><td>${extra.v(e, mw)}</td></tr>`; }).join('')).join('')}</tbody></table>`;
}

// ---------- a yearly trend: maximum loading as bars, the average as a line, on one % axis ----------
export function trendSVG(tr, { w = 340, h = 168 } = {}) {
  const L = 30, R = 8, Tp = 14, B = 20, iw = w - L - R, ih = h - Tp - B, n = tr.length, xw = iw / n;
  const top = Math.max(100, ...tr.map(t => t.max ?? 0), ...tr.map(t => t.avg ?? 0)), A = nice(0, top, 4), y = v => Tp + ih * (1 - v / A.hi);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" class="g">`;
  A.t.forEach(t => { s += `<line x1="${L}" x2="${L + iw}" y1="${y(t)}" y2="${y(t)}" stroke="${C.grid}"/>` + T(L - 4, y(t) + 3, t, `font-size:8px;fill:${C.ink2}`, 'end'); });
  s += `<line x1="${L}" x2="${L + iw}" y1="${y(80)}" y2="${y(80)}" stroke="${C.amb}" stroke-dasharray="4 3"/>` + T(L + iw - 2, y(80) - 3, '80 %', `font-size:8px;fill:${C.amb};font-weight:700`, 'end');
  tr.forEach((t, i) => { if (ok(t.max)) s += `<rect x="${(L + i * xw + xw * .18).toFixed(1)}" y="${y(t.max).toFixed(1)}" width="${(xw * .64).toFixed(1)}" height="${(y(0) - y(t.max)).toFixed(1)}" rx="2" fill="${t.max > 80 ? C.amb : C.blue}"/>`; });
  let d = '', pen = false;
  tr.forEach((t, i) => { if (!ok(t.avg)) { pen = false; return; } d += `${pen ? 'L' : 'M'}${(L + i * xw + xw / 2).toFixed(1)} ${y(t.avg).toFixed(1)}`; pen = true; });
  s += `<path d="${d}" fill="none" stroke="${C.teal}" stroke-width="2"/>`;
  tr.forEach((t, i) => { if (ok(t.avg)) s += `<circle cx="${(L + i * xw + xw / 2).toFixed(1)}" cy="${y(t.avg).toFixed(1)}" r="2.4" fill="#fff" stroke="${C.teal}" stroke-width="1.5"/>`; });
  tr.forEach((t, i) => { if (i % 2 === (n - 1) % 2) s += T((L + i * xw + xw / 2).toFixed(1), h - 6, ymS(t.ym), `font-size:8px;fill:${C.ink2}`); });
  return s + `<line x1="${L}" x2="${L + iw}" y1="${y(0)}" y2="${y(0)}" stroke="${C.mute}"/></svg>`;
}

// two bars a row: the month's average and its maximum, on the rating
function pairBars(R) {
  const w = 700, L = 96, Rr = 40, rh = 22, Tp = 16, iw = w - L - Rr, h = Tp + R.length * rh + 4, top = Math.max(100, ...R.map(r => r.rp ?? 0)), A = nice(0, top, 5), X = v => L + iw * v / A.hi;
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" class="g">`;
  A.t.forEach(t => { s += `<line x1="${X(t)}" x2="${X(t)}" y1="${Tp - 4}" y2="${h - 2}" stroke="${C.grid}"/>` + T(X(t), Tp - 6, t + ' %', `font-size:8px;fill:${C.ink2}`); });
  s += `<line x1="${X(80)}" x2="${X(80)}" y1="${Tp - 4}" y2="${h - 2}" stroke="${C.amb}" stroke-dasharray="4 3"/>`;
  R.forEach((r, i) => { const y = Tp + i * rh;
    s += T(L - 8, y + 14, r.e.short, `font-size:10px;font-weight:700;fill:${C.ink}`, 'end');
    if (ok(r.mp)) s += `<rect x="${L}" y="${y + 3}" width="${Math.max(1, X(r.mp) - L).toFixed(1)}" height="7" rx="2" fill="${r.mp > 80 ? C.amb : C.teal}"/>` + T(X(r.mp) + 4, y + 10, f(r.mp, 0), `font-size:8px;fill:${C.ink2}`, 'start');
    if (ok(r.rp)) s += `<rect x="${L}" y="${y + 11}" width="${Math.max(1, X(r.rp) - L).toFixed(1)}" height="7" rx="2" fill="${r.rp > 80 ? C.amb : C.blue}"/>` + T(X(r.rp) + 4, y + 18, f(r.rp, 0), `font-size:8px;font-weight:700;fill:${C.ink}`, 'start'); });
  return s + '</svg>';
}

// ---------- the pages ----------
export function flowHTML(d, ym) {
  const a = S.audit, x = a.has(d) ? a.day(d) : null, m = monthX(ym);
  if (!x && !m) return '';
  const pages = [];
  if (x) pages.push(`<section class="pg">${header('Energy flow and loading · the day', fmtDate(d), wd(d), 'Average power over the day, bay by bay')}
    ${kpis(x)}<h2>Energy flow · ${fmtDate(d)}</h2><div class="box">${flowSVG(x)}${legend()}</div>
    <div class="cap">MW is the day's energy ÷ 24 h. "% rating": ICTs on 501 MVA, 400 kV lines on ${a.s.ratingA400} A, 220 kV lines on ${a.s.ratingA220} A, at power factor ${a.s.pf}.</div>
    <h2>Each ICT and line on ${fmtDate(d)}</h2>${(() => { const l7 = a.loading7(d), X7 = { mw: l7.mw }; return elTable(x, { h: '7-day average<small style="display:block;font-weight:400">MW · change</small>', v: (e, mw) => { const w = avgMW(e, X7); return ok(w) && w > 1 ? `${f(w, 0)} · ${mw >= w ? '+' : '−'}${f(Math.abs(100 * (mw - w) / w), 0)} %` : '–'; } }); })()}
    ${foot('Energy flow and loading', 1, 1)}</section>`);
  if (m) pages.push(`<section class="pg">${header('Energy flow and loading · the month', ymL(ym), 'Month average', `${m.days} day${m.days > 1 ? 's' : ''} of readings`)}
    ${kpis(m)}<h2>Energy flow · average over ${ymL(ym)}</h2><div class="box">${flowSVG(m)}${legend()}</div>
    <div class="cap">MW is the month's energy ÷ the hours of its audit days. Losses are for the whole month.</div>
    <h2>Each ICT and line over ${ymL(ym)}</h2>${elTable(m, { h: 'Maximum<small style="display:block;font-weight:400">MW · load factor</small>', v: (e, mw) => { const r = S.maxload.find(q => q.el === e.id && q.ym === ym); return r && ok(r.MW) ? `${f(r.MW, 0)} · ${ok(mw) && r.MW > 0 ? f(100 * mw / r.MW, 0) + ' %' : '–'}` : '–'; } })}
    ${foot('Energy flow and loading', 1, 1)}</section>`);
  const R = loadingRows(x ? d : null, ym);
  const grp = [...new Set(MAXEL.map(e => e.grp))];
  const bar = (p, col) => ok(p) ? `<div class="mlb2"><i style="width:${Math.min(100, p).toFixed(0)}%;background:${p > 80 ? C.amb : col}"></i></div>` : '';
  pages.push(`<section class="pg">${header('Energy flow and loading · loading', 'Loading of ICTs and lines', ymL(ym), x ? `and ${fmtDate(d)}` : '')}
    <div class="say">Average loading is the element's energy in both directions from the energy audit, on its rating. Maximum loading is the highest amps of the month from the maximum loading register. Load factor = month average ÷ month maximum MW.</div>
    <table class="lt"><thead><tr><th class="l" rowspan="2">Element</th><th rowspan="2">Rating</th><th colspan="2">${x ? fmtDate(d) : 'Day'}</th><th colspan="2">${ymL(ym)} average</th><th colspan="4">${ymL(ym)} maximum</th><th rowspan="2">Load factor</th><th colspan="2">All-time maximum</th></tr>
      <tr><th>MW</th><th>%</th><th>MW</th><th>%</th><th>Amp</th><th>MW</th><th>%</th><th>Date, time</th><th>Amp</th><th>%</th></tr></thead>
    <tbody>${grp.map(g => `<tr class="sec"><td class="l" colspan="13">${esc(g)}</td></tr>` + R.filter(r => r.e.grp === g).map(r => `<tr><td class="l"><b>${esc(r.e.short)}</b></td><td>${r.R.v} ${r.R.u}</td>
      <td>${f(r.dmw, 0)}</td><td>${f(r.dp, 0)}</td><td><b>${f(r.mmw, 0)}</b></td><td>${f(r.mp, 0)}${bar(r.mp, C.teal)}</td>
      <td><b>${f(r.r?.A, 0)}</b></td><td>${f(r.r?.MW, 0)}</td><td class="${r.rp > 80 ? 'a' : ''}">${f(r.rp, 0)}${bar(r.rp, C.blue)}</td><td class="nw">${r.r?.date ? fmtDate(r.r.date).replace(/-20(\d\d)$/, '-$1') : '–'}${r.r?.time ? ' ' + esc(r.r.time) : ''}</td>
      <td>${ok(r.lf) ? f(r.lf, 0) + ' %' : '–'}</td><td>${f(r.all?.A, 0)}</td><td>${f(r.allp, 0)}</td></tr>`).join('')).join('')}</tbody></table>
    ${S.maxload.length ? '' : '<div class="cap">The maximum loading register is empty: import it on the Maximum loading page.</div>'}
    <h2>Average and maximum loading · ${ymL(ym)}</h2><div class="box">${pairBars(R)}<div class="dlg"><span><i style="background:${C.teal}"></i>Month average, % of rating</span><span><i style="background:${C.blue}"></i>Month maximum, % of rating</span><span><i style="background:${C.amb}"></i>above 80 %</span></div></div>
    ${foot('Energy flow and loading', 1, 1)}</section>`);
  // the yearly trend, six elements a page
  for (let i = 0; i < MAXEL.length; i += 6) {
    pages.push(`<section class="pg">${header('Energy flow and loading · yearly trend', 'Loading, month by month', `12 months to ${ymL(ym)}`, 'maximum as bars, average as the line')}
      <div class="dlg"><span><i style="background:${C.blue}"></i>Maximum loading, % of rating</span><span><i style="background:${C.amb}"></i>Maximum above 80 %</span><span><i style="background:${C.teal}"></i>Average loading, % of rating</span></div>
      <div class="tgrid">${MAXEL.slice(i, i + 6).map(e => { const tr = trend(e, ym), mx = tr.reduce((b, t) => ok(t.max) && (!b || t.max > b.max) ? t : b, null), av = tr.filter(t => ok(t.avg));
        return `<div class="box"><h2 style="margin:0 0 2px">${esc(e.short)}</h2><div class="cap" style="margin:0 0 4px">${mx ? `highest ${f(mx.max, 0)} % in ${ymL(mx.ym)}` : 'no maximum recorded'}${av.length ? ` · average ${f(av.reduce((s, t) => s + t.avg, 0) / av.length, 0)} %` : ''}</div>${trendSVG(tr)}</div>`; }).join('')}</div>
      ${foot('Energy flow and loading', 1, 1)}</section>`);
  }
  return `<style>.dd .lt td,.dd .lt th{padding:4px 4px;font-size:10px}.dd .lt tr.sec td{background:#F1F5F9;font-weight:700;font-size:10.5px;color:${C.ink}}.dd .lt td.a{color:${C.amb};font-weight:700}.dd .lt td.nw{white-space:nowrap}
    .dd .mlb2{height:4px;border-radius:2px;background:${C.grid};margin-top:2px}.dd .mlb2 i{display:block;height:4px;border-radius:2px}
    .dd .tgrid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px}.dd .tgrid .box{padding:8px 10px}</style>` + pages.join('');
}

export function flowXLSX(d, ym) {
  const a = S.audit, x = a.has(d) ? a.day(d) : null, m = monthX(ym), H = s => ({ v: s, s: 2 }), n0 = v => ({ v: ok(v) ? Math.round(v) : '', s: 5 }), n3 = v => ({ v: ok(v) ? +v.toFixed(3) : '', s: 3 });
  const R = loadingRows(x ? d : null, ym);
  const load = [[{ v: `Loading of ICTs and lines · ${ymL(ym)}${x ? ' and ' + fmtDate(d) : ''}`, s: 1 }], [],
    [H('Element'), H('Rating'), H('Day avg MW'), H('Day %'), H('Month avg MW'), H('Month avg %'), H('Max Amp'), H('Max MW'), H('Max %'), H('Date'), H('Time'), H('Load factor %'), H('All-time max Amp'), H('All-time max %')],
    ...R.map(r => [r.e.name, `${r.R.v} ${r.R.u}`, n0(r.dmw), n0(r.dp), n0(r.mmw), n0(r.mp), n0(r.r?.A), n0(r.r?.MW), n0(r.rp), r.r?.date ? fmtDate(r.r.date) : '', r.r?.time || '', n0(r.lf), n0(r.all?.A), n0(r.allp)])];
  const tr0 = trend(MAXEL[0], ym);
  const trs = [[{ v: `Average and maximum loading, % of rating · 12 months to ${ymL(ym)}`, s: 1 }], [],
    [H('Element'), H(''), ...tr0.map(t => H(ymS(t.ym)))],
    ...MAXEL.flatMap(e => { const tr = trend(e, ym); return [[e.short, 'average %', ...tr.map(t => n0(t.avg))], ['', 'maximum %', ...tr.map(t => n0(t.max))]]; })];
  const flow = (lab, X) => [[{ v: lab, s: 1 }], [], [H('Element'), H('Average MW'), H('% of rating'), H('Import register (MU)'), H('Export register (MU)')],
    ...MAXEL.map(e => { const mw = avgMW(e, X), b = e.avg[0].slice(0, -1); return [e.name, n0(mw), n0(avgPct(e, mw)), n3((X.inc[b + 'I'] || 0) / 1000), n3((X.inc[b + 'E'] || 0) / 1000)]; }),
    [], ['Substation loss %', { v: ok(X.bal.SS.loss) ? +X.bal.SS.loss.toFixed(2) : '', s: 3 }], ['400 kV bus loss %', { v: ok(X.bal.B4.loss) ? +X.bal.B4.loss.toFixed(2) : '', s: 3 }], ['220 kV bus loss %', { v: ok(X.bal.B2.loss) ? +X.bal.B2.loss.toFixed(2) : '', s: 3 }]];
  const sheets = [{ name: 'Loading', widths: [30, 10, 11, 8, 13, 12, 10, 10, 8, 13, 8, 12, 15, 14], rows: load }, { name: 'Yearly trend', widths: [16, 12, ...tr0.map(() => 8)], rows: trs }];
  if (x) sheets.push({ name: 'Flow ' + fmtDate(d), widths: [32, 13, 12, 15, 15], rows: flow(`Energy flow · ${fmtDate(d)}`, x) });
  if (m) sheets.push({ name: 'Flow ' + ymL(ym), widths: [32, 13, 12, 15, 15], rows: flow(`Energy flow · average over ${ymL(ym)}`, m) });
  return xlsx(sheets);
}
