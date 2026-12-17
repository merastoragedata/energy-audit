// Shell, router, sign-in, home page and the command palette.
import { api, store } from './api.js';
import { fmt, fmtDate, iso, addDays, parse } from './engine.js';
import { CHANNELS, CH, AUDIT_BAYS, BAYS } from './channels.js';
import { $, $$, esc, icon, toast, modal, countUp, typewrite, sparkline, gauge, animateGauges } from './ui.js';
import { S, load, isAdmin, isStaff } from './state.js';
import { entryPage } from './entry.js';
import { reviewPage, reportPage, intrPage, planPage, adminPage } from './pages.js';

const app = $('#app');
const NAV = [
  { sec: 'Energy audit' },
  { id: 'home', label: 'Overview', ic: 'home' },
  { id: 'entry', label: 'Enter / edit readings', ic: 'edit' },
  { id: 'review', label: 'Review', ic: 'review', badge: () => S.flags.filter(f => f.Status === 'Open').length },
  { id: 'report', label: 'Monthly report', ic: 'report' },
  { sec: 'Operations' },
  { id: 'interruptions', label: 'Interruptions', ic: 'flash' },
  { id: 'planning', label: 'Outage planning', ic: 'cal' },
  { sec: 'System', admin: true },
  { id: 'admin', label: 'Admin', ic: 'cog', admin: true },
];
const PAGES = { home: homePage, entry: entryPage, review: reviewPage, report: reportPage, interruptions: intrPage, planning: planPage, admin: adminPage };

// ---------- boot ----------
async function boot() {
  if (!store.token || !store.user) return loginPage();
  try { await load(); } catch (e) { if (e.auth) { api.logout(); return loginPage(e.message); } return fatal(e); }
  shell(); route();
}
window.addEventListener('hashchange', () => S.audit && route());

function fatal(e) {
  app.innerHTML = `<div class="login"><div class="card box"><h1>Cannot reach the data service</h1><p>${esc(e.message)}</p><div class="row"><button class="btn pri" id="retry">Try again</button><button class="btn" id="out">Sign out</button></div></div></div>`;
  $('#retry').onclick = boot; $('#out').onclick = () => { api.logout(); loginPage(); };
}

// ---------- sign in ----------
function loginPage(msg) {
  app.innerHTML = `<main class="login"><div class="card box enter">
    <div class="brand" style="padding:0"><div class="logo">${icon('bolt')}</div><div><b>400 kV R.S. Karjat</b><small>Energy audit portal</small></div></div>
    <h1>Sign in</h1><p>Daily meter readings, losses and loading, in one calm place.</p>
    <form id="lf" autocomplete="on">
      <label class="f">Name<input name="name" autocomplete="username" required></label>
      <label class="f">PIN<input name="pin" type="password" inputmode="numeric" autocomplete="current-password" required></label>
      <div class="hint" id="lmsg" role="alert" style="color:var(--bad)">${esc(msg || '')}</div>
      <button class="btn pri" type="submit">Sign in</button>
      <details ${store.url ? '' : 'open'}><summary class="hint" style="cursor:pointer">Data service ${store.url ? '(connected)' : '(not connected yet)'}</summary>
        <label class="f" style="margin-top:8px">Web app URL from Apps Script<input name="url" value="${esc(store.url)}" placeholder="https://script.google.com/macros/s/…/exec"></label>
        <div class="hint">Kept in this browser only. See DEPLOY.md.</div></details>
      <div class="row" style="justify-content:space-between"><span class="hint">No service yet?</span><button class="btn ghost sm" type="button" id="demo">${icon('spark')} Explore with demo data</button></div>
    </form></div></main>`;
  const f = $('#lf');
  f.onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(f);
    if (fd.get('url')) store.url = String(fd.get('url')).trim();
    if (!store.url) { $('#lmsg').textContent = 'Connect the data service first, or explore with demo data.'; return; }
    const b = f.querySelector('button[type=submit]'); b.disabled = true; b.textContent = 'Signing in…';
    try { await api.login(String(fd.get('name')).trim(), String(fd.get('pin'))); boot(); }
    catch (err) { $('#lmsg').textContent = err.message; b.disabled = false; b.textContent = 'Sign in'; }
  };
  $('#demo').onclick = async () => { await api.login(f.name.value.trim() || 'Admin', '', true); boot(); };
}

// ---------- shell ----------
function shell() {
  const u = S.user;
  app.innerHTML = `<div class="shell">
    <aside class="side" id="side" aria-label="Main navigation">
      <div class="brand"><div class="logo">${icon('bolt')}</div><div><b>Karjat 400 kV</b><small>Energy audit</small></div></div>
      <nav class="nav">${NAV.filter(n => !n.admin || isAdmin()).map(n => n.sec ? `<div class="sec">${n.sec}</div>` : `<a href="#/${n.id}" data-id="${n.id}">${icon(n.ic)}<span>${n.label}</span>${n.badge ? `<span class="soon" data-badge="${n.id}"></span>` : ''}</a>`).join('')}</nav>
      <div class="me"><div class="avatar">${esc(u.name[0] || '?')}</div><div style="flex:1;min-width:0"><b style="display:block">${esc(u.name)}</b><span class="muted small">${esc(u.role)}</span></div><button class="btn ghost sm" id="logout" aria-label="Sign out" title="Sign out">${icon('out')}</button></div>
    </aside>
    <main class="main" id="main" tabindex="-1"></main></div>`;
  $('#logout').onclick = () => { api.logout(); location.hash = ''; loginPage(); };
  badges();
}
export function badges() { $$('[data-badge]').forEach(b => { const n = NAV.find(x => x.id === b.dataset.badge).badge(); b.textContent = n || ''; b.style.display = n ? '' : 'none'; }); }

export function top(title, sub, extra = '') {
  const dark = document.documentElement.dataset.theme === 'dark';
  return `<header class="top"><button class="btn ghost sm menu-btn" id="menu" aria-label="Menu">${icon('menu')}</button>
    <div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div><div class="sp"></div>${extra}
    <span class="pill" title="Data source"><span class="dot"></span>${store.demo ? 'Demo data' : esc(S.target || 'Live')}</span>
    <button class="btn sm" id="ask" title="Ask or jump (Ctrl+K)">${icon('search')}<span>Ask</span><span class="kbd">Ctrl K</span></button>
    <button class="btn ghost sm" id="theme" aria-label="Switch theme">${icon(dark ? 'sun' : 'moon')}</button></header>`;
}
function wireTop() {
  const t = $('#theme'); if (t) t.onclick = () => { const d = document.documentElement; d.dataset.theme = d.dataset.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('kea.theme', d.dataset.theme); t.innerHTML = icon(d.dataset.theme === 'dark' ? 'sun' : 'moon'); };
  const a = $('#ask'); if (a) a.onclick = palette;
  const m = $('#menu'); if (m) m.onclick = () => $('#side').classList.toggle('open');
}

export function route() {
  const [, page = 'home', arg] = location.hash.split('/');
  const id = PAGES[page] && (page !== 'admin' || isAdmin()) ? page : 'home';
  $$('.nav a').forEach(a => a.classList.toggle('on', a.dataset.id === id));
  $('#side')?.classList.remove('open');
  const main = $('#main'); main.className = 'main'; main.scrollTop = 0;
  PAGES[id](main, arg ? decodeURIComponent(arg) : undefined);
  main.classList.add('enter'); wireTop(); badges();
}
export async function reload() { await load(); badges(); }

// ---------- home ----------
const lossCls = l => l == null ? 'bad' : Math.abs(l) < 1 ? 'good' : Math.abs(l) < 2 ? 'warn' : 'bad';
function homePage(main) {
  const a = S.audit;
  if (!a.dates.length) { main.innerHTML = top('Overview') + `<div class="card empty">No readings yet. <a href="#/entry">Enter the first day</a>.</div>`; return; }
  const last = a.dates.at(-1), sel = S.sel && a.has(S.sel) ? S.sel : last, x = a.day(sel);
  const miss = a.missingDates(), dups = a.dupDates().filter(d => d >= addDays(last, -60));
  const recent = a.dates.slice(-30).map(d => a.day(d)).filter(Boolean);
  const series = f => recent.map(f);
  const l7 = a.loading7(sel);
  const ldCh = l7.loadMW ? 100 * (x.loadMW - l7.loadMW) / l7.loadMW : null;
  const hour = new Date().getHours(), greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const upcoming = S.plan.filter(p => p.Status !== 'Rejected' && p.Status !== 'Completed' && String(p.From).slice(0, 10) >= addDays(last, -1)).slice(0, 4);
  const kpi = (lab, v, foot, spark, cls, unit = '%', dp = 2) => `<div class="card kpi ${cls}"><div class="lab">${lab}</div><div class="val"><span data-count="${v ?? ''}" data-dp="${dp}">–</span><small> ${unit}</small></div><div class="foot">${foot}</div>${spark}</div>`;
  main.innerHTML = top('Overview', `Latest readings: <b>${fmtDate(last)}</b>${sel !== last ? ` · viewing ${fmtDate(sel)}` : ''}`) +
  (miss.length ? `<div class="alert" role="alert">${icon('alert')}<div><b>${miss.length} date${miss.length > 1 ? 's are' : ' is'} not entered.</b> The audit for these days and the day after each cannot be finished until they are entered.
     <div class="chips">${miss.map(d => `<a class="chip" href="#/entry/${d}">${fmtDate(d)}</a>`).join('')}</div></div></div>` : '') +
  (dups.length ? `<div class="banner">${icon('info')}<span>${dups.length} recent date${dups.length > 1 ? 's have' : ' has'} more than one row in the form. The first row is used; correct a reading in the first row. ${dups.slice(-4).map(fmtDate).join(', ')}</span></div>` : '') +
  `<div class="grid g4" style="margin-bottom:16px">
    ${kpi('Substation loss', x.bal.SS.loss, `${x.bal.SS.lossMU.toFixed(3)} MU · average ${a.norms().avgLoss.SS.toFixed(2)} %`, sparkline(series(y => y.bal.SS.loss != null && Math.abs(y.bal.SS.loss) < 5 ? y.bal.SS.loss : null)), lossCls(x.bal.SS.loss))}
    ${kpi('400 kV bus loss', x.bal.B4.loss, `${x.bal.B4.I.toFixed(3)} MU in · ${x.bal.B4.E.toFixed(3)} MU out`, sparkline(series(y => y.bal.B4.loss != null && Math.abs(y.bal.B4.loss) < 5 ? y.bal.B4.loss : null)), lossCls(x.bal.B4.loss))}
    ${kpi('220 kV bus loss', x.bal.B2.loss, `${x.bal.B2.I.toFixed(3)} MU in · ${x.bal.B2.E.toFixed(3)} MU out`, sparkline(series(y => y.bal.B2.loss != null && Math.abs(y.bal.B2.loss) < 5 ? y.bal.B2.loss : null)), lossCls(x.bal.B2.loss))}
    ${kpi('Average loading', x.loadMW, ldCh == null ? 'Substation import ÷ 24 h' : `${ldCh >= 0 ? '▲' : '▼'} ${Math.abs(ldCh).toFixed(1)} % on 7-day average (${l7.loadMW.toFixed(0)} MW)`, sparkline(series(y => y.loadMW)), '', 'MW', 0)}
  </div>
  <div class="grid g21" style="margin-bottom:16px">
    <section class="card ai-card" aria-label="Audit assistant"><h3><span class="orb" aria-hidden="true"></span>Audit assistant<span class="sp"></span><a class="btn sm" href="#/entry/${sel}">${icon('edit')} Open ${fmtDate(sel)}</a></h3>
      <p id="greet" style="margin:0 0 12px;font-size:15px"></p><ul class="insights" id="ins"></ul></section>
    <section class="card"><h3>${icon('bolt')} ICT loading <span class="sp"></span><span class="muted small">${fmtDate(sel)}</span></h3>
      <div class="row" style="justify-content:space-around">${x.ictPct.map((p, i) => `<div style="text-align:center">${gauge(p, 'ICT-' + (i + 1))}<div class="small"><b>ICT-${i + 1}</b><br><span class="muted">${x.ictMW[i].toFixed(0)} MW avg · 501 MVA</span></div></div>`).join('')}</div>
      <div class="small muted" style="margin-top:12px">ICT loss ${x.ict.loss == null ? '–' : x.ict.loss.toFixed(2) + ' %'} · ${x.ict.lossMU.toFixed(3)} MU</div>
      ${upcoming.length ? `<h3 style="margin-top:16px">${icon('cal')} Planned outages</h3>${upcoming.map(p => `<div class="small" style="padding:4px 0">${esc(BAYS.find(b => b.bay === p.Bay)?.name || p.Bay)} · ${esc(String(p.From).replace('T', ' '))} <span class="status ${p.Status === 'Approved' ? 'good' : 'info'}">${esc(p.Status)}</span></div>`).join('')}` : ''}
    </section></div>
  <div class="grid g12">
    <section class="card"><h3>${icon('cal')} Daily substation loss<span class="sp"></span><span class="muted small">click a day</span></h3><div id="cal"></div>
      <div class="row small muted" style="margin-top:10px"><span class="status good">under 1 %</span><span class="status warn">1–2 %</span><span class="status bad">2 % +</span><span class="status bad" style="background:repeating-linear-gradient(45deg,var(--bad-soft),var(--bad-soft) 3px,transparent 3px,transparent 6px)">not entered</span></div></section>
    <section class="card"><h3>${icon('report')} Bay loading · ${fmtDate(sel)}<span class="sp"></span><span class="muted small">average MW vs 7-day average</span></h3><div class="scroll" style="max-height:440px">${bayTable(x, l7)}</div></section>
  </div>
  <section class="card" style="margin-top:16px"><h3>${icon('users')} Twin circuits · share of the pair on ${fmtDate(sel)}</h3><div class="grid g4">${twins(x)}</div></section>`;
  calendar(sel); main.querySelectorAll('[data-count]').forEach(el => countUp(el, el.dataset.count === '' ? null : +el.dataset.count, +el.dataset.dp)); animateGauges(main);
  const items = a.insights(sel);
  typewrite($('#greet'), `${greet}, ${S.user.name}. Here is what I see for ${fmtDate(sel)}.`);
  $('#ins').innerHTML = items.map((it, i) => `<li style="animation-delay:${400 + i * 120}ms"><span class="k ${it.level}"></span><span>${esc(it.text)}${it.key ? ` <a href="#/entry/${sel}" class="small">Check</a>` : ''}</span></li>`).join('');
}
function bayTable(x, l7) {
  const rows = AUDIT_BAYS.filter(b => b.kind !== 'coupler').map(b => {
    const ks = [b.bay + 'I', b.bay + 'E'], main = ks.sort((p, q) => (l7.mw[q] || 0) - (l7.mw[p] || 0))[0];
    const now = x.mw[main], avg = l7.mw[main], ch = avg > 1 && now != null ? 100 * (now - avg) / avg : null;
    const w = Math.min(100, Math.max(2, 100 * (now || 0) / Math.max(avg * 1.6 || 1, 1)));
    return `<tr><td>${esc(b.name)}<div class="small muted">${CH[main].dir === 'I' ? 'import' : 'export'}</div></td><td class="r num">${fmt(now, 1)}</td><td class="r num muted">${fmt(avg, 1)}</td>
      <td class="r num ${ch == null ? '' : Math.abs(ch) > 25 ? 'down' : ''}">${ch == null ? '–' : (ch >= 0 ? '+' : '') + ch.toFixed(0) + ' %'}</td><td style="width:28%"><div class="bar"><i style="width:${w}%"></i></div></td></tr>`;
  }).join('');
  return `<table class="tbl"><thead><tr><th>Bay</th><th class="r">MW</th><th class="r">7-day</th><th class="r">Change</th><th>Loading</th></tr></thead><tbody>${rows}</tbody></table>`;
}
function twins(x) {
  const pairs = [['404', '407', 'I', 'Girawali 1 / 2'], ['410', '413', 'E', 'Lonikand 1 / 2'], ['H1', 'H2', 'E', 'ICT-1 / ICT-2'], ['211', '212', 'E', 'Jeur 1 / 2']];
  return pairs.map(([p, q, d, lab]) => {
    const a = x.mw[p + d] || 0, b = x.mw[q + d] || 0, s = a + b ? 100 * a / (a + b) : 50, off = Math.abs(s - 50) > 3;
    const out = S.audit.intrOf(x.date, p) || S.audit.intrOf(x.date, q);
    return `<div><div class="row small" style="justify-content:space-between"><b>${lab}</b>${out ? `<span class="status info">${esc(out.type)}</span>` : off ? '<span class="status warn">uneven</span>' : '<span class="status good">equal</span>'}</div>
      <div class="bar" style="margin:8px 0;height:10px;display:flex"><i style="width:${s}%;border-radius:6px 0 0 6px"></i><i style="width:${100 - s}%;background:linear-gradient(90deg,var(--ai-a),var(--ai-c));border-radius:0 6px 6px 0"></i></div>
      <div class="row small num muted" style="justify-content:space-between"><span>${a.toFixed(0)} MW</span><span>${b.toFixed(0)} MW</span></div></div>`;
  }).join('');
}
function calendar(sel) {
  const a = S.audit, last = a.dates.at(-1), end = parse(last), start = addDays(last, -41 - ((end.getDay() + 6) % 7) + 6);
  let h = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="h">${d}</div>`).join(''), d = start, i = 0;
  const pad = (parse(start).getDay() + 6) % 7; for (let k = 0; k < pad; k++) h += '<div></div>';
  while (d <= last) {
    const has = a.has(d), x = has ? a.day(d) : null, l = x && x.bal.SS.loss;
    const cls = !has ? 'miss' : !x ? '' : lossCls(l);
    h += `<button class="d ${cls} ${d === sel ? 'sel' : ''}" style="animation-delay:${i++ * 12}ms" data-d="${d}" title="${fmtDate(d)}${has ? (l != null ? ` · loss ${l.toFixed(2)} %` : '') : ' · not entered'}" aria-label="${fmtDate(d)}">${+d.slice(8)}</button>`;
    d = addDays(d, 1);
  }
  const c = $('#cal'); c.className = 'cal'; c.innerHTML = h;
  c.onclick = e => { const b = e.target.closest('[data-d]'); if (!b) return; if (!a.has(b.dataset.d)) { location.hash = '#/entry/' + b.dataset.d; return; } S.sel = b.dataset.d; homePage($('#main')); wireTop(); };
}

// ---------- ask / jump ----------
function parseDay(q) {
  q = q.trim().toLowerCase();
  let m = q.match(/(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return iso(new Date(+m[1], m[2] - 1, +m[3]));
  m = q.match(/(\d{1,2})[\s\-/.]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s\-/.]*(\d{2,4})?/);
  if (m) { const mo = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2]) / 3; let y = m[3] ? +m[3] : new Date().getFullYear(); if (y < 100) y += 2000; let d = new Date(y, mo, +m[1]); if (!m[3] && d > new Date()) d = new Date(y - 1, mo, +m[1]); return iso(d); }
  m = q.match(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/); if (m) { let y = m[3] ? +m[3] : new Date().getFullYear(); if (y < 100) y += 2000; return iso(new Date(y, m[2] - 1, +m[1])); }
  if (/yesterday/.test(q)) return addDays(iso(new Date()), -1);
  if (/today/.test(q)) return iso(new Date());
  return null;
}
function palette() {
  modal(`<div class="cmdk"><input id="q" placeholder="Ask about a date or bay, or jump to a page… e.g. “loss on 10 Dec”, “Jeur 2”" aria-label="Ask"><div id="opts" style="padding:8px 0;max-height:50vh;overflow:auto"></div><div id="ans"></div></div>`, (card, close) => {
    const q = $('#q', card), box = $('#opts', card), ans = $('#ans', card); let opts = [], on = 0;
    const draw = () => {
      const t = q.value, d = parseDay(t), lc = t.toLowerCase().trim();
      opts = [];
      if (d) { opts.push({ ic: 'spark', label: `Explain ${fmtDate(d)}`, run: () => explainDay(d, ans) }); opts.push({ ic: 'edit', label: `Open readings for ${fmtDate(d)}`, run: () => { close(); location.hash = '#/entry/' + d; } }); }
      if (lc.length > 1) for (const b of AUDIT_BAYS) if (b.name.toLowerCase().includes(lc) || b.bay.toLowerCase() === lc) opts.push({ ic: 'report', label: `Loading of ${b.name}, last 30 days`, run: () => bayTrend(b, ans) });
      for (const n of NAV.filter(n => n.id && (!n.admin || isAdmin()))) if (!lc || n.label.toLowerCase().includes(lc)) opts.push({ ic: n.ic, label: `Go to ${n.label}`, run: () => { close(); location.hash = '#/' + n.id; } });
      if (/miss|not entered/.test(lc)) opts.unshift({ ic: 'alert', label: 'Dates not entered', run: () => { const m = S.audit.missingDates(); ans.innerHTML = `<p>${m.length ? m.map(fmtDate).join(', ') : 'Every date is entered.'}</p>`; } });
      if (/worst|high|loss/.test(lc) && !d) opts.unshift({ ic: 'spark', label: 'Days with the highest loss, last 60 days', run: () => worst(ans) });
      on = 0; box.innerHTML = opts.slice(0, 9).map((o, i) => `<div class="opt ${i === on ? 'on' : ''}" data-i="${i}" role="option">${icon(o.ic)}${esc(o.label)}</div>`).join('') || '<div class="muted small" style="padding:8px">Try a date such as “12 Dec”, a bay such as “Jeur”, or “worst days”.</div>';
    };
    q.oninput = draw; draw();
    q.onkeydown = e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); on = (on + (e.key === 'ArrowDown' ? 1 : -1) + Math.min(9, opts.length)) % Math.min(9, opts.length || 1); $$('.opt', box).forEach((o, i) => o.classList.toggle('on', i === on)); }
      if (e.key === 'Enter' && opts[on]) opts[on].run();
    };
    box.onclick = e => { const o = e.target.closest('[data-i]'); if (o) opts[+o.dataset.i].run(); };
  });
}
function explainDay(d, el) {
  const a = S.audit;
  if (!a.has(d)) { el.innerHTML = `<div class="banner">${icon('alert')}${fmtDate(d)} is not entered. <a href="#/entry/${d}">Enter it</a>.</div>`; return; }
  const it = a.insights(d);
  el.innerHTML = `<ul class="insights">${it.map((x, i) => `<li style="animation-delay:${i * 90}ms"><span class="k ${x.level}"></span><span>${esc(x.text)}</span></li>`).join('')}</ul>`;
}
function bayTrend(b, el) {
  const a = S.audit, ds = a.dates.slice(-30), main = (a.loading7(a.dates.at(-1)).mw[b.bay + 'E'] || 0) >= (a.loading7(a.dates.at(-1)).mw[b.bay + 'I'] || 0) ? b.bay + 'E' : b.bay + 'I';
  const v = ds.map(d => a.day(d)?.mw[main] ?? null), ok = v.filter(x => x != null);
  el.innerHTML = `<p><b>${esc(CH[main].name)}</b>, average MW per day: last ${fmt(v.at(-1), 1)} MW, 30-day mean ${fmt(ok.reduce((p, q) => p + q, 0) / (ok.length || 1), 1)} MW, range ${fmt(Math.min(...ok), 1)}–${fmt(Math.max(...ok), 1)} MW.</p>${sparkline(v, 480, 60)}`;
}
function worst(el) {
  const a = S.audit, ds = a.dates.slice(-60).map(d => a.day(d)).filter(Boolean).sort((p, q) => Math.abs(q.bal.SS.loss ?? 99) - Math.abs(p.bal.SS.loss ?? 99)).slice(0, 8);
  el.innerHTML = `<table class="tbl"><tbody>${ds.map(x => `<tr><td><a href="#/entry/${x.date}">${fmtDate(x.date)}</a></td><td class="r num">${x.bal.SS.loss == null ? '–' : x.bal.SS.loss.toFixed(2) + ' %'}</td><td class="small muted">${esc(a.explain(x.date))}</td></tr>`).join('')}</tbody></table>`;
}
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && S.audit) { e.preventDefault(); palette(); } });

boot();
