// Reports hub: the month read like an analyst would. A headline with the load factor,
// four findings picked from the data, the load profile (duration curve, weekdays, months), a loading league,
// where the energy comes from and goes to, and a card for every element.
import { esc, icon } from './ui.js';
import { fmtDate } from './engine.js';
import { spark, ring } from './chart.js';

const ok = v => v != null && Number.isFinite(v);
const f = (v, dp = 2) => ok(v) ? v.toFixed(dp) : '–';

const sevP = p => !ok(p) ? '' : p > 90 ? 'bad' : p > 70 ? 'warn' : 'good';
const PAL = ['#0ea5a4', '#2563eb', '#16a34a', '#ca8a04', '#ea580c', '#0891b2', '#65a30d', '#d97706', '#0284c7', '#4d7c0f'];

function deltaPct(now, then) {
  if (!ok(now) || !ok(then) || Math.abs(then) < 1) return '';
  const d = 100 * (now - then) / Math.abs(then);
  return `<span class="rh-d ${d > 0.5 ? 'up' : d < -0.5 ? 'dn' : ''}">${d > 0.5 ? '▲' : d < -0.5 ? '▼' : '='} ${Math.abs(d).toFixed(1)} %</span>`;
}
function deltaPts(now, then, dp = 2) {
  const u = dp === 'pts' ? ' pts' : '';
  if (!ok(now) || !ok(then)) return '';
  const d = now - then;
  if (Math.abs(d) < 0.005) return '<span class="rh-d">same as before</span>';
  if (dp === 'pts') dp = 2;
  return `<span class="rh-d ${d > 0.005 ? 'up' : d < -0.005 ? 'dn' : ''}">${d > 0.005 ? '▲' : d < -0.005 ? '▼' : '='} ${Math.abs(d).toFixed(dp)}${u}</span>`;
}

/** The hub body. ctx: { ENT, byId, sum, pv, ym, ymLabel, label (month text), nDays, upto, recent, metric, nMax, nFlag } */
export function hubHTML(c) {
  const { ENT, byId, sum, pv, ym, nDays, upto, recent, metric, nMax, nFlag, trend = [], days = [] } = c, ss = sum.ss, pss = pv?.ss;
  const perDay = (o, k) => o && o.n ? o[k] / o.n : null;
  const rated = ENT.filter(e => ok(sum[e.id].ap)).sort((p, q) => sum[q.id].ap - sum[p.id].ap);
  const busy = rated[0], pkd = ENT.filter(e => ok(sum[e.id].pp)).sort((p, q) => sum[q.id].pp - sum[p.id].pp)[0];
  const lossy = ['b4', 'b2', 'ict1', 'ict2'].filter(i => ok(sum[i].loss)).sort((p, q) => Math.abs(sum[q].loss) - Math.abs(sum[p].loss))[0];
  const bays = ENT.filter(e => e.kind === 'bay');
  const mover = pv ? bays.filter(e => ok(sum[e.id].med) && ok(pv[e.id].med) && pv[e.id].med > 5).map(e => ({ e, d: 100 * (sum[e.id].med - pv[e.id].med) / pv[e.id].med })).sort((p, q) => Math.abs(q.d) - Math.abs(p.d))[0] : null;
  // the substation's daily average load through the month: load factor, peak day, steadiest and most variable bays
  const dl = days.map(o => ({ d: o.d, mw: o.x ? metric(byId.ss, o.x)?.mw : null })).filter(o => ok(o.mw));
  const pk = dl.reduce((p, q) => !p || q.mw > p.mw ? q : p, null), lw = dl.reduce((p, q) => !p || q.mw < p.mw ? q : p, null);
  const LF = pk && pk.mw > 0 && ok(ss.mw) ? 100 * ss.mw / pk.mw : null;
  const cv = e => { const v = days.map(o => o.x ? metric(e, o.x) : null).filter(Boolean).map(m => Math.abs(e.kind === 'bay' ? m.smw : m.mw)).filter(ok); if (v.length < 5) return null; const a = v.reduce((p, q) => p + q, 0) / v.length; if (a < 5) return null; return 100 * Math.sqrt(v.reduce((p, q) => p + (q - a) ** 2, 0) / v.length) / a; };
  const varb = ENT.filter(e => e.kind === 'bay').map(e => ({ e, v: cv(e) })).filter(x => ok(x.v)).sort((p, q) => q.v - p.v)[0];


  // the headline
  const say = `The substation took in <b>${f(ss.I, 3)} MU</b> and sent out <b>${f(ss.O, 3)} MU</b>.`
    + (pk ? ` The busiest day was <b>${fmtDate(pk.d)}</b> at <b>${f(pk.mw, 0)} MW</b> average${lw && lw !== pk ? `, the lightest ${fmtDate(lw.d)} at ${f(lw.mw, 0)} MW` : ''}.` : '')
    + ` Average load was <b>${f(ss.mw, 0)} MW</b>${pss && ok(pss.mw) ? ` (${ss.mw >= pss.mw ? 'up' : 'down'} ${Math.abs(100 * (ss.mw - pss.mw) / pss.mw).toFixed(1)} % on the month before)` : ''}.`
    + (busy ? ` ${esc(busy.name)} worked hardest on average at <b>${f(sum[busy.id].ap, 0)} %</b> of its rating` : '')
    + (pkd ? `${busy ? ', and' : ''} ${esc(pkd.name)} reached the highest maximum at <b>${f(sum[pkd.id].pp, 0)} %</b>.` : busy ? '.' : '')
    + (nFlag ? ` ${nFlag} maximum-loading entr${nFlag > 1 ? 'ies need' : 'y needs'} a look.` : '');
  const hero = `<section class="rh-hero card">
    <div class="rh-hl"><span class="rh-eye">${icon('spark')} Month at a glance</span><h2>${esc(c.label)}</h2><p class="rh-say">${say}</p>
      <div class="rh-kp">
        <a href="#/card/ss/${ym}"><span>Energy in</span><b class="num">${f(ss.I, 2)}<small> MU</small></b>${deltaPct(perDay(ss, 'I'), perDay(pss, 'I'))}</a>
        <a href="#/card/ss/${ym}"><span>Energy out</span><b class="num">${f(ss.O, 2)}<small> MU</small></b>${deltaPct(perDay(ss, 'O'), perDay(pss, 'O'))}</a>
        <a href="#/card/ss/${ym}"><span>Average load</span><b class="num">${f(ss.mw, 0)}<small> MW</small></b>${deltaPct(ss.mw, pss?.mw)}</a>
        <a href="#/card/ss/${ym}"><span>Peak day load</span><b class="num">${pk ? f(pk.mw, 0) : '–'}<small> MW</small></b>${pk ? `<span class="rh-d">${fmtDate(pk.d)}</span>` : ''}</a>
      </div></div>
    <a class="rh-ring" href="#/card/ss/${ym}" aria-label="Load factor ${f(LF, 0)} %">
      ${ring({ v: LF, dp: 0, unit: '%', frac: ok(LF) ? LF / 100 : 0, color: 'var(--a1)', label: 'load factor', foot: ok(LF) ? `peak day ${f(pk.mw, 0)} MW` : '' })}</a>
  </section>`;

  // four findings
  const ins = [
    varb && { ic: 'report', lab: 'Most variable bay', cls: varb.v > 35 ? 'warn' : 'info', name: varb.e.name, val: f(varb.v, 0), u: '% day-to-day swing', foot: `spread of daily average MW around the month's mean`, href: `#/card/${varb.e.id}/${ym}` },
    busy && { ic: 'gauge', lab: 'Most loaded on average', cls: sevP(sum[busy.id].ap), name: busy.name, val: f(sum[busy.id].ap, 0), u: '% of rating', foot: `${f(sum[busy.id].mw, 0)} MW average`, href: `#/card/${busy.id}/${ym}` },
    { ic: 'bolt', lab: 'Highest maximum', cls: pkd ? sevP(sum[pkd.id].pp) : '', name: pkd ? pkd.name : 'Not entered', val: pkd ? f(sum[pkd.id].pp, 0) : '–', u: '% of rating', foot: pkd ? `from the maximum loading register${nFlag ? ` · ${nFlag} to check` : ''}` : `${nMax} elements entered`, href: `#/maxload/${ym}` },
    mover && { ic: 'report', lab: 'Biggest change', cls: Math.abs(mover.d) > 25 ? 'warn' : 'info', name: mover.e.name, val: `${mover.d >= 0 ? '+' : '−'}${Math.abs(mover.d).toFixed(0)}`, u: '% typical MW', foot: `typical day ${f(pv[mover.e.id].med, 0)} → ${f(sum[mover.e.id].med, 0)} MW against the month before`, href: `#/card/${mover.e.id}/${ym}` },
  ].filter(Boolean);
  const insH = `<div class="rh-ins">${ins.map(x => `<a class="rh-in card ${x.cls}" href="${x.href}"><span class="rh-ic">${icon(x.ic)}</span><span class="rh-lab">${x.lab}</span><b class="rh-nm">${esc(x.name)}</b><span class="rh-val"><b class="num">${x.val}</b><small>${x.u}</small></span><span class="rh-ft">${x.foot}</span></a>`).join('')}</div>`;

  // load profile: duration curve of the month's days, the week's rhythm and energy per day over the months
  const ldc = (() => { const v = dl.map(o => o.mw).sort((p, q) => q - p); if (v.length < 2) return '<p class="muted">Not enough days yet.</p>';
    const W = 420, H = 170, pl = 40, pr = 10, pt = 12, pb = 24, w = W - pl - pr, h = H - pt - pb, mx = Math.ceil(v[0] * 1.08 / 50) * 50, mn = Math.max(0, Math.floor(v.at(-1) * 0.85 / 50) * 50);
    const X = k => pl + w * k / (v.length - 1), Y = m => pt + h - h * (m - mn) / (mx - mn || 1), a = ss.mw;
    const pts = v.map((m, k) => `${X(k).toFixed(1)},${Y(m).toFixed(1)}`).join(' ');
    const ticks = [mn, (mn + mx) / 2, mx].map(t => `<line x1="${pl}" x2="${W - pr}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}" class="g"/><text x="${pl - 6}" y="${(Y(t) + 4).toFixed(1)}" text-anchor="end">${Math.round(t)}</text>`).join('');
    return `<svg class="rh-ldc" viewBox="0 0 ${W} ${H}" role="img" aria-label="Load duration curve">${ticks}
      <polygon points="${pl},${Y(mn).toFixed(1)} ${pts} ${W - pr},${Y(mn).toFixed(1)}" class="ar"/><polyline points="${pts}" class="ln"/>
      ${ok(a) ? `<line x1="${pl}" x2="${W - pr}" y1="${Y(a).toFixed(1)}" y2="${Y(a).toFixed(1)}" class="av"/><text x="${W - pr}" y="${(Y(a) - 5).toFixed(1)}" text-anchor="end" class="avt">average ${Math.round(a)} MW</text>` : ''}
      <text x="${pl}" y="${H - 6}">busiest day</text><text x="${W - pr}" y="${H - 6}" text-anchor="end">lightest · ${v.length} days</text></svg>`; })();
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], wk = DOW.map(() => []);
  dl.forEach(o => wk[new Date(o.d + 'T00:00:00').getDay()].push(o.mw));
  const wa = wk.map(a => a.length ? a.reduce((p, q) => p + q, 0) / a.length : null), wmx = Math.max(1, ...wa.filter(ok)), wmn = Math.min(...wa.filter(ok));
  const wkH = [1, 2, 3, 4, 5, 6, 0].map(i => `<span title="${DOW[i]} · ${wk[i].length} day${wk[i].length === 1 ? '' : 's'}"><b class="num">${ok(wa[i]) ? Math.round(wa[i]) : '–'}</b><i style="height:${ok(wa[i]) ? (12 + 88 * (wa[i] - wmn * 0.9) / (wmx - wmn * 0.9 || 1)).toFixed(0) : 0}%" class="${wa[i] === wmx ? 'hi' : ''}"></i><small>${DOW[i]}</small></span>`).join('');
  const mt = trend.filter(t => t.n).map(t => ({ ym: t.ym, v: t.I / t.n })), mmx = Math.max(0.001, ...mt.map(t => t.v));
  const profCard = `<section class="card rh-box"><h3>${icon('report')} Load profile<span class="sp"></span><span class="small muted">substation, daily average MW</span></h3>
    <div class="rh-mxh"><b>Load duration curve</b><span class="small muted">days sorted from busiest to lightest${ok(LF) ? ` · load factor ${f(LF, 0)} %` : ''}</span></div>${ldc}
    <div class="rh-mxh" style="margin-top:12px"><b>Day-of-week rhythm</b><span class="small muted">average MW by weekday</span></div><div class="rh-wk">${wkH}</div>
    ${mt.length > 1 ? `<div class="rh-tr"><div class="rh-mxh"><b>Energy per day, last ${mt.length} months</b><span class="small muted">MU imported per day</span></div>
      <div class="rh-cols">${mt.map(t => `<a href="#/cards/${t.ym}" class="${t.ym === ym ? 'on' : ''}" title="${t.ym} · ${t.v.toFixed(2)} MU a day"><b class="num">${t.v.toFixed(1)}</b><i style="height:${(100 * t.v / mmx).toFixed(0)}%"></i><small>${t.ym.slice(5)}</small></a>`).join('')}</div></div>` : ''}</section>`;

  // loading league
  const lg = rated.map((e, k) => { const s = sum[e.id];
    return `<a class="rh-lg" href="#/card/${e.id}/${ym}"><span class="rk">${k + 1}</span><span class="n">${esc(e.name)}</span><span class="tl-bar"><i class="${s.ap > 80 ? 'warn' : ''}" style="width:${Math.min(100, s.ap).toFixed(1)}%"></i>${ok(s.pp) ? `<u class="${s.pp > 80 ? 'warn' : ''}" style="left:${Math.min(100, s.pp).toFixed(1)}%"></u>` : ''}</span><span class="v"><b class="num">${f(s.ap, 0)} %</b>${ok(s.pp) ? `<small>peak ${f(s.pp, 0)} %</small>` : ''}</span></a>`; }).join('');
  const leagueCard = `<section class="card rh-box"><h3>${icon('gauge')} Loading league<span class="sp"></span><span class="small muted">average on rating · mark = month's maximum</span></h3><div class="rh-lgs">${lg || '<p class="muted">No ratings.</p>'}</div></section>`;

  // where energy comes from and goes to
  const mix = (title, parts) => { const t = parts.reduce((p, q) => p + q.v, 0) || 1;
    return `<div class="rh-mx"><div class="rh-mxh"><b>${title}</b><span class="small muted">${f(t, 2)} MU</span></div><div class="rh-stack">${parts.map((p, k) => `<i style="width:${(100 * p.v / t).toFixed(2)}%;background:${PAL[k % PAL.length]}" title="${esc(p.name)} · ${f(p.v, 3)} MU · ${(100 * p.v / t).toFixed(1)} %"></i>`).join('')}</div>
      <ul class="rh-leg">${parts.map((p, k) => `<li><i style="background:${PAL[k % PAL.length]}"></i><span>${esc(p.name)}</span><b class="num">${(100 * p.v / t).toFixed(1)} %</b></li>`).join('')}</ul></div>`; };
  const t12 = (sum.ict1.I || 0) + (sum.ict2.I || 0) || 1, s1 = 100 * (sum.ict1.I || 0) / t12;
  const lossMU = (ss.I || 0) - (ss.O || 0);
  const mixCard = `<section class="card rh-box rh-mix"><h3>${icon('bolt')} Where the energy comes from and goes to<span class="sp"></span><span class="small muted">width = the month's MU · hover a band</span></h3>
    <div class="sk-sum"><span><i class="k in"></i>In <b class="num">${f(ss.I, 3)}</b> MU</span><span><i class="k out"></i>Out <b class="num">${f(ss.O, 3)}</b> MU</span><span><i class="k ls"></i>${lossMU >= 0 ? 'Loss' : 'Gain'} <b class="num">${f(Math.abs(lossMU), 3)}</b> MU</span></div>
    <div class="sk-wrap">${sankey(bays.map(e => ({ id: e.id, name: e.name, grp: e.grp, v: sum[e.id].I || 0 })), bays.map(e => ({ id: e.id, name: e.name, grp: e.grp, v: sum[e.id].O || 0 })), lossMU, ym)}</div>
    <div class="rh-ict"><div class="rh-mxh"><b>ICT-1 and ICT-2 sharing</b><span class="small ${Math.abs(s1 - 50) > 5 ? 'warn-t' : 'muted'}">${Math.abs(s1 - 50) > 5 ? 'uneven: check meters or outages' : 'even, as twins should be'}</span></div>
      <div class="rh-two"><i style="width:${s1.toFixed(1)}%"><span>ICT-1 ${s1.toFixed(1)} %</span></i><i style="width:${(100 - s1).toFixed(1)}%"><span>ICT-2 ${(100 - s1).toFixed(1)} %</span></i></div></div></section>`;

  // a card for every element, with a filter
    const tile = e => { const s = sum[e.id], p = pv?.[e.id], sv = recent.map(x => { const m = metric(e, x); return m ? (e.kind === 'bay' ? m.smw : m.mw) : null; }), net = s.I - s.O;
    const chip = ok(s.ap) ? `<span class="status ${sevP(s.ap)}">${f(s.ap, 0)} % of rating</span>` : `<span class="status info">${net >= 0 ? 'net import' : 'net export'}</span>`;
    return `<a class="rt card" data-g="${esc(e.grp)}" href="#/card/${e.id}/${ym}" style="--c:${e.color}"><span class="rt-h"><span class="rt-k">${esc(e.grp)}</span>${chip}</span>
      <b class="rt-n">${esc(e.name)}</b><span class="rt-v"><b class="num">${f(s.mw, 0)}</b><small>MW average</small>${deltaPct(s.mw, p?.mw)}</span>
      ${ok(s.ap) ? `<span class="rt-ld"><span class="tl-bar"><i class="${s.ap > 80 ? 'warn' : ''}" style="width:${Math.min(100, s.ap).toFixed(1)}%"></i>${ok(s.pp) ? `<u style="left:${Math.min(100, s.pp).toFixed(1)}%"></u>` : ''}</span><small>${f(s.ap, 0)} % avg${ok(s.pp) ? ` · ${f(s.pp, 0)} % peak` : ''}</small></span>` : `<span class="rt-ld"><small>${f(s.I, 3)} MU in · ${f(s.O, 3)} MU out</small></span>`}
      <span class="rt-sp">${spark(sv, { color: e.color, h: 36 })}</span></a>`; };
  const SECS = [['Substation and buses', ['Substation', 'Buses']], ['ICTs', ['Transformers']], ['400 kV lines', ['400 kV lines']], ['220 kV feeders', ['220 kV feeders']]];
  const left = ENT.filter(e => !SECS.some(x => x[1].includes(e.grp)));
  if (left.length) SECS.push(['Others', [...new Set(left.map(e => e.grp))]]);
  const secs = SECS.map(([t, gs], k) => { const L = ENT.filter(e => gs.includes(e.grp)); return L.length ? `<div class="rt-sec" id="rts-${k}"><h4>${esc(t)}<span class="muted">${L.length}</span></h4><div class="rt-grid">${L.map(tile).join('')}</div></div>` : ''; }).join('');
  const tiles = `<section class="rh-all"><div class="rh-allh"><h3>${icon('cards')} Every element</h3><nav class="rh-flt" aria-label="Jump to">${SECS.map(([t], k) => `<button type="button" data-j="rts-${k}">${esc(t)}</button>`).join('')}</nav></div>${secs}</section>`;

  return hero + insH + `<div class="rh-two-col">${profCard}${leagueCard}</div>` + mixCard + tiles;
}

export function wireHub(main) {
  main.querySelectorAll('.rh-flt [data-j]').forEach(b => b.onclick = () => document.getElementById(b.dataset.j)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
}

// Energy in and out as a flow picture: every bay that brought energy in on the left, every bay that took it
// out on the right, all meeting in the substation; the loss leaves as a red band. Band width = MU.
const SKC = { '400 kV lines': ['#0d9488', '#14b8a6', '#0f766e', '#2dd4bf', '#115e59'], '220 kV feeders': ['#d97706', '#f59e0b', '#b45309', '#ea580c', '#c2410c', '#fbbf24', '#92400e'] };
function sankey(src0, dst0, lossMU, ym) {
  const cnt = {}, col = p => { const L = SKC[p.grp] || PAL, k = cnt[p.grp] = (cnt[p.grp] ?? -1) + 1; return L[k % L.length]; };
  const src = src0.filter(p => p.v > 0.0005).sort((p, q) => q.v - p.v), dst = dst0.filter(p => p.v > 0.0005).sort((p, q) => q.v - p.v);
  src.forEach(p => p.c = col(p)); Object.keys(cnt).forEach(k => delete cnt[k]); dst.forEach(p => p.c = col(p));
  if (lossMU > 0.0005) dst.push({ id: 'ss', name: 'Loss in the substation', v: lossMU, c: '#dc2626', loss: true });
  else if (lossMU < -0.0005) src.push({ id: 'ss', name: 'Metered gain (meter error)', v: -lossMU, c: '#94a3b8', loss: true });
  const T = Math.max(src.reduce((a, p) => a + p.v, 0), dst.reduce((a, p) => a + p.v, 0)) || 1;
  const n = Math.max(src.length, dst.length), SLOT = 34, GAP = 6, Hn = Math.max(300, n * SLOT), k = (Hn - GAP * (n - 1)) / T * 0.82;
  const W = 1000, xl = 262, xr = 738, xc = 500, cw = 22, top = 16, H = Hn + top * 2;
  const place = L => { let y = top; const tot = L.reduce((a, p) => a + Math.max(p.v * k, 2), 0) + Math.max(0, (L.length - 1)) * GAP, free = Hn - tot;
    const pad = L.length > 1 ? GAP + Math.max(0, free) / (L.length - 1) : 0; if (L.length === 1) y = top + (Hn - L[0].v * k) / 2;
    L.forEach(p => { p.h = Math.max(p.v * k, 2); p.y = y; y += p.h + pad; }); };
  place(src); place(dst);
  const ch = T * k, cy = top + (Hn - ch) / 2;
  let a = cy, b = cy; src.forEach(p => { p.cy = a; a += p.h; }); dst.forEach(p => { p.cy = b; b += p.h; });
  const rib = (x1, y1, x2, y2, h) => { const m = (x1 + x2) / 2; return `M${x1} ${y1.toFixed(1)} C${m} ${y1.toFixed(1)} ${m} ${y2.toFixed(1)} ${x2} ${y2.toFixed(1)} L${x2} ${(y2 + h).toFixed(1)} C${m} ${(y2 + h).toFixed(1)} ${m} ${(y1 + h).toFixed(1)} ${x1} ${(y1 + h).toFixed(1)}Z`; };
  const mid = (x1, y1, x2, y2) => { const m = (x1 + x2) / 2; return `M${x1} ${y1.toFixed(1)} C${m} ${y1.toFixed(1)} ${m} ${y2.toFixed(1)} ${x2} ${y2.toFixed(1)}`; };
  const pc = v => (100 * v / T).toFixed(1), LG = 34;
  let Hb = H; [src, dst].forEach(L => { let prev = -1e9; L.forEach(p => { p.ly = Math.max(p.y + p.h / 2, prev + LG); prev = p.ly; }); Hb = Math.max(Hb, prev + 22); });
  const href = p => p.loss ? `#/card/ss/${ym}` : `#/card/${p.id}/${ym}`;
  const lab = (p, right) => { const x = right ? xr + 30 : xl - 30, ty = p.ly, nm = p.name.length > 30 ? p.name.slice(0, 29) + '…' : p.name;
    return `<text x="${x}" y="${(ty - 3).toFixed(1)}" text-anchor="${right ? 'start' : 'end'}" class="sk-n">${esc(nm)}</text><text x="${x}" y="${(ty + 13).toFixed(1)}" text-anchor="${right ? 'start' : 'end'}" class="sk-v">${f(p.v, 3)} MU · ${pc(p.v)} %</text>`; };
  const band = (p, right) => { const d = right ? rib(xc + cw / 2, p.cy, xr, p.y, p.h) : rib(xl, p.y, xc - cw / 2, p.cy, p.h), m = right ? mid(xc + cw / 2, p.cy + p.h / 2, xr, p.y + p.h / 2) : mid(xl, p.y + p.h / 2, xc - cw / 2, p.cy + p.h / 2);
    return `<a href="${href(p)}" class="sk-r${p.loss ? ' sk-loss' : ''}"><title>${esc(p.name)} · ${right ? 'out' : 'in'} ${f(p.v, 3)} MU (${pc(p.v)} %)</title>
      <path d="${d}" fill="url(#skg-${right ? 'o' : 'i'}-${p.id})"/>${p.h > 3 ? `<path d="${m}" class="sk-p" style="stroke-width:${Math.min(4, Math.max(1.2, p.h / 6)).toFixed(1)}px"/>` : ''}
      <rect x="${right ? xr : xl - 12}" y="${p.y.toFixed(1)}" width="12" height="${p.h.toFixed(1)}" rx="3" fill="${p.c}"/>
      <path class="sk-ld" d="M${right ? xr + 14 : xl - 14} ${(p.y + p.h / 2).toFixed(1)} L${right ? xr + 26 : xl - 26} ${(p.ly - 4).toFixed(1)}" stroke="${p.c}"/>${lab(p, right)}</a>`; };
  const grads = [...src.map(p => `<linearGradient id="skg-i-${p.id}" x1="0" x2="1"><stop offset="0" stop-color="${p.c}" stop-opacity=".75"/><stop offset="1" stop-color="${p.c}" stop-opacity=".35"/></linearGradient>`),
    ...dst.map(p => `<linearGradient id="skg-o-${p.id}" x1="0" x2="1"><stop offset="0" stop-color="${p.c}" stop-opacity=".35"/><stop offset="1" stop-color="${p.c}" stop-opacity=".75"/></linearGradient>`)].join('');
  return `<svg class="sk" viewBox="0 0 ${W} ${Hb.toFixed(0)}" role="img" aria-label="Energy in and out of the substation"><defs>${grads}<linearGradient id="skc" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--a2)"/><stop offset="1" stop-color="var(--a1)"/></linearGradient></defs>
    <text x="${xl - 6}" y="11" text-anchor="end" class="sk-h">COMES IN THROUGH</text><text x="${xr + 6}" y="11" class="sk-h">GOES OUT THROUGH</text>
    ${src.map(p => band(p, false)).join('')}${dst.map(p => band(p, true)).join('')}
    <a href="#/card/ss/${ym}" class="sk-c"><title>400/220 kV R.S. Karjat · ${f(T, 3)} MU</title><rect x="${xc - cw / 2}" y="${cy.toFixed(1)}" width="${cw}" height="${ch.toFixed(1)}" rx="8" fill="url(#skc)"/>
      <text x="${xc}" y="${(cy - 8).toFixed(1)}" text-anchor="middle" class="sk-cn">Karjat 400/220 kV</text><text x="${xc}" y="${(cy + ch + 18).toFixed(1)}" text-anchor="middle" class="sk-v">${f(T, 3)} MU</text></a></svg>`;
}
