// Shell, router, sign-in, home page and the command palette.
import { api, store } from './api.js';
import { fmt, fmtDate, iso, addDays, parse } from './engine.js';
import { CHANNELS, CH, AUDIT_BAYS, BAYS } from './channels.js';
import { $, $$, esc, icon, toast, modal, countUp, typewrite, sparkline, reduced } from './ui.js';
import { flowSVG } from './viz.js';
import { chart, lossMeter, balanceBars, spark } from './chart.js';
import { S, load, isAdmin, isStaff } from './state.js';
import { entryPage } from './entry.js';
import { sldPage } from './sld.js';
import { reviewPage, reportPage, intrPage, planPage, adminPage } from './pages.js';
import { cardsPage, cardPage } from './card.js';
import { settlePage } from './settle.js';
import { downloadsPage } from './download.js';

const app = $('#app');
const NAV = [
  { sec: 'Energy audit' },
  { id: 'home', label: 'Overview', ic: 'home' },
  { id: 'entry', label: 'Enter / edit readings', ic: 'edit' },
  { id: 'review', label: 'Review', ic: 'review', badge: () => S.flags.filter(f => f.Status === 'Open').length },
  { id: 'settle', label: 'Settlement plan', ic: 'wand' },
  { id: 'cards', label: 'Report cards', ic: 'cards' },
  { id: 'report', label: 'Monthly audit', ic: 'report' },
  { id: 'downloads', label: 'Downloads', ic: 'download' },
  { id: 'sld', label: 'Energy flow', ic: 'sld' },
  { sec: 'Operations' },
  { id: 'interruptions', label: 'Interruptions', ic: 'flash' },
  { id: 'planning', label: 'Outage planning', ic: 'cal' },
  { sec: 'System', admin: true },
  { id: 'admin', label: 'Admin', ic: 'cog', admin: true },
];
const PAGES = { home: homePage, entry: entryPage, review: reviewPage, report: reportPage, cards: cardsPage, card: cardPage, settle: settlePage, downloads: downloadsPage, sld: sldPage, interruptions: intrPage, planning: planPage, admin: adminPage };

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
// Static sample flow for the sign-in page (illustrative values, not readings).
const SAMPLE = { '404I': 310, '407I': 305, '410E': 120, '413E': 118, H1E: 190, H2E: 188, L1I: 189, L2I: 187, '205E': 70, '206E': 55, '209E': 60, '210E': 48, '211E': 72, '212E': 71 };
function loginPage(msg) {
  app.innerHTML = `<main class="login">
    <section class="pitch enter" aria-hidden="true">
      <div class="brand" style="padding:0"><div class="logo">${icon('bolt')}</div><div><b>400 kV R.S. Karjat</b><small>Energy audit portal</small></div></div>
      <h1>Every megawatt-hour,<br><em>accounted for.</em></h1>
      <p>Daily meter readings, bus and substation losses, bay loading and interruptions, checked as you type, with a calm assistant beside you.</p>
      <div class="flow">${flowSVG(SAMPLE, { B4: 0.05, B2: 0.06 })}</div>
    </section>
    <div class="card box enter">
    <div class="eyebrow"><span class="orb" aria-hidden="true"></span>Secure sign-in</div>
    <h2 style="margin:10px 0 4px;font-size:26px;letter-spacing:-.02em">Welcome back</h2><p class="muted" style="margin:0 0 8px">Sign in with your name and PIN.</p>
    <form id="lf" autocomplete="on">
      <label class="f">Name<input name="name" autocomplete="username" required></label>
      <label class="f">PIN<input name="pin" type="password" inputmode="numeric" autocomplete="current-password" required></label>
      <div class="hint" id="lmsg" role="alert" style="color:var(--bad)">${esc(msg || '')}</div>
      <button class="btn pri" type="submit">Sign in</button>
      <details ${store.url ? '' : 'open'}><summary class="hint" style="cursor:pointer">Data service ${store.url ? '(connected)' : '(not connected yet)'}</summary>
        <label class="f" style="margin-top:8px">Web app URL from Apps Script<input name="url" value="${esc(store.url)}" placeholder="https://script.google.com/macros/s/…/exec"></label>
        <div class="hint">Kept in this browser only. See DEPLOY.md.</div></details>
      <div class="row" style="justify-content:space-between"><span class="hint">No service yet?</span><button class="btn ai sm" type="button" id="demo">${icon('spark')} Explore with demo data</button></div>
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
    <aside class="side" id="side" aria-label="Main navigation"><div class="side-in">
      <div class="brand"><div class="logo">${icon('bolt')}</div><div><b>Karjat 400 kV</b><small>Energy audit</small></div></div>
      <nav class="nav"><span class="ind" aria-hidden="true"></span>${NAV.filter(n => !n.admin || isAdmin()).map(n => n.sec ? `<div class="sec">${n.sec}</div>` : `<a href="#/${n.id}" data-id="${n.id}">${icon(n.ic)}<span>${n.label}</span>${n.badge ? `<span class="soon" data-badge="${n.id}"></span>` : ''}</a>`).join('')}</nav>
      <div class="me"><div class="avatar">${esc(u.name[0] || '?')}</div><div style="flex:1;min-width:0"><b style="display:block">${esc(u.name)}</b><span class="muted small">${esc(u.role)}</span></div><button class="btn ghost sm" id="logout" aria-label="Sign out" title="Sign out">${icon('out')}</button></div>
    </div></aside>
    <main class="main" id="main" tabindex="-1"></main>
    <nav class="tabbar" aria-label="Main">${TABS.map(t => `<a href="#/${t.id}" data-tab="${t.id}">${icon(t.ic)}<span>${t.label}</span>${t.id === 'more' ? '<span class="soon" data-badge="review"></span>' : ''}</a>`).join('')}</nav></div>`;
  $('#logout').onclick = () => { api.logout(); location.hash = ''; loginPage(); };
  badges();
}
const TABS = [{ id: 'home', label: 'Home', ic: 'home' }, { id: 'entry', label: 'Enter', ic: 'edit' }, { id: 'cards', label: 'Reports', ic: 'cards' }, { id: 'sld', label: 'Flow', ic: 'sld' }, { id: 'more', label: 'More', ic: 'menu' }];
const TAB_OF = { home: 'home', entry: 'entry', cards: 'cards', card: 'cards', report: 'cards', sld: 'sld' };
function moreSheet() {
  const close = modal(`<div class="sheet"><div class="grab" aria-hidden="true"></div><h3>All pages</h3><div class="sheet-g">${NAV.filter(n => n.id && (!n.admin || isAdmin())).map(n => `<a href="#/${n.id}" data-close>${icon(n.ic)}<span>${n.label}</span>${n.badge && n.badge() ? `<b class="soon">${n.badge()}</b>` : ''}</a>`).join('')}</div>
    <div class="sheet-me"><div class="avatar">${esc(S.user.name[0] || '?')}</div><div style="flex:1"><b>${esc(S.user.name)}</b><div class="muted small">${esc(S.user.role)}</div></div><button class="btn sm" id="sh-theme">${icon('moon')} Theme</button><button class="btn sm" id="sh-out">${icon('out')} Sign out</button></div></div>`, card => {
    card.parentElement.classList.add('as-sheet');
    $('#sh-theme', card).onclick = () => { const d = document.documentElement; d.dataset.theme = d.dataset.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('kea.theme', d.dataset.theme); };
    $('#sh-out', card).onclick = () => { close(); api.logout(); location.hash = ''; loginPage(); };
  });
}
export function badges() { $$('[data-badge]').forEach(b => { const n = NAV.find(x => x.id === b.dataset.badge).badge(); b.textContent = n || ''; b.style.display = n ? '' : 'none'; }); }

export function top(title, sub, extra = '') {
  const dark = document.documentElement.dataset.theme === 'dark';
  return `<header class="top"><button class="btn ghost sm menu-btn" id="menu" aria-label="Menu">${icon('menu')}</button>
    <div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div><div class="sp"></div>${extra}
    <span class="pill" title="Data source"><span class="dot"></span>${store.demo ? 'Demo data' : esc(S.target || 'Live')}</span>
    <button class="btn sm" id="ask" title="Ask or jump (Ctrl+K)">${icon('search')}<span>Ask</span><span class="kbd">Ctrl K</span></button>
    <button class="btn ghost sm" id="motion" aria-label="Animations on or off" title="Animations ${document.documentElement.dataset.motion === 'off' ? 'off' : 'on'}" aria-pressed="${document.documentElement.dataset.motion !== 'off'}">${icon('spark')}</button>
    <button class="btn ghost sm" id="theme" aria-label="Switch theme">${icon(dark ? 'sun' : 'moon')}</button></header>`;
}
function wireTop() {
  const t = $('#theme'); if (t) t.onclick = () => { const d = document.documentElement; d.dataset.theme = d.dataset.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('kea.theme', d.dataset.theme); t.innerHTML = icon(d.dataset.theme === 'dark' ? 'sun' : 'moon'); };
  const a = $('#ask'); if (a) a.onclick = palette;
  const mo = $('#motion'); if (mo) mo.onclick = () => { const d = document.documentElement, on = d.dataset.motion === 'off'; d.dataset.motion = on ? 'on' : 'off'; localStorage.setItem('kea.motion', d.dataset.motion); mo.setAttribute('aria-pressed', on); mo.title = 'Animations ' + (on ? 'on' : 'off'); toast(on ? 'Animations on.' : 'Animations off.', 'info'); };
  const m = $('#menu'); if (m) m.onclick = () => $('#side').classList.toggle('open');
}

export function route() {
  const [, page0 = 'home', ...rest] = location.hash.split('/'), arg = rest.join('/') || undefined;
  if (page0 === 'more' && $('#main')?.childElementCount) { history.replaceState(null, '', location.pathname + location.search + '#/' + (S.lastPage || 'home')); moreSheet(); return; }
  const page = page0;
  const id = PAGES[page] && (page !== 'admin' || isAdmin()) ? page : 'home';
  S.lastPage = [id, ...rest].join('/');
  $$('.tabbar a').forEach(a => { const on = a.dataset.tab === (TAB_OF[id] || 'more'); a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $$('.nav a').forEach(a => { const on = a.dataset.id === id; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  moveInd();
  $('#side')?.classList.remove('open');
  const main = $('#main');
  const render = () => { main.className = 'main'; window.scrollTo(0, 0); main.scrollTop = 0; const r = PAGES[id](main, arg ? decodeURIComponent(arg) : undefined); document.body.dataset.page = id; main.classList.add('enter'); wireTop(); badges(); if (r && r.then) r.then(wireTop); };
  if (document.startViewTransition && !reduced() && main.childElementCount) { const vt = document.startViewTransition(render); vt.ready.catch(() => {}); vt.finished.catch(() => {}); } else render();
}
function moveInd() {
  const ind = $('.nav .ind'), on = $('.nav a.on'); if (!ind) return;
  if (!on) { ind.style.opacity = 0; return; }
  ind.style.height = on.offsetHeight + 'px'; ind.style.transform = `translateY(${on.offsetTop}px)`; ind.style.opacity = 1;
}
window.addEventListener('resize', () => moveInd());
export async function reload() { await load(); badges(); }

// ---------- home ----------
const L4B = ['404', '407', '410', '413'], F2B = ['205', '206', '209', '210', '211', '212'];
const sumI = (x, bs) => bs.reduce((a, b) => a + (x.inc[b + 'I'] || 0), 0) / 1000, sumE = (x, bs) => bs.reduce((a, b) => a + (x.inc[b + 'E'] || 0), 0) / 1000;
const p1090 = v => { const s = v.filter(x => x != null && isFinite(x)).sort((a, b) => a - b); return s.length < 5 ? null : [s[Math.floor(s.length * .1)], s[Math.ceil(s.length * .9) - 1]]; };
export const lossCls = l => l == null ? 'bad' : Math.abs(l) < 1 ? 'good' : Math.abs(l) < 2 ? 'warn' : 'bad';
function homePage(main) {
  const a = S.audit;
  if (!a.dates.length) { main.innerHTML = top('Overview') + `<div class="card empty">No readings yet. <a href="#/entry">Enter the first day</a>.</div>`; return; }
  const last = a.dates.at(-1), sel = S.sel && a.has(S.sel) ? S.sel : last, x = a.day(sel);
  const miss = a.missingDates(), dups = a.dupDates().filter(d => d >= addDays(last, -60));
  const recent = a.dates.slice(-30).map(d => a.day(d)).filter(Boolean);
  const series = f => recent.map(f);
  const l7 = a.loading7(sel), nm = a.norms();
  const ldCh = l7.loadMW ? 100 * (x.loadMW - l7.loadMW) / l7.loadMW : null;
  const hour = new Date().getHours(), greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const upcoming = S.plan.filter(p => p.Status !== 'Rejected' && p.Status !== 'Completed' && String(p.From).slice(0, 10) >= addDays(last, -1)).slice(0, 4);
  const items = a.insights(sel), issues = items.filter(i => i.level === 'bad' || i.level === 'warn').length;
  const L = x.bal.SS.loss, ok = L != null && Math.abs(L) < 1;
  const head = L == null ? `Substation loss for ${fmtDate(sel)} <em>cannot be worked out</em> yet`
    : ok ? `The substation is <em>balanced</em> at ${L.toFixed(2)} %` : `Substation loss of ${L.toFixed(2)} % <em>needs a look</em>`;
  const say = `${greet}, ${S.user.name}. On ${fmtDate(sel)} the substation carried ${x.loadMW.toFixed(0)} MW on average${ldCh == null ? '' : `, ${Math.abs(ldCh).toFixed(1)} % ${ldCh >= 0 ? 'above' : 'below'} its 7-day average`}. ${issues ? `I found ${issues} point${issues > 1 ? 's' : ''} worth checking.` : 'Every reading sits within its usual range.'}${miss.length ? ` ${miss.length} date${miss.length > 1 ? 's are' : ' is'} still not entered.` : ''}`;
  const clean = y => y != null && Math.abs(y) < 5 ? y : null;
  const kpi = (lab, v, foot, spark, cls, unit = '%', dp = 2, k = '') => `<div class="card kpi ${cls}" ${k ? `data-k="${k}" role="button" tabindex="0" title="Show the 30-day trend"` : ''}><div class="lab">${lab}</div><div class="val"><span data-count="${v ?? ''}" data-dp="${dp}">–</span><small> ${unit}</small></div><div class="foot">${foot}</div>${spark}</div>`;
  main.innerHTML = top('Overview', `Latest readings: <b>${fmtDate(last)}</b>${sel !== last ? ` · viewing ${fmtDate(sel)} <a href="#/home" id="tolast">back to latest</a>` : ''}`) +
  (miss.length ? `<div class="alert" role="alert">${icon('alert')}<div><b>${miss.length} date${miss.length > 1 ? 's are' : ' is'} not entered.</b> The audit for these days and the day after each cannot be finished until they are entered.
     <div class="chips">${miss.map(d => `<a class="chip" href="#/entry/${d}">${fmtDate(d)}</a>`).join('')}</div></div></div>` : '') +
  (dups.length ? `<div class="banner">${icon('info')}<span>${dups.length} recent date${dups.length > 1 ? 's have' : ' has'} more than one row in the form. The first row is used; correct a reading in the first row. ${dups.slice(-4).map(fmtDate).join(', ')}</span></div>` : '') +
  scrubber(sel) +
  `<div class="hero stagger">
    <section class="card lead ai-card" aria-label="Audit assistant">
      <div class="eyebrow"><span class="orb lg" aria-hidden="true"></span>Audit assistant · ${fmtDate(sel)}</div>
      <h2>${head}</h2>
      <p class="say" id="say"></p>
      <div class="chips">
        <a class="btn pri sm" href="#/entry/${sel}">${icon('edit')} Open ${fmtDate(sel)}</a>
        ${miss.length ? `<a class="btn sm" href="#/entry/${miss[0]}">${icon('alert')} Enter ${fmtDate(miss[0])}</a>` : `<a class="btn sm" href="#/entry/${addDays(last, 1)}">${icon('edit')} Enter ${fmtDate(addDays(last, 1))}</a>`}
        <a class="btn sm" href="#/report">${icon('report')} Monthly report</a>
        <button class="btn ai sm" id="askh">${icon('spark')} Ask anything</button>
      </div>
    </section>
    <section class="card losscard" aria-label="Substation loss">
      <div class="lc-hd"><span class="lab">Substation loss · ${fmtDate(sel)}</span><a class="small" href="#/card/ss/${sel.slice(0, 7)}">Report card ›</a></div>
      <div class="lc-v ${lossCls(L)}"><span data-count="${L ?? ''}" data-dp="2">–</span><small>%</small><span class="lc-mu num">${x.bal.SS.lossMU.toFixed(3)} MU</span></div>
      ${lossMeter(L, { usual: nm.avgLoss.SS, range: p1090(recent.map(y => clean(y.bal.SS.loss))), label: 'Substation loss' })}
      <div class="lc-legend small muted"><span><i class="k usual"></i>usual ${nm.avgLoss.SS.toFixed(2)} %</span><span><i class="k rng"></i>middle 80 % of 30 days</span></div>
      ${balanceBars(
        [{ name: '400 kV lines in', v: sumI(x, L4B), color: 'var(--a1)' }, { name: '220 kV feeders in', v: sumI(x, F2B), color: 'var(--amber)' }],
        [{ name: '400 kV lines out', v: sumE(x, L4B), color: 'var(--a3)' }, { name: '220 kV feeders out', v: sumE(x, F2B), color: 'var(--a2)' }])}
    </section>
  </div>
  <div class="grid g5 stagger kpis" style="margin-bottom:18px">
    ${kpi('Substation loss', L, `${x.bal.SS.lossMU.toFixed(3)} MU · usual ${nm.avgLoss.SS.toFixed(2)} %`, spark(series(y => clean(y.bal.SS.loss)), { band: [0, 1] }), lossCls(L), '%', 2, 'ss')}
    ${kpi('400 kV bus loss', x.bal.B4.loss, `${x.bal.B4.I.toFixed(3)} in · ${x.bal.B4.E.toFixed(3)} out MU`, spark(series(y => clean(y.bal.B4.loss)), { color: 'var(--a2)', band: [0, 1] }), lossCls(x.bal.B4.loss), '%', 2, 'b4')}
    ${kpi('220 kV bus loss', x.bal.B2.loss, `${x.bal.B2.I.toFixed(3)} in · ${x.bal.B2.E.toFixed(3)} out MU`, spark(series(y => clean(y.bal.B2.loss)), { color: 'var(--a3)', band: [0, 1] }), lossCls(x.bal.B2.loss), '%', 2, 'b2')}
    ${kpi('ICT loss', x.ict.loss, `${x.ict.lossMU.toFixed(3)} MU · HV ${x.ict.E.toFixed(2)} → LV ${x.ict.I.toFixed(2)}`, spark(series(y => clean(y.ict.loss)), { color: 'var(--a4)', band: [0, 1] }), lossCls(x.ict.loss), '%', 2, 'ict')}
    ${kpi('Average loading', x.loadMW, ldCh == null ? 'Substation import ÷ 24 h' : `${ldCh >= 0 ? '▲' : '▼'} ${Math.abs(ldCh).toFixed(1)} % on 7-day (${l7.loadMW.toFixed(0)} MW)`, spark(series(y => y.loadMW), { color: 'var(--amber)' }), '', 'MW', 0, 'mw')}
  </div>
  <section class="card flow" style="margin-bottom:18px" aria-label="Energy flow">
    <h3>${icon('bolt')} Energy flow · average MW on ${fmtDate(sel)}<span class="sp"></span>
      <span class="legend"><span><i style="background:var(--a1)"></i>import</span><span><i style="background:var(--a3)"></i>export</span><span><i style="background:var(--a2)"></i>transformation</span><span><i style="background:var(--amber)"></i>reverse flow</span></span></h3>
    <div class="wrap">${flowSVG(x.mw, { B4: x.bal.B4.loss, B2: x.bal.B2.loss }, { ictPct: x.ictPct })}</div>
    <div class="small muted" style="margin-top:6px">Line width and the speed of the moving current follow the average MW. Hover a link for its value.</div>
  </section>
  <div class="grid g21" style="margin-bottom:18px">
    <section class="card"><h3>${icon('report')} Last 30 days<span class="sp"></span>
      <span class="seg" role="tablist" aria-label="Trend">${[['ss', 'SS loss'], ['b4', '400 kV'], ['b2', '220 kV'], ['ict', 'ICT'], ['mw', 'Loading']].map(([k, t], i) => `<button role="tab" data-k="${k}" aria-selected="${i === 0}">${t}</button>`).join('')}</span></h3>
      <div id="trend"></div><div class="small muted" id="trendnote" style="margin-top:4px"></div></section>
    <section class="card"><h3>${icon('spark')} What I noticed<span class="sp"></span><span class="muted small">${fmtDate(sel)}</span></h3><ul class="insights" id="ins"></ul></section>
  </div>
  <div class="grid g12" style="margin-bottom:18px">
    <section class="card"><h3>${icon('cal')} Daily substation loss<span class="sp"></span><span class="muted small">click a day</span></h3><div id="cal"></div>
      <div class="row small muted" style="margin-top:10px"><span class="status good">under 1 %</span><span class="status warn">1–2 %</span><span class="status bad">2 % +</span><span class="status bad" style="background:repeating-linear-gradient(45deg,var(--bad-soft),var(--bad-soft) 3px,transparent 3px,transparent 6px)">not entered</span></div></section>
    <section class="card"><h3>${icon('report')} Bay loading · ${fmtDate(sel)}<span class="sp"></span><span class="muted small">average MW vs 7-day average</span></h3><div class="scroll" style="max-height:440px">${bayTable(x, l7)}</div></section>
  </div>
  <div class="grid g12">
    <section class="card"><h3>${icon('bolt')} ICT loading <span class="sp"></span><span class="muted small">${fmtDate(sel)}</span></h3>
      <div class="ictl">${x.ictPct.map((p, i) => `<a class="ictl-r" href="#/card/ict${i + 1}/${sel.slice(0, 7)}"><div class="row" style="justify-content:space-between"><b>ICT-${i + 1}</b><span class="num">${x.ictMW[i].toFixed(0)} MW · <b>${p.toFixed(0)} %</b></span></div>
        <div class="ld"><i style="width:${Math.max(0, Math.min(100, p))}%" class="${p > 90 ? 'bad' : p > 80 ? 'warn' : ''}"></i><span class="m80" title="80 % of rating"></span></div><div class="small muted">loading on 501 MVA · mark at 80 %</div></a>`).join('')}</div>
      <div class="small muted" style="margin-top:12px">ICT loss ${x.ict.loss == null ? '–' : x.ict.loss.toFixed(2) + ' %'} · ${x.ict.lossMU.toFixed(3)} MU</div>
      ${upcoming.length ? `<h3 style="margin-top:16px">${icon('cal')} Planned outages</h3>${upcoming.map(p => `<div class="small" style="padding:4px 0">${esc(BAYS.find(b => b.bay === p.Bay)?.name || p.Bay)} · ${esc(String(p.From).replace('T', ' '))} <span class="status ${p.Status === 'Approved' ? 'good' : 'info'}">${esc(p.Status)}</span></div>`).join('')}` : ''}
    </section>
    <section class="card"><h3>${icon('users')} Twin circuits · share of the pair on ${fmtDate(sel)}</h3><div class="grid g2t">${twins(x)}</div></section>
  </div>`;
  calendar(sel);
  main.querySelectorAll('[data-count]').forEach(el => countUp(el, el.dataset.count === '' ? null : +el.dataset.count, +el.dataset.dp, 1200));
  typewrite($('#say'), say, 10);
  $('#askh').onclick = palette;
  const tl = $('#tolast'); if (tl) tl.onclick = e => { e.preventDefault(); S.sel = null; homePage(main); wireTop(); };
  $('#ins').innerHTML = items.map((it, i) => `<li style="animation-delay:${300 + i * 110}ms"><span class="k ${it.level}"></span><span>${esc(it.text)}${it.key ? ` <a href="#/entry/${sel}" class="small">Check</a>` : ''}</span></li>`).join('');
  // trend chart with tabs
  const labs = recent.map(y => fmtDate(y.date).replace(/-\d{4}$/, ''));
  const T = {
    ss: { label: 'Substation loss, %', series: [{ name: 'SS loss', values: recent.map(y => clean(y.bal.SS.loss)), color: 'var(--a1)', type: 'area', fmt: v => v.toFixed(2) + ' %' }], band: [0, 1], ref: [{ v: nm.avgLoss.SS, label: 'usual ' + nm.avgLoss.SS.toFixed(2) + ' %' }], unit: '%', note: `Green band: 0 to 1 %. Usual substation loss is about ${nm.avgLoss.SS.toFixed(2)} %. Fit scales the axis to the days shown.` },
    b4: { label: '400 kV bus loss, %', series: [{ name: '400 kV bus', values: recent.map(y => clean(y.bal.B4.loss)), color: 'var(--a2)', type: 'area', fmt: v => v.toFixed(2) + ' %' }], band: [0, 1], unit: '%', note: '400 kV bus: lines plus ICT HV.' },
    b2: { label: '220 kV bus loss, %', series: [{ name: '220 kV bus', values: recent.map(y => clean(y.bal.B2.loss)), color: 'var(--a3)', type: 'area', fmt: v => v.toFixed(2) + ' %' }], band: [0, 1], unit: '%', note: '220 kV bus: feeders plus ICT LV.' },
    ict: { label: 'ICT loss, %', series: [{ name: 'ICT loss', values: recent.map(y => clean(y.ict.loss)), color: 'var(--a4)', type: 'area', fmt: v => v.toFixed(2) + ' %' }], band: [0, 1], unit: '%', note: 'Both ICTs together: HV energy in against LV energy out.' },
    mw: { label: 'Average loading, MW', series: [{ name: 'Daily energy', values: recent.map(y => y.bal.SS.I), color: 'var(--a3)', type: 'bar', axis: 'r', fmt: v => v.toFixed(2) + ' MU' }, { name: 'Average MW', values: recent.map(y => y.loadMW), color: 'var(--amber)', type: 'line', fmt: v => v.toFixed(0) + ' MW' }],
      fmt: v => v.toFixed(0), unit: 'MW', runit: 'MU', rfmt: v => v.toFixed(1), note: 'Substation import ÷ 24 h. Fit shows the daily swing; From 0 shows its size.' },
  };
  const show = k => { const t = T[k]; S.homeTrend = k; chart($('#trend'), { labels: labs, tipLabels: recent.map(y => fmtDate(y.date)), h: 260, sel: recent.findIndex(y => y.date === sel), pick: i => { S.sel = recent[i].date; homePage(main); wireTop(); }, fmt: v => +v.toFixed(2) + '', ...t }); $('#trendnote').textContent = t.note; $$('.seg button', main).forEach(b => b.setAttribute('aria-selected', b.dataset.k === k)); };
  $$('.seg button', main).forEach(b => b.onclick = () => show(b.dataset.k)); show(S.homeTrend || 'ss');
  $$('.kpi[data-k]', main).forEach(c => { const go = () => { S.homeTrend = c.dataset.k; show(c.dataset.k); $('#trend').closest('.card').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' }); }; c.onclick = go; c.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }; });
  wireScrub(main, sel);
}
// 30-day strip: bar height = average loading, colour = substation loss; click, drag or use the arrow keys
function scrubber(sel) {
  const a = S.audit, last = a.dates.at(-1), days = [];
  for (let d = addDays(last, -29); d <= last; d = addDays(d, 1)) days.push(d);
  const ys = days.map(d => a.has(d) ? a.day(d) : null), mx = Math.max(1, ...ys.map(y => y ? y.loadMW : 0));
  return `<section class="card scrub" aria-label="Pick a day"><div class="hd">${icon('cal')}<span class="muted small">Day</span>
    <button class="btn ghost sm" id="sp1" aria-label="Previous day">‹</button><b id="sdl">${fmtDate(sel)}</b><button class="btn ghost sm" id="sn1" aria-label="Next day">›</button>
    <button class="btn sm" id="splay">${icon('play')}<span>Play</span></button><span class="sp"></span><span class="small muted">bar height: average loading · colour: substation loss</span></div>
    <div class="days" id="days" role="listbox" aria-label="Last 30 days" tabindex="0">${days.map((d, i) => { const y = ys[i], l = y?.bal.SS.loss;
      const c = !a.has(d) ? 'miss' : l == null || Math.abs(l) >= 2 ? 'bad' : Math.abs(l) >= 1 ? 'warn' : '';
      return `<button class="sd ${c} ${d === sel ? 'on' : ''}" role="option" aria-selected="${d === sel}" data-d="${d}" title="${fmtDate(d)}${y ? ` · ${y.loadMW.toFixed(0)} MW · loss ${l == null ? '–' : l.toFixed(2) + ' %'}` : ' · not entered'}" tabindex="-1"><i style="height:${y ? Math.max(12, 100 * y.loadMW / mx) : 30}%;animation-delay:${i * 18}ms"></i>${i % 5 === 4 || i === 29 ? `<span>${fmtDate(d).replace(/-\d{4}$/, '')}</span>` : ''}</button>`; }).join('')}</div><div class="axis"></div></section>`;
}
let playT = null;
function wireScrub(main, sel) {
  const a = S.audit, go = d => { if (!d) return; if (!a.has(d)) { location.hash = '#/entry/' + d; return; } S.sel = d; homePage(main); wireTop(); $('#days')?.focus({ preventScroll: true }); };
  const box = $('#days'); if (!box) return;
  box.onclick = e => { const b = e.target.closest('.sd'); if (b) { stopPlay(); go(b.dataset.d); } };
  let drag = false;
  box.onpointerdown = () => { drag = true; }; addEventListener('pointerup', () => { drag = false; }, { once: true });
  box.onpointermove = e => { if (!drag) return; const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('.sd'); if (b && b.dataset.d !== S.sel && a.has(b.dataset.d)) go(b.dataset.d); };
  box.onkeydown = e => { if (e.key === 'ArrowLeft') { e.preventDefault(); go(a.prevDate(sel)); } if (e.key === 'ArrowRight') { e.preventDefault(); go(a.nextDate(sel)); } };
  $('#sp1').onclick = () => go(a.prevDate(sel)); $('#sn1').onclick = () => go(a.nextDate(sel));
  const stopPlay = () => { clearInterval(playT); playT = null; };
  $('#splay span').textContent = playT ? 'Stop' : 'Play';
  $('#splay').onclick = () => {
    if (playT) { stopPlay(); $('#splay span').textContent = 'Play'; return; }
    const ds = a.dates.slice(-30); let i = 0;
    playT = setInterval(() => { if (!$('#days') || i >= ds.length) { stopPlay(); const b = $('#splay span'); if (b) b.textContent = 'Play'; return; } S.sel = ds[i++]; homePage(main); wireTop(); }, 900);
    $('#splay span').textContent = 'Stop';
  };
}
function bayTable(x, l7) {
  const rows = AUDIT_BAYS.filter(b => b.kind !== 'coupler').map(b => {
    const ks = [b.bay + 'I', b.bay + 'E'], main = ks.sort((p, q) => (l7.mw[q] || 0) - (l7.mw[p] || 0))[0];
    const now = x.mw[main], avg = l7.mw[main], ch = avg > 1 && now != null ? 100 * (now - avg) / avg : null;
    const w = Math.min(100, Math.max(2, 100 * (now || 0) / Math.max(avg * 1.6 || 1, 1)));
    return `<tr><td>${['ictHV', 'ictLV'].includes(b.kind) ? esc(b.name) : `<a href="#/card/${b.bay}/${x.date.slice(0, 7)}">${esc(b.name)}</a>`}<div class="small muted">${CH[main].dir === 'I' ? 'import' : 'export'}</div></td><td class="r num">${fmt(now, 1)}</td><td class="r num muted">${fmt(avg, 1)}</td>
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
