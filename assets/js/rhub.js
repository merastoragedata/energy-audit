// Reports hub: the month read like an analyst would. A headline with the substation loss,
// four findings picked from the data, loss health against the band, a loading league,
// where the energy comes from and goes to, and a card for every element.
import { esc, icon } from './ui.js';
import { LIM } from './engine.js';
import { spark } from './chart.js';

const ok = v => v != null && Number.isFinite(v);
const f = (v, dp = 2) => ok(v) ? v.toFixed(dp) : '–';
const sevL = l => !ok(l) ? '' : Math.abs(l) < LIM.lo ? 'good' : Math.abs(l) < LIM.hi ? 'warn' : 'bad';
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
  const { ENT, byId, sum, pv, ym, nDays, upto, recent, metric, nMax, nFlag, trend = [] } = c, ss = sum.ss, pss = pv?.ss;
  const perDay = (o, k) => o && o.n ? o[k] / o.n : null;
  const rated = ENT.filter(e => ok(sum[e.id].ap)).sort((p, q) => sum[q.id].ap - sum[p.id].ap);
  const busy = rated[0], pkd = ENT.filter(e => ok(sum[e.id].pp)).sort((p, q) => sum[q.id].pp - sum[p.id].pp)[0];
  const lossy = ['b4', 'b2', 'ict1', 'ict2'].filter(i => ok(sum[i].loss)).sort((p, q) => Math.abs(sum[q].loss) - Math.abs(sum[p].loss))[0];
  const bays = ENT.filter(e => e.kind === 'bay');
  const mover = pv ? bays.filter(e => ok(sum[e.id].med) && ok(pv[e.id].med) && pv[e.id].med > 5).map(e => ({ e, d: 100 * (sum[e.id].med - pv[e.id].med) / pv[e.id].med })).sort((p, q) => Math.abs(q.d) - Math.abs(p.d))[0] : null;
  const L = ss.loss, word = !ok(L) ? 'not worked out yet' : Math.abs(L) < LIM.lo ? 'within the normal band' : Math.abs(L) < LIM.hi ? 'a little above normal' : 'well above normal';

  // the headline
  const ringFr = ok(L) ? Math.min(1, Math.abs(L) / 3) : 0, C = 2 * Math.PI * 54;
  const say = `The substation took in <b>${f(ss.I, 3)} MU</b> and sent out <b>${f(ss.O, 3)} MU</b>, a loss of <b>${f(L)} %</b>, ${word}.`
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
        <a href="#/entry"><span>Days entered</span><b class="num">${nDays}<small> / ${upto}</small></b><span class="rh-d ${nDays < upto ? 'warn' : ''}">${nDays < upto ? `${upto - nDays} missing` : 'complete'}</span></a>
      </div></div>
    <a class="rh-ring ${sevL(L)}" href="#/card/ss/${ym}" aria-label="Substation loss ${f(L)} %">
      <svg viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="54" class="tr"/><circle cx="64" cy="64" r="54" class="fg" stroke-dasharray="${(C * ringFr).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 64 64)"/></svg>
      <div><b class="num">${f(L)}<small>%</small></b><span>substation loss</span><em>${f(ss.I - ss.O, 3)} MU ${pss && ok(pss.loss) ? `· ${deltaPts(L, pss.loss, 'pts')}` : ''}</em></div></a>
  </section>`;

  // four findings
  const ins = [
    lossy && { ic: 'alert', lab: 'Highest loss', cls: sevL(sum[lossy].loss), name: byId[lossy].name, val: f(sum[lossy].loss), u: '%', foot: `${f(sum[lossy].I - sum[lossy].O, 3)} MU lost${pv && ok(pv[lossy].loss) ? ` · ${deltaPts(sum[lossy].loss, pv[lossy].loss, 'pts')}` : ''}`, href: `#/card/${lossy}/${ym}` },
    busy && { ic: 'gauge', lab: 'Most loaded on average', cls: sevP(sum[busy.id].ap), name: busy.name, val: f(sum[busy.id].ap, 0), u: '% of rating', foot: `${f(sum[busy.id].mw, 0)} MW average`, href: `#/card/${busy.id}/${ym}` },
    { ic: 'bolt', lab: 'Highest maximum', cls: pkd ? sevP(sum[pkd.id].pp) : '', name: pkd ? pkd.name : 'Not entered', val: pkd ? f(sum[pkd.id].pp, 0) : '–', u: '% of rating', foot: pkd ? `from the maximum loading register${nFlag ? ` · ${nFlag} to check` : ''}` : `${nMax} elements entered`, href: `#/maxload/${ym}` },
    mover && { ic: 'report', lab: 'Biggest change', cls: Math.abs(mover.d) > 25 ? 'warn' : 'info', name: mover.e.name, val: `${mover.d >= 0 ? '+' : '−'}${Math.abs(mover.d).toFixed(0)}`, u: '% typical MW', foot: `typical day ${f(pv[mover.e.id].med, 0)} → ${f(sum[mover.e.id].med, 0)} MW against the month before`, href: `#/card/${mover.e.id}/${ym}` },
  ].filter(Boolean);
  const insH = `<div class="rh-ins">${ins.map(x => `<a class="rh-in card ${x.cls}" href="${x.href}"><span class="rh-ic">${icon(x.ic)}</span><span class="rh-lab">${x.lab}</span><b class="rh-nm">${esc(x.name)}</b><span class="rh-val"><b class="num">${x.val}</b><small>${x.u}</small></span><span class="rh-ft">${x.foot}</span></a>`).join('')}</div>`;

  // loss health: each balance on a 0–3 % scale with the band behind it and last month as a tick
  const lh = ['ss', 'b4', 'b2', 'ict1', 'ict2'].map(i => { const l = sum[i].loss, pl = pv?.[i]?.loss, pos = v => Math.min(100, 100 * Math.abs(v) / 3);
    return `<a class="rh-lh" href="#/card/${i}/${ym}"><span class="n">${esc(byId[i].name)}</span><span class="rh-bul">${ok(pl) ? `<u style="left:${pos(pl).toFixed(1)}%" title="month before ${f(pl)} %"></u>` : ''}${ok(l) ? `<i class="${sevL(l)}" style="left:${pos(l).toFixed(1)}%"></i>` : ''}</span><span class="v"><b class="num ${sevL(l)}-t">${f(l)} %</b>${ok(pl) ? deltaPts(l, pl) : ''}</span></a>`; }).join('');
  const lossCard = `<section class="card rh-box"><h3>${icon('alert')} Loss health<span class="sp"></span><span class="small muted">0 to 3 % · tick = month before</span></h3>
    <div class="rh-lhs">${lh}</div><div class="rh-scale"><span>0</span><span>1 %</span><span>2 %</span><span>3 %+</span></div>
    ${trend.length > 1 ? `<div class="rh-tr"><div class="rh-mxh"><b>Substation loss, last ${trend.length} months</b><span class="small muted">loss on the month’s energy, %</span></div>
      <div class="rh-cols">${(() => { const mx = Math.max(1, ...trend.map(t => Math.abs(t.loss || 0))); return trend.map(t => `<a href="#/cards/${t.ym}" class="${t.ym === ym ? 'on' : ''}" title="${t.ym} · ${f(t.loss)} %"><b class="num ${sevL(t.loss)}-t">${f(t.loss)}</b><i class="${sevL(t.loss)}" style="height:${ok(t.loss) ? Math.max(4, 100 * Math.abs(t.loss) / mx).toFixed(0) : 0}%"></i><span>${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+t.ym.slice(5) - 1]}</span></a>`).join(''); })()}</div></div>` : ''}</section>`;

  // loading league
  const lg = rated.map((e, k) => { const s = sum[e.id];
    return `<a class="rh-lg" href="#/card/${e.id}/${ym}"><span class="rk">${k + 1}</span><span class="n">${esc(e.name)}</span><span class="tl-bar"><i class="${s.ap > 80 ? 'warn' : ''}" style="width:${Math.min(100, s.ap).toFixed(1)}%"></i>${ok(s.pp) ? `<u class="${s.pp > 80 ? 'warn' : ''}" style="left:${Math.min(100, s.pp).toFixed(1)}%"></u>` : ''}</span><span class="v"><b class="num">${f(s.ap, 0)} %</b>${ok(s.pp) ? `<small>peak ${f(s.pp, 0)} %</small>` : ''}</span></a>`; }).join('');
  const leagueCard = `<section class="card rh-box"><h3>${icon('gauge')} Loading league<span class="sp"></span><span class="small muted">average on rating · mark = month's maximum</span></h3><div class="rh-lgs">${lg || '<p class="muted">No ratings.</p>'}</div></section>`;

  // where energy comes from and goes to
  const mix = (title, parts) => { const t = parts.reduce((p, q) => p + q.v, 0) || 1;
    return `<div class="rh-mx"><div class="rh-mxh"><b>${title}</b><span class="small muted">${f(t, 2)} MU</span></div><div class="rh-stack">${parts.map((p, k) => `<i style="width:${(100 * p.v / t).toFixed(2)}%;background:${PAL[k % PAL.length]}" title="${esc(p.name)} · ${f(p.v, 3)} MU · ${(100 * p.v / t).toFixed(1)} %"></i>`).join('')}</div>
      <ul class="rh-leg">${parts.map((p, k) => `<li><i style="background:${PAL[k % PAL.length]}"></i><span>${esc(p.name)}</span><b class="num">${(100 * p.v / t).toFixed(1)} %</b></li>`).join('')}</ul></div>`; };
  const src = bays.map(e => ({ name: e.name, v: sum[e.id].I })).filter(p => p.v > 0.005).sort((p, q) => q.v - p.v);
  const dst = bays.map(e => ({ name: e.name, v: sum[e.id].O })).filter(p => p.v > 0.005).sort((p, q) => q.v - p.v);
  const t12 = (sum.ict1.I || 0) + (sum.ict2.I || 0) || 1, s1 = 100 * (sum.ict1.I || 0) / t12;
  const mixCard = `<section class="card rh-box rh-mix"><h3>${icon('bolt')} Where the energy comes from and goes to<span class="sp"></span><span class="small muted">share of the month's MU</span></h3>
    <div class="rh-mxg">${mix('Comes in through', src)}${mix('Goes out through', dst)}</div>
    <div class="rh-ict"><div class="rh-mxh"><b>ICT-1 and ICT-2 sharing</b><span class="small ${Math.abs(s1 - 50) > 5 ? 'warn-t' : 'muted'}">${Math.abs(s1 - 50) > 5 ? 'uneven: check meters or outages' : 'even, as twins should be'}</span></div>
      <div class="rh-two"><i style="width:${s1.toFixed(1)}%"><span>ICT-1 ${s1.toFixed(1)} %</span></i><i style="width:${(100 - s1).toFixed(1)}%"><span>ICT-2 ${(100 - s1).toFixed(1)} %</span></i></div></div></section>`;

  // a card for every element, with a filter
  const grps = [...new Set(ENT.map(e => e.grp))];
  const tile = e => { const s = sum[e.id], p = pv?.[e.id], sv = recent.map(x => { const m = metric(e, x); return m ? (e.kind === 'bay' ? m.smw : m.mw) : null; }), net = s.I - s.O;
    const chip = s.loss != null ? `<span class="status ${sevL(s.loss)}">${f(s.loss)} % loss</span>` : `<span class="status info">${net >= 0 ? 'net import' : 'net export'}</span>`;
    return `<a class="rt card" data-g="${esc(e.grp)}" href="#/card/${e.id}/${ym}" style="--c:${e.color}"><span class="rt-h"><span class="rt-k">${esc(e.grp)}</span>${chip}</span>
      <b class="rt-n">${esc(e.name)}</b><span class="rt-v"><b class="num">${f(s.mw, 0)}</b><small>MW average</small>${deltaPct(s.mw, p?.mw)}</span>
      ${ok(s.ap) ? `<span class="rt-ld"><span class="tl-bar"><i class="${s.ap > 80 ? 'warn' : ''}" style="width:${Math.min(100, s.ap).toFixed(1)}%"></i>${ok(s.pp) ? `<u style="left:${Math.min(100, s.pp).toFixed(1)}%"></u>` : ''}</span><small>${f(s.ap, 0)} % avg${ok(s.pp) ? ` · ${f(s.pp, 0)} % peak` : ''}</small></span>` : `<span class="rt-ld"><small>${f(s.I, 3)} MU in · ${f(s.O, 3)} MU out</small></span>`}
      <span class="rt-sp">${spark(sv, { color: e.color, h: 36 })}</span></a>`; };
  const tiles = `<section class="rh-all"><div class="rh-allh"><h3>${icon('cards')} Every element</h3><div class="rh-flt" role="group" aria-label="Show">${['All', ...grps].map((g, k) => `<button type="button" data-f="${esc(g)}" aria-pressed="${k === 0}">${esc(g)}</button>`).join('')}</div></div>
    <div class="rt-grid">${ENT.map(tile).join('')}</div></section>`;

  return hero + insH + `<div class="rh-two-col">${lossCard}${leagueCard}</div>` + mixCard + tiles;
}

export function wireHub(main) {
  const btns = [...main.querySelectorAll('.rh-flt button')];
  btns.forEach(b => b.onclick = () => {
    btns.forEach(x => x.setAttribute('aria-pressed', x === b));
    main.querySelectorAll('.rt').forEach(t => { t.hidden = b.dataset.f !== 'All' && t.dataset.g !== b.dataset.f; });
  });
}
