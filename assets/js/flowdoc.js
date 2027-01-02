// Download: energy flow and loading. The day's and the month's energy flow drawn for paper, the loading of every
// ICT and line on its rating (average from the energy audit, maximum from the register), and a yearly trend for each.
import { S } from './state.js';
import { fmtDate, LIM } from './engine.js';
import { MAXEL, bayFull, split2 } from './channels.js';
import { esc } from './ui.js';
import { C, nice, header, foot, xlsx, curveSeries, pointLabels } from './download.js';
import { lv, spanLabel } from './lv.js';
import { atDT, atTxt } from './maxload.js';
import { hasMin } from './maxmin.js';
import { monthX, avgMW, avgPct, loadingRows, trend } from './flowdata.js';

const ok = v => v != null && Number.isFinite(v);
const f = (v, dp = 2) => ok(v) ? v.toFixed(dp) : '–';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymL = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const ymS = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(2, 4)}`;
const wd = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'long' });
const lossCls = v => !ok(v) ? '' : Math.abs(v) < LIM.lo ? 'g' : Math.abs(v) >= LIM.hi ? 'r' : '';
const EL = Object.fromEntries(MAXEL.map(e => [e.id, e]));
const T = (x, y, s, st = '', a = 'middle') => `<text x="${x}" y="${y}" text-anchor="${a}" style="font-family:Arimo Rep,Arial,sans-serif;${st}">${esc(String(s))}</text>`;

// ---------- the flow, drawn for paper: lines on top, ICTs between the buses, feeders below ----------
const LINES = [['404', 95], ['407', 235], ['410', 483], ['413', 623]].map(([b, x]) => [b, bayFull(b), x]);
const FEED = [['205', 68], ['206', 184], ['209', 300], ['210', 418], ['211', 534], ['212', 650]].map(([b, x]) => [b, bayFull(b), x]);
const T2 = (x, y, n, st, max) => split2(n, max).map((t, i, a) => T(x, y + (i - a.length + 1) * 12, t, st)).join('');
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
  let s = `<svg viewBox="0 0 718 482" width="100%" class="g">`;
  for (const [b, n, X] of LINES) {
    const v = net(b), into = v >= 0;
    s += T2(X, 24, n, `font-size:11.5px;font-weight:700;fill:${C.ink}`, 20) + T(X, 37, into ? 'import' : 'export', `font-size:9px;fill:${C.ink2}`)
      + `<circle cx="${X}" cy="52" r="5" fill="${into ? C.blue : C.vio}"/>` + wire(X, 58, Y4 - 6, v, into, into ? C.blue : C.vio, avgPct(EL[b], avgMW(EL[b], x)));
  }
  for (const [n, X] of [[1, 330], [2, 540]]) {
    const v = x.ictMW[n - 1], m = (Y4 + Y2) / 2;
    s += `<line x1="${X}" y1="${Y4 + 6}" x2="${X}" y2="${Y2 - 6}" stroke="${C.teal}" stroke-width="${sw(v)}"/>
      <circle cx="${X}" cy="${m - 11}" r="16" fill="#fff" stroke="${C.teal}" stroke-width="2"/><circle cx="${X}" cy="${m + 11}" r="16" fill="#fff" stroke="${C.teal}" stroke-width="2" fill-opacity=".6"/>
      ${T(X - 24, m - 3, `ICT-${n}`, `font-size:12px;font-weight:700;fill:${C.ink}`, 'end')}${T(X - 24, m + 10, '501 MVA 400/220 kV', `font-size:9px;fill:${C.ink2}`, 'end')}
      <rect x="${X + 22}" y="${m - 17}" width="64" height="32" rx="4" fill="#fff" stroke="${C.grid}"/>
      ${T(X + 54, m - 3, `${Math.abs(v).toFixed(0)} MW`, `font-size:11px;font-weight:700;fill:${C.ink}`)}${T(X + 54, m + 10, `${f(x.ictPct[n - 1], 0)} % rating`, `font-size:8.5px;fill:${x.ictPct[n - 1] > 80 ? C.amb : C.ink2}`)}`;
  }
  for (const [b, n, X] of FEED) {
    const v = -net(b), out = v >= 0;
    s += wire(X, Y2 + 6, 424, v, out, out ? C.vio : C.amb, avgPct(EL[b], avgMW(EL[b], x)))
      + `<circle cx="${X}" cy="430" r="5" fill="${out ? C.vio : C.amb}"/>` + T2(X, 461, n, `font-size:10.5px;font-weight:700;fill:${C.ink}`, 16) + T(X, 474, out ? 'export' : 'import', `font-size:9px;fill:${C.ink2}`);
  }
  for (const [k, y, col, lab] of [['B4', Y4, C.blue, '400 kV bus'], ['B2', Y2, C.vio, '220 kV bus']]) {
    const v = x.bal[k];
    s += `<rect x="20" y="${y - 5}" width="678" height="10" rx="5" fill="${col}"/>` + T(22, y - 10, lab, `font-size:11px;font-weight:700;fill:${col}`, 'start')
      + T(696, k === 'B4' ? y + 20 : y - 10, `loss ${f(v.loss)} % · ${f(v.lossMU, 3)} MU`, `font-size:10px;font-weight:700;fill:${Math.abs(v.loss) >= LIM.hi ? C.bad : Math.abs(v.loss) < LIM.lo ? C.good : C.ink2}`, 'end');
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
      return `<tr><td class="l"><b>${esc(e.name)}</b></td><td>${f((X.inc[b + 'I'] || 0) / 1000, 3)}</td><td>${f((X.inc[b + 'E'] || 0) / 1000, 3)}</td><td><b>${f(mw, 0)}</b></td><td class="${p > 80 ? 'a' : ''}">${f(p, 0)}</td><td>${extra.v(e, mw)}</td></tr>`; }).join('')).join('')}</tbody></table>`;
}

// ---------- a yearly trend: maximum and average loading as smooth curves on one % axis ----------
export function trendSVG(tr, { w = 340, h = 168, avg = true, max = true } = {}) {
  const L = 30, R = 8, Tp = 14, B = 20, iw = w - L - R, ih = h - Tp - B, n = tr.length, xw = iw / n;
  const top = Math.max(100, ...tr.map(t => max ? t.max ?? 0 : 0), ...tr.map(t => avg ? t.avg ?? 0 : 0)), A = nice(0, top, 4), y = v => Tp + ih * (1 - v / A.hi), X = i => L + i * xw + xw / 2;
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" class="g">`;
  A.t.forEach(t => { s += `<line x1="${L}" x2="${L + iw}" y1="${y(t)}" y2="${y(t)}" stroke="${C.grid}"/>` + T(L - 4, y(t) + 3, t, `font-size:8px;fill:${C.ink2}`, 'end'); });
  s += `<line x1="${L}" x2="${L + iw}" y1="${y(80)}" y2="${y(80)}" stroke="${C.amb}" stroke-dasharray="4 3"/>` + T(L + 3, y(80) - 3, '80 %', `font-size:8px;fill:${C.amb};font-weight:700`, 'start');
  const mv = tr.map(t => max ? t.max : null), av = tr.map(t => avg ? t.avg : null);
  if (max) s += curveSeries(mv, { X, Y: y, base: y(0), color: C.blue, dotOf: v => v > 80 ? C.amb : C.blue });
  if (avg) s += curveSeries(av, { X, Y: y, base: y(0), color: C.teal, area: !max });
  s += pointLabels([{ vals: mv, Y: y, fmt: v => v.toFixed(0), color: C.ink }, { vals: av, Y: y, fmt: v => v.toFixed(0), color: C.teal }], n, X, xw, Tp, Tp + ih, w > 500 ? 8.5 : 7.5);
  tr.forEach((t, i) => { if (i % 2 === (n - 1) % 2) s += T(X(i).toFixed(1), h - 6, ymS(t.ym), `font-size:8px;fill:${C.ink2}`); });
  return s + `<line x1="${L}" x2="${L + iw}" y1="${y(0)}" y2="${y(0)}" stroke="${C.mute}"/></svg>`;
}

// two bars a row: the month's average and its maximum, on the rating (either can be hidden)
export function pairBars(R, V = lv()) {
  const w = 700, L = 150, Rr = 40, rh = V.avg && V.max ? 22 : 16, Tp = 16, iw = w - L - Rr, h = Tp + R.length * rh + 4, top = Math.max(100, ...R.map(r => V.max ? r.rp ?? 0 : r.mp ?? 0)), A = nice(0, top, 5), X = v => L + iw * v / A.hi;
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" class="g">`;
  A.t.forEach(t => { s += `<line x1="${X(t)}" x2="${X(t)}" y1="${Tp - 4}" y2="${h - 2}" stroke="${C.grid}"/>` + T(X(t), Tp - 6, t + ' %', `font-size:8px;fill:${C.ink2}`); });
  s += `<line x1="${X(80)}" x2="${X(80)}" y1="${Tp - 4}" y2="${h - 2}" stroke="${C.amb}" stroke-dasharray="4 3"/>`;
  R.forEach((r, i) => { const y = Tp + i * rh, y1 = y + 3, y2 = V.avg ? y + 11 : y + 3;
    s += T(L - 8, y + (V.avg && V.max ? 14 : 10), r.e.name, `font-size:9.5px;font-weight:700;fill:${C.ink}`, 'end');
    if (V.avg && ok(r.mp)) s += `<rect x="${L}" y="${y1}" width="${Math.max(1, X(r.mp) - L).toFixed(1)}" height="7" rx="2" fill="${r.mp > 80 ? C.amb : C.teal}"/>` + T(X(r.mp) + 4, y1 + 7, f(r.mp, 0), `font-size:8px;fill:${C.ink2}`, 'start');
    if (V.max && ok(r.rp)) s += `<rect x="${L}" y="${y2}" width="${Math.max(1, X(r.rp) - L).toFixed(1)}" height="7" rx="2" fill="${r.rp > 80 ? C.amb : C.blue}"/>` + T(X(r.rp) + 4, y2 + 7, f(r.rp, 0), `font-size:8px;font-weight:700;fill:${C.ink}`, 'start'); });
  return s + '</svg>';
}

// ---------- the pages ----------
export function flowHTML(d, ym) {
  const a = S.audit, x = a.has(d) ? a.day(d) : null, m = monthX(ym);
  if (!x && !m) return '';
  const pages = [];
  if (x) pages.push(`<section class="pg">${header('Energy flow and loading · the day', fmtDate(d), wd(d), 'Average power over the day, bay by bay')}
    ${kpis(x)}<h2>Energy flow · ${fmtDate(d)}</h2><div class="box">${flowSVG(x)}${legend()}</div>
    <div class="cap">MW is the day's energy ÷ 24 h. "% rating": ICTs on 501 MVA, 400 kV lines on ${a.s.ratingA400} A, 220 kV lines on ${a.s.ratingA220} A, with each element's own power factor from the register (MW and MVAr).</div>
    <h2>Each ICT and line on ${fmtDate(d)}</h2>${(() => { const l7 = a.loading7(d), X7 = { mw: l7.mw }; return elTable(x, { h: '7-day average<small style="display:block;font-weight:400">MW · change</small>', v: (e, mw) => { const w = avgMW(e, X7); return ok(w) && w > 1 ? `${f(w, 0)} · ${mw >= w ? '+' : '−'}${f(Math.abs(100 * (mw - w) / w), 0)} %` : '–'; } }); })()}
    ${foot('Energy flow and loading', 1, 1)}</section>`);
  if (m) pages.push(`<section class="pg">${header('Energy flow and loading · the month', ymL(ym), 'Month average', `${m.days} day${m.days > 1 ? 's' : ''} of readings`)}
    ${kpis(m)}<h2>Energy flow · average over ${ymL(ym)}</h2><div class="box">${flowSVG(m)}${legend()}</div>
    <div class="cap">MW is the month's energy ÷ the hours of its audit days. Losses are for the whole month.</div>
    <h2>Each ICT and line over ${ymL(ym)}</h2>${elTable(m, { h: 'Maximum<small style="display:block;font-weight:400">MW · load factor</small>', v: (e, mw) => { const r = S.maxload.find(q => q.el === e.id && q.ym === ym); return r && ok(r.MW) ? `${f(r.MW, 0)} · ${ok(mw) && r.MW > 0 ? f(100 * mw / r.MW, 0) + ' %' : '–'}` : '–'; } })}
    ${foot('Energy flow and loading', 1, 1)}</section>`);
  const R = loadingRows(x ? d : null, ym), V = lv();
  const grp = [...new Set(MAXEL.map(e => e.grp))];
  const bar = (p, col) => ok(p) ? `<div class="mlb2"><i style="width:${Math.min(100, p).toFixed(0)}%;background:${p > 80 ? C.amb : col}"></i></div>` : '';
  pages.push(`<section class="pg">${header('Energy flow and loading · loading', 'Loading of ICTs and lines', ymL(ym), x ? `and ${fmtDate(d)}` : '')}
    <div class="say">Average loading is the element's energy in both directions from the energy audit, on its rating. Maximum loading is the highest amps of the month from the maximum loading register. Load factor = month average ÷ month maximum MW.</div>
    ${(() => { const G = []; // column groups: [title, [[sub, cell]]]
      G.push(['', [['Element', r => `<b>${esc(r.e.name)}</b>`, 'l'], ['Rating', r => `${r.R.v} ${r.R.u}`, 'nw']]]);
      if (V.avg) G.push([x ? fmtDate(d) : 'Day', [['MW', r => f(r.dmw, 0)], ['%', r => f(r.dp, 0)]]], [`${ymL(ym)} average`, [['MW', r => `<b>${f(r.mmw, 0)}</b>`], ['%', r => f(r.mp, 0) + bar(r.mp, C.teal)]]]);
      if (V.max) G.push([`${ymL(ym)} maximum`, [['Amp', r => `<b>${f(r.r?.A, 0)}</b>`], ['MW', r => f(r.r?.MW, 0)], ['%', r => f(r.rp, 0) + bar(r.rp, C.blue), r => r.rp > 80 ? 'a' : ''], ['When', r => r.r ? atDT(r.r, false) : '–', 'nw']]]);
      if (V.max && R.some(r => hasMin(r.r))) G.push(['Minimum', [['Amp', r => f(r.r?.mnA, 0)], ['MW', r => f(r.r?.mnMW, 0)]]]);
      if (V.avg && V.max) G.push(['', [['Load factor', r => ok(r.lf) ? f(r.lf, 0) + ' %' : '–', 'nw']]]);
      if (V.max) G.push([`Highest · ${spanLabel()}`, [['Amp', r => f(r.all?.A, 0)], ['%', r => f(r.allp, 0)]]]);
      const cols = G.flatMap(g => g[1].map(c => ({ g: g[0], c }))), nc = cols.length;
      const h1 = G.map(g => g[0] ? `<th colspan="${g[1].length}">${g[0]}</th>` : g[1].map(c => `<th rowspan="2"${c[2] === 'l' ? ' class="l"' : ''}>${c[0]}</th>`).join('')).join('');
      const h2 = cols.filter(c => c.g).map(c => `<th>${c.c[0]}</th>`).join('');
      return `<table class="lt"><thead><tr>${h1}</tr><tr>${h2}</tr></thead><tbody>${grp.map(g => `<tr class="sec"><td class="l" colspan="${nc}">${esc(g)}</td></tr>` + R.filter(r => r.e.grp === g).map(r => `<tr>${cols.map(({ c }) => { const k = typeof c[2] === 'function' ? c[2](r) : c[2] || ''; return `<td${k ? ` class="${k}"` : ''}>${c[1](r)}</td>`; }).join('')}</tr>`).join('')).join('')}</tbody></table>`; })()}
    ${S.maxload.length ? '' : '<div class="cap">The maximum loading register is empty: import it on the Maximum loading page.</div>'}
    <h2>${V.avg && V.max ? 'Average and maximum' : V.avg ? 'Average' : 'Maximum'} loading · ${ymL(ym)}</h2><div class="box">${pairBars(R, V)}<div class="dlg">${V.avg ? `<span><i style="background:${C.teal}"></i>Month average, % of rating</span>` : ''}${V.max ? `<span><i style="background:${C.blue}"></i>Month maximum, % of rating</span>` : ''}<span><i style="background:${C.amb}"></i>above 80 %</span></div></div>
    ${foot('Energy flow and loading', 1, 1)}</section>`);
  // the yearly trend, six elements a page
  for (let i = 0; i < MAXEL.length; i += 6) {
    pages.push(`<section class="pg">${header('Energy flow and loading · yearly trend', 'Loading, month by month', `12 months to ${ymL(ym)}`, V.avg && V.max ? 'maximum and average, % of rating' : V.avg ? 'average, % of rating' : 'maximum, % of rating')}
      <div class="dlg">${V.max ? `<span><i style="background:${C.blue}"></i>Maximum loading, % of rating</span><span><i style="background:${C.amb}"></i>Maximum above 80 %</span>` : ''}${V.avg ? `<span><i style="background:${C.teal}"></i>Average loading, % of rating</span>` : ''}</div>
      <div class="tgrid">${MAXEL.slice(i, i + 6).map(e => { const tr = trend(e, ym), mx = tr.reduce((b, t) => ok(t.max) && (!b || t.max > b.max) ? t : b, null), av = tr.filter(t => ok(t.avg));
        return `<div class="box"><h2 style="margin:0 0 2px">${esc(e.name)}</h2><div class="cap" style="margin:0 0 4px">${V.max ? mx ? `highest ${f(mx.max, 0)} % in ${ymL(mx.ym)}` : 'no maximum recorded' : ''}${V.avg && av.length ? `${V.max ? ' · ' : ''}average ${f(av.reduce((s, t) => s + t.avg, 0) / av.length, 0)} %` : ''}</div>${trendSVG(tr, V)}</div>`; }).join('')}</div>
      ${foot('Energy flow and loading', 1, 1)}</section>`);
  }
  return `<style>.dd .lt td,.dd .lt th{padding:4px 4px;font-size:10px}.dd .lt tr.sec td{background:#F1F5F9;font-weight:700;font-size:10.5px;color:${C.ink}}.dd .lt td.a{color:${C.amb};font-weight:700}.dd .lt td.nw{white-space:nowrap}
    .dd .mlb2{height:4px;border-radius:2px;background:${C.grid};margin-top:2px}.dd .mlb2 i{display:block;height:4px;border-radius:2px}
    .dd .tgrid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px}.dd .tgrid .box{padding:8px 10px}</style>` + pages.join('');
}

export function flowXLSX(d, ym) {
  const a = S.audit, x = a.has(d) ? a.day(d) : null, m = monthX(ym), H = s => ({ v: s, s: 2 }), n0 = v => ({ v: ok(v) ? Math.round(v) : '', s: 5 }), n3 = v => ({ v: ok(v) ? +v.toFixed(3) : '', s: 3 });
  const R = loadingRows(x ? d : null, ym), V = lv();
  // [heading, width, cell, shown]
  const LC = [['Element', 30, r => r.e.name, 1], ['Rating', 10, r => `${r.R.v} ${r.R.u}`, 1], ['Day avg MW', 11, r => n0(r.dmw), V.avg], ['Day %', 8, r => n0(r.dp), V.avg], ['Month avg MW', 13, r => n0(r.mmw), V.avg], ['Month avg %', 12, r => n0(r.mp), V.avg],
    ['Max Amp', 10, r => n0(r.r?.A), V.max], ['Max MW', 10, r => n0(r.r?.MW), V.max], ['Max %', 8, r => n0(r.rp), V.max], ['When', 24, r => r.r ? atTxt(r.r, false) : '', V.max],
    ['Load factor %', 12, r => n0(r.lf), V.avg && V.max], [`Highest (${spanLabel()}) Amp`, 18, r => n0(r.all?.A), V.max], [`Highest (${spanLabel()}) %`, 18, r => n0(r.allp), V.max]].filter(c => c[3]);
  const load = [[{ v: `Loading of ICTs and lines · ${ymL(ym)}${x ? ' and ' + fmtDate(d) : ''}`, s: 1 }], [],
    LC.map(c => H(c[0])), ...R.map(r => LC.map(c => c[2](r)))];
  const tr0 = trend(MAXEL[0], ym);
  const trs = [[{ v: `${V.avg && V.max ? 'Average and maximum' : V.avg ? 'Average' : 'Maximum'} loading, % of rating · 12 months to ${ymL(ym)}`, s: 1 }], [],
    [H('Element'), H(''), ...tr0.map(t => H(ymS(t.ym)))],
    ...MAXEL.flatMap(e => { const tr = trend(e, ym), out = []; if (V.avg) out.push([e.name, 'average %', ...tr.map(t => n0(t.avg))]); if (V.max) out.push([V.avg ? '' : e.name, 'maximum %', ...tr.map(t => n0(t.max))]); return out; })];
  const flow = (lab, X) => [[{ v: lab, s: 1 }], [], [H('Element'), H('Average MW'), H('% of rating'), H('Import register (MU)'), H('Export register (MU)')],
    ...MAXEL.map(e => { const mw = avgMW(e, X), b = e.avg[0].slice(0, -1); return [e.name, n0(mw), n0(avgPct(e, mw)), n3((X.inc[b + 'I'] || 0) / 1000), n3((X.inc[b + 'E'] || 0) / 1000)]; }),
    [], ['Substation loss %', { v: ok(X.bal.SS.loss) ? +X.bal.SS.loss.toFixed(2) : '', s: 3 }], ['400 kV bus loss %', { v: ok(X.bal.B4.loss) ? +X.bal.B4.loss.toFixed(2) : '', s: 3 }], ['220 kV bus loss %', { v: ok(X.bal.B2.loss) ? +X.bal.B2.loss.toFixed(2) : '', s: 3 }]];
  const sheets = [{ name: 'Loading', widths: LC.map(c => c[1]), rows: load }, { name: 'Yearly trend', widths: [30, 12, ...tr0.map(() => 8)], rows: trs }];
  if (x) sheets.push({ name: 'Flow ' + fmtDate(d), widths: [32, 13, 12, 15, 15], rows: flow(`Energy flow · ${fmtDate(d)}`, x) });
  if (m) sheets.push({ name: 'Flow ' + ymL(ym), widths: [32, 13, 12, 15, 15], rows: flow(`Energy flow · average over ${ymL(ym)}`, m) });
  return xlsx(sheets);
}
