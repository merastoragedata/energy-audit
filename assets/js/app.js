// Shell, router, sign-in, home page and the command palette.
import { api, store, serviceUrl, account, journal, sendJournal, masterState } from './api.js';
import { SERVICE_VERSION } from './config.js';
import { vals } from './vals.js';
import { fmt, fmtDate, fmtDT, iso, addDays, parse, LIM } from './engine.js';
import { CHANNELS, CH, AUDIT_BAYS, BAYS, SHORT } from './channels.js';
import { $, $$, esc, icon, toast, modal, countUp, typewrite, sparkline, reduced } from './ui.js';
import { flowSVG } from './viz.js';
import { monthName } from './report.js';
import { chart, lossMeter, balanceBars, spark, animRings } from './chart.js';
import { S, load, isAdmin, isStaff, cachedData } from './state.js';
import { entryPage } from './entry.js';
import { sldPage } from './sld.js';
import { reviewPage, reportPage, intrPage, planPage, adminPage } from './pages.js';
import { cardsPage, cardPage } from './card.js';
import { settlePage } from './settle.js';
import { downloadsPage } from './download.js';
import { hasMin, asMin } from './maxmin.js';
import { maxloadPage, pfOf, rowAt, checks, loadPct, atDT } from './maxload.js';
import { maxRegPage } from './maxreg.js';
import { stationPage } from './station.js';
import { timingPage } from './timing.js';
import { MAXEL } from './channels.js';
import { monthX, loadingRows, ymShift, avgPct, avgMW } from './flowdata.js';
import { lvToggle, bindLv, applyLv, spanLabel, spanToggle } from './lv.js';
import { syncPrefs, applyTheme } from './prefs.js';
import { changePasswordDialog } from './accounts.js';
import { sheetReqPage } from './sheetreq.js';
import { readingQueries, maxQueries } from './queries.js';
import { viewersPage } from './viewers.js';

const app = $('#app');
const NAV = [
  { sec: 'Energy audit' },
  { id: 'home', label: 'Overview', ic: 'home' },
  { id: 'entry', label: 'Enter / edit readings', ic: 'edit' },
  { id: 'review', href: 'settle', label: 'Reading check', ic: 'review', badge: () => S.flags.filter(f => f.Status === 'Open').length },
  { id: 'cards', label: 'Report cards', ic: 'cards' },
  { id: 'report', label: 'Monthly audit', ic: 'report' },
  { id: 'maxload', label: 'Max-min loading', ic: 'gauge' },
  { id: 'maxsheet', label: 'Max loading register', ic: 'edit' },
  { id: 'approvals', label: 'Sheet approvals', ic: 'check', badge: () => (S.sheetReq || []).length },
  { id: 'station', label: 'Station load (MSEDCL)', ic: 'bolt' },
  { id: 'downloads', label: 'Downloads', ic: 'download' },
  { id: 'sld', label: 'Energy flow', ic: 'sld' },
  { sec: 'Operations' },
  { id: 'interruptions', label: 'Interruptions', ic: 'flash' },
  { id: 'planning', label: 'Outage planning', ic: 'cal' },
  { id: 'viewers', label: 'Viewer pages', ic: 'users', staff: true },
  { sec: 'System', admin: true },
  { id: 'admin', label: 'Admin', ic: 'cog', admin: true },
  { id: 'diagnostic', url: 'https://merastoragedata.github.io/trial/', label: 'Diagnostic Portal', ic: 'gauge', other: true },
  { id: 'lines', url: 'https://merastoragedata.github.io/Lines/', label: 'Lines', ic: 'plan', other: true },
];
// admin: admins only; other: admins with a real account, not the trial, which anyone can open
const closed = id => S.user?.role === 'Viewer' && (S.hidden || []).includes(id);   // closed to viewers by the editor
export const viewerPages = () => NAV.filter(n => n.id && !n.admin && !n.other && !n.staff && n.id !== 'home');
const PART = { card: 'cards', settle: 'review', timing: 'review' };   // pages reached from another page
const shown = n => closed(n.id) ? false : n.staff ? isStaff() : n.other ? isAdmin() && !store.demo : !n.admin || isAdmin();
const others = () => NAV.filter(n => n.other && shown(n));   // the two other portals, kept in view below the scrolling menu
const navTo = n => n.url || '#/' + (n.href || n.id);   // url: a page of another portal
const PAGES = { home: homePage, entry: entryPage, review: reviewPage, report: reportPage, cards: cardsPage, card: cardPage, settle: settlePage, downloads: downloadsPage, maxload: maxloadPage, maxsheet: maxRegPage, approvals: sheetReqPage, station: stationPage, timing: timingPage, sld: sldPage, interruptions: intrPage, planning: planPage, admin: adminPage, viewers: viewersPage };

// ---------- show password ----------
function pwEyes(root) {
  root.querySelectorAll('input[type=password]:not([data-eye])').forEach(inp => {
    inp.dataset.eye = '1'; const w = document.createElement('span'); w.className = 'pwwrap'; inp.parentNode.insertBefore(w, inp); w.append(inp);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pweye'; b.textContent = 'Show'; b.setAttribute('aria-label', 'Show password');
    b.onclick = () => { const s = inp.type === 'password'; inp.type = s ? 'text' : 'password'; b.textContent = s ? 'Hide' : 'Show'; b.setAttribute('aria-label', s ? 'Hide password' : 'Show password'); inp.focus(); };
    w.append(b);
  });
}
// every date box shows the portal's date format (20-Dec-2026) over the browser's own picker, which stays for choosing
const VALUE = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
function dateText(inp) { const v = VALUE.get.call(inp); if (!v) return ''; if (inp.type === 'date') return fmtDate(v); if (inp.type === 'month') return `${MONS[+v.slice(5, 7) - 1]}-${v.slice(0, 4)}`; return fmtDT(v); }
function dateFx(root) {
  root.querySelectorAll('input[type=date]:not([data-dfx]),input[type=datetime-local]:not([data-dfx]),input[type=month]:not([data-dfx])').forEach(inp => {
    inp.dataset.dfx = '1';
    const w = document.createElement('span'); w.className = 'dfx'; inp.parentNode.insertBefore(w, inp); w.append(inp);
    const lab = document.createElement('span'); lab.className = 'dfx-t'; lab.setAttribute('aria-hidden', 'true'); w.append(lab);
    const upd = () => { const t = dateText(inp); lab.textContent = t || (inp.type === 'month' ? 'Mmm-yyyy' : inp.type === 'date' ? 'dd-Mmm-yyyy' : 'dd-Mmm-yyyy hh:mm'); w.classList.toggle('empty', !t); };
    Object.defineProperty(inp, 'value', { configurable: true, get() { return VALUE.get.call(this); }, set(v) { VALUE.set.call(this, v); upd(); } });
    inp.addEventListener('input', upd); inp.addEventListener('change', upd);
    inp.addEventListener('click', () => { try { inp.showPicker(); } catch { } });
    upd();
  });
}
new MutationObserver(() => dateFx(document.body)).observe(document.documentElement, { childList: true, subtree: true });
new MutationObserver(() => pwEyes(document.body)).observe(document.documentElement, { childList: true, subtree: true });
// ---------- boot ----------
async function boot() {
  if (!store.user || (!store.token && !store.user.sess && !store.demo)) return loginPage();
  if (!store.demo) { if (store.url) serviceUrl(); else await serviceUrl(); masterState(); }   // a new deployment's link reaches remembered devices too
  const cached = !api.pre && cachedData();
  if (cached) {   // show the last copy at once; the fresh copy replaces it a few seconds later
    let shown = false; try { await load(cached); shell(); route(); shown = true; } catch { }
    try { await load(); } catch (e) { if (e.auth) { api.logout(); return loginPage(e.message); } return toast('Could not refresh the data: ' + e.message, 'bad', 6000); }
    const busy = document.activeElement && document.activeElement.closest && document.activeElement.closest('main input, main textarea, main select');
    if (!shown) { shell(); route(); } else if (!busy) { route(); badges(); } else toast('Latest data loaded. Open the page again to see it.', 'good');
  } else {
    try { await load(); } catch (e) { if (e.auth) { api.logout(); return loginPage(e.message); } return fatal(e); }
    shell(); route();
  }
  if (isAdmin() && !store.demo && store.user?.sess) account.users().then(L => { const n = (L || []).filter(u => u.status === 'pending').length; if (n) toast(`${n} new user${n > 1 ? 's are' : ' is'} waiting for approval: Admin → Users.`, 'warn', 9000); }).catch(() => { });
  if (!store.demo && !store.localOnly && journal.get().length) {   // changes kept on this device by the earlier setting: written to the sheet by themselves
    sendJournal().then(async n => { S.jrnErr = ''; toast(`${n} change${n > 1 ? 's' : ''} kept on this device ${n > 1 ? 'were' : 'was'} written to the sheet.`, 'good', 6000); await reload(); route(); })
      .catch(async err => { S.jrnErr = err.message; await reload(); route(); }); }
  liveStart();
  syncPrefs().then(ch => { if (ch) { applyTheme(); applyLv(); route(); } }).catch(() => { });
  import('./maxload.js').then(m => m.syncMaxFile()).then(ch => { if (ch && /^#\/(maxload|reports|downloads|sld|card)/.test(location.hash)) route(); }).catch(() => { });
}
window.addEventListener('hashchange', () => S.audit && route());
// duplicate-row notes the user has hidden (date@row), kept per user with the other preferences
function dupOk() { try { return JSON.parse(localStorage.getItem('kea.dupok') || '[]'); } catch { return []; } }
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-dupok]'); if (!b) return;
  const L = [...new Set([...dupOk(), ...b.dataset.dupok.split(',')])].slice(-200); localStorage.setItem('kea.dupok', JSON.stringify(L));
  const ban = b.closest('.banner'); if (ban) { ban.style.transition = 'opacity .25s'; ban.style.opacity = '0'; setTimeout(() => route(), 260); } else route(); });

// ---------- live: a form entry, a sheet correction or a change made on another device reaches an open page ----------
// Every minute while the page is visible, and at once when the tab or phone app comes back to the front, the portal
// asks the data service for a small fingerprint of the readings; it loads the data again only when that changes.
// (An older data service without the fingerprint, and the master database, get the full data instead.)
const live = { stamp: null, at: Date.now(), busy: false, noStamp: false, held: false };
const dataSig = () => { try { return JSON.stringify([S.rows.length, S.rows.slice(-40), S.flags.length, S.intrRows.length, (S.plan || []).length, (S.maxload || []).length, S.settings]); } catch { return String(Math.random()); } };
async function liveCheck() {
  if (live.busy || store.demo || store.localOnly || !S.audit || document.hidden || !navigator.onLine) return;
  live.busy = true;
  try {
    let fetchAll = false;
    if (!store.master && !live.noStamp) {
      try { const j = await api.run('stamp'); if (live.stamp && j.stamp !== live.stamp) fetchAll = true; live.stamp = j.stamp; }
      catch (e) { if (e.auth) return; if (/unknown action/i.test(e.message)) live.noStamp = true; else return; }
    }
    if ((store.master || live.noStamp) && Date.now() - live.at > (store.master ? 45e3 : 120e3)) fetchAll = true;
    if (!fetchAll) return;
    const before = dataSig(); await load(); live.at = Date.now(); badges();
    if (dataSig() === before) return;
    liveShow(true);
  } catch { } finally { live.busy = false; }
}
function liveShow(fresh) {
  const busy = document.querySelector('.modal') || (document.activeElement && document.activeElement.closest && document.activeElement.closest('main input, main textarea, main select'));
  if (busy) { if (!live.held) { live.held = true; toast('New readings arrived. They show as soon as you finish here.', 'good', 5000); } return; }
  live.held = false; const y = window.scrollY; route(); window.scrollTo(0, y);
  if (fresh) toast('Updated with the latest readings from the sheet.', 'good', 3500);
}
setInterval(liveCheck, 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) liveCheck(); });
window.addEventListener('focus', () => liveCheck());
window.addEventListener('online', () => liveCheck());
document.addEventListener('focusout', () => { if (live.held) setTimeout(() => live.held && liveShow(false), 400); });
document.addEventListener('click', e => { if (live.held && e.target.closest && e.target.closest('[data-close]')) setTimeout(() => live.held && liveShow(false), 400); });
function liveStart() { live.at = Date.now(); if (!store.master && !store.demo && !store.localOnly) api.run('stamp').then(j => { live.stamp = j.stamp; }).catch(e => { if (/unknown action/i.test(e.message)) live.noStamp = true; }); }

function fatal(e) {
  app.innerHTML = `<div class="login"><div class="card box"><h1>Cannot reach the data service</h1><p>${esc(e.message)}</p><div class="row"><button class="btn pri" id="retry">Try again</button><button class="btn" id="out">Sign out</button></div></div></div>`;
  $('#retry').onclick = boot; $('#out').onclick = () => { api.logout(); loginPage(); };
}

// ---------- sign in ----------
// Static sample flow for the sign-in page (illustrative values, not readings).
const SAMPLE = { '404I': 310, '407I': 305, '410E': 120, '413E': 118, H1E: 190, H2E: 188, L1I: 189, L2I: 187, '205E': 70, '206E': 55, '209E': 60, '210E': 48, '211E': 72, '212E': 71 };
// a new user asks for an account; it waits until an admin approves it (Admin → Users, or the EPM portal)
function registerDialog() {
  modal(`<h3>${icon('users')} Register a new user</h3><p class="small muted" style="margin-top:0">The same account works here and in EPM. It can be used once an admin approves it.</p>
    <form id="rgf" style="display:grid;gap:10px" autocomplete="off">
      <label class="f">User ID<input name="id" required minlength="3" maxlength="40" pattern="[A-Za-z0-9._@-]{3,40}" autocomplete="username" placeholder="e.g. your CPF no. or name"></label>
      <label class="f">Full name<input name="name" required minlength="2" maxlength="80" autocomplete="name"></label>
      <label class="f">Password<input name="p" type="password" required minlength="4" autocomplete="new-password"></label>
      <label class="f">Confirm password<input name="c" type="password" required minlength="4" autocomplete="new-password"></label>
      <div class="hint" id="rgmsg" role="alert" style="color:var(--bad)"></div>
      <div class="row" style="justify-content:flex-end;gap:8px"><button class="btn" type="button" data-close>Cancel</button><button class="btn pri" type="submit">${icon('check')} Send request</button></div></form>`, (card, close) => {
    const f = $('#rgf', card);
    f.onsubmit = async e => { e.preventDefault(); const d = new FormData(f), m = $('#rgmsg', card), b = f.querySelector('[type=submit]');
      if (d.get('p') !== d.get('c')) { m.textContent = 'The two passwords do not match.'; return; }
      b.disabled = true; b.textContent = 'Sending…';
      try { await account.register(String(d.get('id')).trim(), String(d.get('name')).trim(), String(d.get('p'))); close(); toast('Request sent. You can sign in once an admin approves it.', 'good', 7000); const n = $('#lf [name=name]'); if (n) n.value = String(d.get('id')).trim(); }
      catch (err) { m.textContent = err.message; b.disabled = false; b.innerHTML = icon('check') + ' Send request'; } };
  });
}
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
    <h2 style="margin:10px 0 4px;font-size:26px;letter-spacing:-.02em">Welcome back</h2><p class="muted" style="margin:0 0 8px">Sign in with your EPM user ID and password.</p>
    <form id="lf" autocomplete="on">
      <label class="f">User ID<input name="name" autocomplete="username" placeholder="Same as EPM" value="${esc(store.lastName)}" required></label>
      <label class="f">Password<input name="pin" type="password" autocomplete="current-password" placeholder="EPM password" required></label>
      <div class="hint" id="lmsg" role="alert" style="color:var(--bad)">${esc(msg || '')}</div>
      <label class="chk" style="display:flex;align-items:center;gap:8px;margin:2px 0 4px;cursor:pointer"><input type="checkbox" name="remember" ${store.remember || localStorage.getItem('kea.rememberPick') === '1' ? 'checked' : ''} style="width:18px;height:18px"> Remember me on this device (30 days)</label>
      <button class="btn pri" type="submit">Sign in</button>
      <div class="row" style="justify-content:space-between;align-items:center"><span class="hint">New user?</span><button class="btn sm" type="button" id="reg">${icon('users')} Register</button></div>
      <div class="row" style="justify-content:space-between"><span class="hint">No service yet?</span><button class="btn ai sm" type="button" id="demo">${icon('spark')} Explore with demo data</button></div>
    </form></div></main>`;
  const f = $('#lf');
  // the service link comes from Supabase; the box to paste it shows only if that fails and none is saved
  serviceUrl();   // the data service link comes from the database
  masterState();
  f.onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(f);
    const b = f.querySelector('button[type=submit]'); b.disabled = true; b.textContent = 'Signing in…';
    if (!store.url && !store.master) await Promise.all([serviceUrl(), masterState()]);
    if (!store.url && !store.master) { $('#lmsg').textContent = 'Cannot reach the data service. Check the internet connection and try again.'; b.disabled = false; b.textContent = 'Sign in'; return; }
    const rem = !!fd.get('remember'); localStorage.setItem('kea.rememberPick', rem ? '1' : '0');
    try { await api.login(String(fd.get('name')).trim(), String(fd.get('pin')), false, rem); boot(); }
    catch (err) { $('#lmsg').textContent = err.message; b.disabled = false; b.textContent = 'Sign in'; }
  };
  $('#reg').onclick = registerDialog;
  $('#demo').onclick = async () => { await api.login(f.name.value.trim() || 'Admin', '', true); boot(); };
}

// ---------- shell ----------
function shell() {
  const u = S.user;
  app.innerHTML = `<div class="shell">
    <aside class="side" id="side" aria-label="Main navigation"><div class="side-in">
      <div class="brand"><div class="logo">${icon('bolt')}</div><div><b>Karjat 400 kV</b><small>Energy audit</small></div></div>
      <nav class="nav"><span class="ind" aria-hidden="true"></span>${NAV.filter(n => shown(n) && !n.other).map(n => n.sec ? `<div class="sec">${n.sec}</div>` : `<a href="${navTo(n)}" data-id="${n.id}">${icon(n.ic)}<span>${n.label}</span>${n.badge ? `<span class="soon" data-badge="${n.id}"></span>` : ''}</a>`).join('')}</nav>
      ${others().length ? `<nav class="others" aria-label="Other pages"><div class="sec">Other pages</div>${others().map(n => `<a href="${n.url}">${icon(n.ic)}<span>${n.label}</span></a>`).join('')}</nav>` : ''}
      <div class="me"><div class="avatar">${esc(u.name[0] || '?')}</div><div style="flex:1;min-width:0" title="${esc(u.name)}"><b style="display:block">${esc(u.name)}</b><span class="muted small">${esc(u.role)}</span></div><button class="btn ghost sm" id="mypw" aria-label="Change my password" title="Change my password">${icon('lock')}</button><button class="btn ghost sm" id="logout" aria-label="Sign out" title="Sign out">${icon('out')}</button></div>
    </div></aside>
    <main class="main" id="main" tabindex="-1"></main>
    <nav class="tabbar" aria-label="Main">${TABS.filter(t => !closed(t.id)).map(t => `<a href="#/${t.id}" data-tab="${t.id}">${icon(t.ic)}<span>${t.label}</span>${t.id === 'more' ? '<span class="soon" data-badge="review"></span>' : ''}</a>`).join('')}</nav></div>`;
  $('#logout').onclick = () => { api.logout(); location.hash = ''; loginPage(); };
  $('#mypw').onclick = changePasswordDialog;
  badges();
}
const TABS = [{ id: 'home', label: 'Home', ic: 'home' }, { id: 'entry', label: 'Enter', ic: 'edit' }, { id: 'cards', label: 'Reports', ic: 'cards' }, { id: 'downloads', label: 'Downloads', ic: 'download' }, { id: 'more', label: 'More', ic: 'menu' }];
const TAB_OF = { home: 'home', entry: 'entry', cards: 'cards', card: 'cards', report: 'cards', maxload: 'cards', maxsheet: 'cards', approvals: 'cards', station: 'cards', downloads: 'downloads' };
function moreSheet() {
  const close = modal(`<div class="sheet"><div class="grab" aria-hidden="true"></div>${others().length ? `<h3>Other pages</h3><div class="sheet-g two">${others().map(n => `<a href="${n.url}" data-close>${icon(n.ic)}<span>${n.label}</span></a>`).join('')}</div>` : ''}<h3>All pages</h3><div class="sheet-g">${NAV.filter(n => n.id && shown(n) && !n.other).map(n => `<a href="${navTo(n)}" data-close>${icon(n.ic)}<span>${n.label}</span>${n.badge && n.badge() ? `<b class="soon">${n.badge()}</b>` : ''}</a>`).join('')}</div>
    <div class="sheet-me"><div class="avatar">${esc(S.user.name[0] || '?')}</div><div style="flex:1"><b>${esc(S.user.name)}</b><div class="muted small">${esc(S.user.role)}</div></div><button class="btn sm" id="sh-pw">${icon('lock')} Password</button><button class="btn sm" id="sh-out">${icon('out')} Sign out</button></div></div>`, card => {
    card.parentElement.classList.add('as-sheet');
    $('#sh-out', card).onclick = () => { close(); api.logout(); location.hash = ''; loginPage(); };
    $('#sh-pw', card).onclick = () => { close(); changePasswordDialog(); };
  });
}
export function badges() { $$('[data-badge]').forEach(b => { const n = NAV.find(x => x.id === b.dataset.badge).badge(); b.textContent = n || ''; b.style.display = n ? '' : 'none'; }); }

// the three report sections, side by side at the top of each
const NAV_OF = { settle: 'review', timing: 'review' };
/** Every value that does not fit, from the readings and the monthly maximum and minimum. Worked out once for the data on the page. */
let QC = {};
export function valueQueries() {
  if (QC.a !== S.audit || QC.m !== S.maxload || QC.o !== S.okq) QC = { a: S.audit, m: S.maxload, o: S.okq, q: [...readingQueries(S.audit, { ok: S.okq || {} }), ...maxQueries(MAXEL, S.maxload || [], checks, { ok: S.okq || {} })].sort((x, y) => (x.lv === 'bad' ? 0 : 1) - (y.lv === 'bad' ? 0 : 1)) };
  return QC.q;
}
const queryBar = () => { if (S.user?.role === 'Viewer') return ''; const q = valueQueries(), n = q.length, b = q.filter(x => x.lv === 'bad').length; return n ? `<div class="alert" role="alert" data-ask>${icon('alert')}<div><b>${n} value${n > 1 ? 's' : ''} to check</b>${b ? `, ${b} of them cannot be right` : ''}. <a href="#/review">See what does not fit</a></div></div>` : ''; };
/** Reading check: Review and Settlement plan under one menu entry. */
export function chkSeg(cur) {
  const n = S.flags.filter(f => f.Status === 'Open').length, q = valueQueries().length;
  const it = [['settle', '#/settle', 'wand', 'Settlement plan', 'changes that settle the losses'], ['review', '#/review', 'review', 'Review', [q ? `${q} value${q > 1 ? 's' : ''} to check` : '', n ? `${n} waiting` : ''].filter(Boolean).join(' · ') || 'values, flags and days outside the band'], ['timing', '#/timing', 'clock', 'Reading time', 'days read at another hour']];
  return `<nav class="repseg chkseg" aria-label="Reading check">${it.map(([id, h, ic, t, s]) => `<a href="${h}" ${id === cur ? 'aria-current="page"' : ''}>${icon(ic)}<span><b>${t}</b><small>${s}</small></span></a>`).join('')}</nav>`;
}
export function repSeg(cur) {
  const it = [['cards', '#/cards', 'cards', 'Report cards', 'every element, month by month'], ['report', '#/report', 'report', 'Monthly energy audit', 'the MSETCL workbook'], ['maxload', '#/maxload', 'gauge', 'Maximum loading', 'ICTs and lines']].filter(x => !closed(x[0]));
  return `<nav class="repseg" aria-label="Reports">${it.map(([id, h, ic, t, s]) => `<a href="${h}" ${id === cur ? 'aria-current="page"' : ''}>${icon(ic)}<span><b>${t}</b><small>${s}</small></span></a>`).join('')}</nav>`;
}
export function top(title, sub, extra = '') {
  return `<header class="top"><button class="btn ghost sm menu-btn" id="menu" aria-label="Menu">${icon('menu')}</button>
    <div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div><div class="sp"></div>${extra}
    <span class="pill" title="${store.demo ? 'Demo data' : `${S.original ? 'Original readings from ' + esc(S.original) : 'Readings from ' + esc(S.target || 'the sheet')}${store.localOnly ? ' · changes are kept in this browser, the sheet is not written' : ''}`}"><span class="dot"></span>${store.demo ? 'Demo data' : `${S.original ? 'Original data' : esc(S.target || 'Live')}${store.localOnly ? ` · this device${S.local ? ` (${S.local})` : ''}` : ''}`}</span>
    <button class="btn sm" id="ask" title="Ask or jump (Ctrl+K)">${icon('search')}<span>Ask</span><span class="kbd">Ctrl K</span></button>
    <button class="btn sm vals-tg" id="vals" aria-pressed="${vals.on}" title="Write the values on the graphs">${icon('chart')}<span>Values: <b>${vals.on ? 'Yes' : 'No'}</b></span></button>
    <button class="btn ghost sm" id="theme" aria-label="Dark mode on or off" title="${document.documentElement.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode'}" aria-pressed="${document.documentElement.dataset.theme === 'dark'}">${icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')}</button>
    <button class="btn ghost sm" id="motion" aria-label="Animations on or off" title="Animations ${document.documentElement.dataset.motion === 'off' ? 'off' : 'on'}" aria-pressed="${document.documentElement.dataset.motion !== 'off'}">${icon('spark')}</button></header>${svcBanner()}`;
}
// the deployed data service is older than this site expects: say exactly how to fix it
function svcBanner() { return jrnBanner() + svcBanner0() + reqBanner(); }
// changes made by hand in the maximum-loading sheet: the admin is asked on every page, others are told on the register
function reqBanner() {
  const n = (S.sheetReq || []).length, h = location.hash; if (!n || /^#\/approvals/.test(h) || !isAdmin() && !/^#\/max/.test(h)) return '';
  return `<div class="mx-src warn" role="status">${icon('info')}<span><b>${n} change${n > 1 ? 's' : ''} made in the maximum-loading Google Sheet</b> ${n > 1 ? 'wait' : 'waits'} for ${isAdmin() ? 'your' : "the admin's"} approval. The register keeps its value until then.</span><a class="btn sm" href="#/approvals">${isAdmin() ? 'Review' : 'See'}</a></div>`;
}
// changes saved earlier while the portal kept them on this device: the user chooses to send them to the sheet
function jrnBanner() {
  const n = !store.demo && !store.localOnly && S.jrnErr ? journal.get().length : 0; if (!n) return '';
  return `<div class="alert" role="alert" id="jrn">${icon('alert')}<div><b>${n} change${n > 1 ? 's' : ''} on this device could not be sent automatically.</b> ${esc(S.jrnErr)} It is tried again at every sign-in.
    <div class="row" style="margin-top:8px;gap:8px"><button class="btn pri sm" id="jrnGo">${icon('check')} Send to the sheet</button><button class="btn ghost sm" id="jrnDrop">Discard them</button></div></div></div>`;
}
function svcBanner0() {
  if (store.demo || !S.user || (S.version && S.version >= SERVICE_VERSION) || sessionStorage.getItem('kea.svcHide') === SERVICE_VERSION) return '';
  const adm = account.isEpmAdmin;
  return `<div class="alert svc-old" role="alert">${icon('alert')}<div><b>The data service is an older version${S.version ? ` (${esc(S.version)})` : ''}; this site needs ${SERVICE_VERSION}.</b>
    Some fixes (newest dates, the older register in MWh Data) work only after it is updated.
    ${adm ? `<ol class="svc-steps"><li>In Apps Script, paste the latest <b>Code.gs</b> and save.</li><li><b>Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy.</b> This keeps the same link.</li>
      <li>If you used <b>New deployment</b> instead, it made a new link: paste it here.</li></ol>
      <form class="row svc-f" id="svcf"><input name="u" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off" aria-label="Web app link"><button class="btn sm pri">${icon('save')} Use this link</button><button class="btn sm ghost" type="button" id="svcx">Hide for now</button></form>`
    : ' Ask the admin to deploy the latest Code.gs as a new version.'}</div></div>`;
}
function wireSvc() {
  const f = $('#svcf'); if (f) f.onsubmit = async e => { e.preventDefault();
    try { await account.setServiceUrl(f.u.value); toast('Link saved. Reloading the data…', 'good'); await reload(); route(); } catch (err) { toast(err.message, 'bad'); } };
  const x = $('#svcx'); if (x) x.onclick = () => { sessionStorage.setItem('kea.svcHide', SERVICE_VERSION); $('.svc-old')?.remove(); };
}
function wireTop() {
  wireSvc();
  const jg = $('#jrnGo'); if (jg) jg.onclick = async () => { jg.disabled = true; jg.textContent = 'Sending…';
    try { const n = await sendJournal(); toast(`${n} change${n > 1 ? 's' : ''} written to the Google Sheet.`, 'good'); await reload(); route(); } catch (err) { toast(err.message, 'bad', 9000); await reload(); route(); } };
  const jd = $('#jrnDrop'); if (jd) jd.onclick = async () => { if (!confirm('Discard the changes kept on this device? They are not in the sheet and will be lost.')) return; journal.clear(); await reload(); route(); };
  const a = $('#ask'); if (a) a.onclick = palette;
  const mo = $('#motion'); if (mo) mo.onclick = () => { const d = document.documentElement, on = d.dataset.motion === 'off'; d.dataset.motion = on ? 'on' : 'off'; localStorage.setItem('kea.motion', d.dataset.motion); mo.setAttribute('aria-pressed', on); mo.title = 'Animations ' + (on ? 'on' : 'off'); toast(on ? 'Animations on.' : 'Animations off.', 'info'); };
  const th = $('#theme'); if (th) th.onclick = () => { localStorage.setItem('kea.theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); applyTheme(); route(); };
  const m = $('#menu'); if (m) m.onclick = () => $('#side').classList.toggle('open');
  // values on graphs: the page is drawn again with the new choice, at the same scroll position
  const vb = $('#vals'); if (vb) vb.onclick = () => { vals.on = !vals.on; const y = window.scrollY, sc = document.scrollingElement; route(); [50, 300, 700].forEach(t => setTimeout(() => { window.scrollTo(0, y); if (sc) sc.scrollTop = y; }, t)); };
}

// a solid line where the kind of row changes (400 kV, ICTs, 220 kV, buses, substation): read from the first cell
const kindOf = t => /substation|\bss\b/i.test(t) ? 'ss' : /\bbus\b/i.test(t) && !/coupler/i.test(t) ? 'bus' : /ict/i.test(t) ? 'ict' : /400/.test(t) ? '400' : /220/.test(t) ? '220' : '';
const FILL = '.ld>i,.lb2>b,.tl-bar>i,.mlbar>i,.mlb .tr>i,.mlb2>i';
// a loading fill is painted with the whole green-to-red scale, shown up to its own width
export function toneFills(root = document) { for (const el of root.querySelectorAll(FILL)) { const w = parseFloat(el.style.width); if (w > 0) el.style.backgroundSize = `${(10000 / Math.max(w, 1)).toFixed(1)}% 100%`; } }
export function ruleTables(root = document) {
  for (const tb of root.querySelectorAll('.main table:not(.xl):not(.mx-hm) tbody')) {
    let prev = '';
    for (const tr of tb.rows) { const c = tr.cells[0]; if (!c) continue; if (tr.classList.contains('grp') || tr.classList.contains('sec')) { prev = ''; continue; }
      const k = kindOf(c.textContent || ''); tr.classList.toggle('tchg', !!(k && prev && k !== prev)); if (k) prev = k; }
  }
}
// in a table, a full bay name carries its short form too; narrow screens show the short one (Girawali 1, ICT1)
export function shortNames(root = document) {
  for (const t of root.querySelectorAll('.main table:not(.xl)')) {
    if (t.closest('#dlpaper, .pg, .dlpaper')) continue;
    const w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); const hit = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) { const v = n.nodeValue.trim(); if (v.length > 8 && SHORT.has(v) && !n.parentElement.closest('.nm-f, .nm-s, input, select, option, textarea')) hit.push(n); }
    for (const n of hit) { const v = n.nodeValue.trim(), sp = document.createElement('span'); sp.className = 'snm';
      sp.innerHTML = `<span class="nm-f">${esc(v)}</span><span class="nm-s" aria-hidden="true">${esc(SHORT.get(v))}</span>`; sp.title = v; n.replaceWith(sp); }
  }
}
// a table that is wider than its card with full bay names switches to the short ones
function fitNames() {
  const ts = [...document.querySelectorAll('.main table:not(.xl)')].filter(t => !t.closest('.pg,#dlpaper') && t.querySelector('.snm') && t.offsetWidth);
  ts.forEach(t => t.classList.remove('shn'));
  ts.filter(t => t.offsetWidth > t.parentElement.clientWidth + 1).forEach(t => t.classList.add('shn'));
  const sub = document.querySelector('.main .top .sub'); if (sub) sub.title = sub.scrollWidth > sub.clientWidth ? sub.textContent : '';
}
let fitT = 0; addEventListener('resize', () => { clearTimeout(fitT); fitT = setTimeout(fitNames, 200); });
let ruleT = 0; const ruleObs = new MutationObserver(() => { animRings($('#main')); if (ruleT) return; ruleT = setTimeout(() => { ruleT = 0; ruleObs.disconnect(); try { shortNames(); ruleTables(); toneFills(); fitNames(); } finally { ruleObs.observe($('#main'), { childList: true, subtree: true }); } }, 120); });   // at most every 120 ms, so a typing effect cannot hold it off
export function route() {
  const [, page0 = 'home', ...rest] = location.hash.split('/'), arg = rest.join('/') || undefined;
  if (page0 === 'more' && $('#main')?.childElementCount) { history.replaceState(null, '', location.pathname + location.search + '#/' + (S.lastPage || 'home')); moreSheet(); return; }
  const page = page0;
  const id = PAGES[page] && (page !== 'admin' || isAdmin()) && (page !== 'viewers' || isStaff()) && !closed(PART[page] || page) ? page : 'home';
  if (id === 'home' && PAGES[page] && closed(PART[page] || page)) toast('The editor of this substation has not opened that page to viewers.', 'warn', 6000);
  S.lastPage = [id, ...rest].join('/');
  $$('.tabbar a').forEach(a => { const on = a.dataset.tab === (TAB_OF[id] || 'more'); a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const navId = NAV_OF[id] || id;
  $$('.nav a').forEach(a => { const on = a.dataset.id === navId; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  moveInd();
  $('#side')?.classList.remove('open');
  const main = $('#main');
  if (main && !main.dataset.ruled) { main.dataset.ruled = 1; ruleObs.observe(main, { childList: true, subtree: true }); }
  const render = () => { main.onclick = null; window.onresize = null; document.body.classList.remove('typing'); main.className = 'main'; window.scrollTo(0, 0); main.scrollTop = 0; const r = PAGES[id](main, arg ? decodeURIComponent(arg) : undefined); document.body.dataset.page = id; main.classList.add('enter'); wireTop(); badges(); if (r && r.then) r.then(wireTop); };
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
export const lossCls = l => l == null ? 'bad' : Math.abs(l) < LIM.lo ? 'good' : Math.abs(l) < LIM.hi ? 'warn' : 'bad';
function homePage(main) {
  const a = S.audit;
  if (!a.dates.length) { main.innerHTML = top('Overview') + `<div class="card empty">No readings yet. <a href="#/entry">Enter the first day</a>.</div>`; return; }
  if ((S.homeMode || 'month') === 'month') return homeMonth(main);
  const last = a.dates.at(-1), sel = S.sel && a.has(S.sel) ? S.sel : last, x = a.day(sel);
  const miss = a.missingDates(), dups = a.dupDates().filter(d => d >= addDays(last, -60));
  const recent = a.dates.slice(-30).map(d => a.day(d)).filter(Boolean);
  const series = f => recent.map(f);
  const l7 = a.loading7(sel), nm = a.norms();
  const ldCh = l7.loadMW && x.full ? 100 * (x.loadMW - l7.loadMW) / l7.loadMW : null;
  const hour = new Date().getHours(), greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const upcoming = S.plan.filter(p => p.Status !== 'Rejected' && p.Status !== 'Completed' && String(p.From).slice(0, 10) >= addDays(last, -1)).slice(0, 4);
  const items = a.insights(sel), issues = items.filter(i => i.level === 'bad' || i.level === 'warn').length;
  const L = x.bal.SS.loss, ok = L != null && Math.abs(L) < LIM.lo;
  const head = L == null ? `Substation loss for ${fmtDate(sel)} <em>cannot be worked out</em> yet`
    : ok ? `The substation is <em>balanced</em> at ${L.toFixed(2)} %` : `Substation loss of ${L.toFixed(2)} % <em>needs a look</em>`;
  const say = `${greet}, ${S.user.name}. On ${fmtDate(sel)} the substation carried ${x.full ? x.loadMW.toFixed(0) + ' MW' : 'an unknown load (a reading is blank or impossible)'} on average${ldCh == null ? '' : `, ${Math.abs(ldCh).toFixed(1)} % ${ldCh >= 0 ? 'above' : 'below'} its 7-day average`}. ${issues ? `I found ${issues} point${issues > 1 ? 's' : ''} worth checking.` : 'Every reading sits within its usual range.'}${miss.length ? ` ${miss.length} date${miss.length > 1 ? 's are' : ' is'} still not entered.` : ''}`;
  const clean = y => y != null && Math.abs(y) < 5 ? y : null;
  const kpi = (lab, v, foot, spark, cls, unit = '%', dp = 2, k = '') => `<div class="card kpi ${cls}"  ><div class="lab">${lab}</div><div class="val"><span data-count="${v ?? ''}" data-dp="${dp}">–</span><small> ${unit}</small></div><div class="foot">${foot}</div>${spark}</div>`;
  main.innerHTML = top('Overview', `Latest readings: <b>${fmtDate(last)}</b>${sel !== last ? ` · viewing ${fmtDate(sel)} <a href="#/home" id="tolast">back to latest</a>` : ''}`) +
  (miss.length ? `<div class="alert" role="alert">${icon('alert')}<div><b>${miss.length} date${miss.length > 1 ? 's are' : ' is'} not entered.</b> The audit for these days and the day after each cannot be finished until they are entered.
     <div class="chips">${miss.map(d => `<a class="chip" href="#/entry/${d}">${fmtDate(d)}</a>`).join('')}</div></div></div>` : '') +
  queryBar() + (dups.length ? (() => {
    // a date whose chosen row is already the first row (the sheet's) needs nothing more: the user can hide it.
    // Hidden per date and row, kept per user; a further row for that date brings it back.
    const pick = d => a.entry(d).pick, key = d => `${d}@${pick(d)?.row ?? ''}`, ok = dupOk();
    const moved = dups.filter(d => { const p = pick(d); return p && p.row !== p.sheetRow; });
    const show = dups.filter(d => moved.includes(d) || !ok.includes(key(d))); if (!show.length) return '';
    const settled = show.filter(d => !moved.includes(d));
    return `<div class="banner">${icon('info')}<span>${show.length} recent date${show.length > 1 ? 's have' : ' has'} more than one row in the form. For each, the portal uses the row that fits the checks best${moved.length ? `; on ${moved.length} of them that is not the first row, which the sheet uses, so open the date to copy it into the first row` : ' (the first row every time, so nothing needs doing)'}.
      <span class="chips">${show.slice(-6).map(d => { const p = pick(d); return `<a class="chip ${p && p.row !== p.sheetRow ? 'warn' : ''}" href="#/entry/${d}">${fmtDate(d)}${p ? ` · row ${p.row}` : ''}</a>`; }).join('')}</span></span>
      ${settled.length ? `<button class="btn ghost xs" data-dupok="${esc(settled.map(key).join(','))}" title="Hide this note for ${settled.length > 1 ? 'these dates' : 'this date'}">${icon('check')} ${moved.length ? `Hide the ${settled.length} settled` : 'OK, hide'}</button>` : ''}</div>`; })() : '') +
  periodBar('day', sel) +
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
      <div class="lc-legend small muted"><span><i class="k usual"></i>usual ${nm.avgLoss.SS.toFixed(2)} % (all-time average)</span><span><i class="k rng"></i>middle 80 % of 30 days</span></div>
      ${balanceBars(
        [{ name: '400 kV lines in', v: sumI(x, L4B), color: 'var(--a1)' }, { name: '220 kV feeders in', v: sumI(x, F2B), color: 'var(--amber)' }],
        [{ name: '400 kV lines out', v: sumE(x, L4B), color: 'var(--a3)' }, { name: '220 kV feeders out', v: sumE(x, F2B), color: 'var(--a2)' }])}
    </section>
  </div>
  <div class="grid g5 stagger kpis" style="margin-bottom:18px">
    ${kpi('Substation loss', L, `${x.bal.SS.lossMU.toFixed(3)} MU · usual ${nm.avgLoss.SS.toFixed(2)} %`, '', lossCls(L), '%', 2, 'ss')}
    ${kpi('400 kV bus loss', x.bal.B4.loss, `${x.bal.B4.lossMU.toFixed(3)} MU · usual ${nm.avgLoss.B4.toFixed(2)} %`, '', lossCls(x.bal.B4.loss), '%', 2, 'b4')}
    ${kpi('220 kV bus loss', x.bal.B2.loss, `${x.bal.B2.lossMU.toFixed(3)} MU · usual ${nm.avgLoss.B2.toFixed(2)} %`, '', lossCls(x.bal.B2.loss), '%', 2, 'b2')}
    ${kpi('ICT loss', x.ict.loss, `${x.ict.lossMU.toFixed(3)} MU · HV ${x.ict.E.toFixed(2)} → LV ${x.ict.I.toFixed(2)}`, '', lossCls(x.ict.loss), '%', 2, 'ict')}
    ${kpi('Average loading', x.full ? x.loadMW : null, ldCh == null ? 'Substation import ÷ 24 h' : `${ldCh >= 0 ? '▲' : '▼'} ${Math.abs(ldCh).toFixed(1)} % on 7-day (${l7.loadMW.toFixed(0)} MW)`, '', '', 'MW', 0, 'mw')}
  </div>
  <div class="grid g21 home-pick" style="margin-bottom:18px">
    <details class="card notice"><summary><h3>${icon('spark')} What I noticed<span class="sp"></span><span class="muted small">${fmtDate(sel)}</span></h3></summary><ul class="insights" id="ins"></ul></details>
    ${monthSoFar(sel)}
  </div>
  <section class="card flow" style="margin-bottom:18px" aria-label="Energy flow">
    <h3>${icon('bolt')} Energy flow · average MW on ${fmtDate(sel)}<span class="sp"></span>
      <span class="legend"><span><i style="background:var(--a1)"></i>import</span><span><i style="background:var(--a3)"></i>export</span><span><i style="background:var(--a2)"></i>transformation</span><span><i style="background:var(--amber)"></i>reverse flow</span></span></h3>
    <div class="wrap">${flowSVG(x.mw, { B4: x.bal.B4.loss, B2: x.bal.B2.loss }, { ictPct: x.ictPct, href: id => `#/card/${id}/${sel.slice(0, 7)}` })}</div>
    <div class="small muted" style="margin-top:6px">Line width follows the average MW. Click a line, a bus or an ICT to open its report card.</div>
  </section>
  <div class="grid g21">
    <section class="card"><h3>${icon('report')} Bay loading · ${fmtDate(sel)}<span class="sp"></span><span class="muted small">average MW and % of rating · mark at 80 %</span></h3><div class="scroll" style="max-height:460px">${bayTable(x, l7)}</div></section>
    <section class="card"><h3>${icon('bolt')} ICT loading <span class="sp"></span><span class="muted small">${fmtDate(sel)}</span></h3>
      <div class="ictl">${x.ictPct.map((p, i) => `<a class="ictl-r" href="#/card/ict${i + 1}/${sel.slice(0, 7)}"><div class="row" style="justify-content:space-between"><b>ICT-${i + 1}</b><span class="num">${x.ictMW[i].toFixed(0)} MW · <b>${p.toFixed(0)} %</b></span></div>
        <div class="ld"><i style="width:${Math.max(0, Math.min(100, p))}%" class="${p > 90 ? 'bad' : p > 80 ? 'warn' : ''}"></i><span class="m80" title="80 % of rating"></span></div><div class="small muted">loading on 501 MVA · mark at 80 %${(() => { const r = rowAt('ict' + (i + 1), sel.slice(0, 7)), q = r ? loadPct(MAXEL[i], r) : null; return q != null ? ` · month maximum <b class="${q > 80 ? 'warn-t' : ''}">${q.toFixed(0)} %</b>${r.date ? ' on ' + fmtDate(r.date) : ''}` : ''; })()}</div></a>`).join('')}</div>
      <div class="small muted" style="margin-top:12px">ICT loss ${x.ict.loss == null ? '–' : x.ict.loss.toFixed(2) + ' %'} · ${x.ict.lossMU.toFixed(3)} MU</div>
      <h3 style="margin-top:18px">${icon('users')} Twin circuits · share of the pair</h3><div class="grid g2t">${twins(x)}</div>
      ${upcoming.length ? `<h3 style="margin-top:16px">${icon('cal')} Planned outages</h3>${upcoming.map(p => `<div class="small" style="padding:4px 0">${esc(BAYS.find(b => b.bay === p.Bay)?.name || p.Bay)} · ${esc(String(p.From).replace('T', ' '))} <span class="status ${p.Status === 'Approved' ? 'good' : 'info'}">${esc(p.Status)}</span></div>`).join('')}` : ''}
    </section>
  </div>${loss30Html()}`;
  wirePeriod(main, 'day', sel);
  $('#tomonth').onclick = e => { e.preventDefault(); S.homeMode = 'month'; S.homeYm = sel.slice(0, 7); homePage(main); wireTop(); };
  main.querySelectorAll('[data-count]').forEach(el => countUp(el, el.dataset.count === '' ? null : +el.dataset.count, +el.dataset.dp, 1200));
  typewrite($('#say'), say, 10);
  $('#askh').onclick = palette;
  const tl = $('#tolast'); if (tl) tl.onclick = e => { e.preventDefault(); S.sel = null; homePage(main); wireTop(); };
  $('#ins').innerHTML = items.map((it, i) => `<li style="animation-delay:${300 + i * 110}ms"><span class="k ${it.level}"></span><span>${esc(it.text)}${it.key ? ` <a href="#/entry/${sel}" class="small">Check</a>` : ''}</span></li>`).join('');
  wireLoss30(main);
}
// ---------- loss status, last 30 days (newest first), collapsed at the foot of the home page ----------
function loss30Html() {
  const a = S.audit, end = S.loss30 || iso(new Date()), open = sessionStorage.getItem('kea.loss30') === '1';
  const pc = v => v == null ? '<td class="num muted">–</td>' : `<td class="num ${lossCls(v)}-t">${v.toFixed(2)} %</td>`;
  const rows = []; let inL = 0, outL = 0, na = 0;
  for (let i = 0; i < 30; i++) {
    const d = addDays(end, -i), x = a.has(d) ? a.day(d) : null, L = x?.bal.SS.loss;
    const st = !a.has(d) ? (na++, '<span class="status info">Not entered</span>') : L == null ? (na++, '<span class="status warn">Cannot work out</span>')
      : Math.abs(L) < LIM.lo ? (inL++, '<span class="status good">Within limit</span>') : (outL++, `<span class="status ${Math.abs(L) < LIM.hi ? 'warn' : 'bad'}">Above ${LIM.lo} %</span>`);
    rows.push(`<tr><td class="l"><a href="#/entry/${d}">${fmtDate(d)}</a></td>${pc(L)}<td class="num">${x ? x.bal.SS.lossMU.toFixed(3) : '–'}</td>${pc(x?.bal.B4.loss)}${pc(x?.bal.B2.loss)}${pc(x?.ict.loss)}<td class="num">${x ? x.loadMW.toFixed(0) : '–'}</td><td>${st}</td></tr>`);
  }
  return `<details class="card l30" id="l30" ${open ? 'open' : ''} style="margin-top:18px"><summary><b>${icon('report')} Loss status · last 30 days</b><span class="small muted">to ${fmtDate(end)} · ${inL} within ±${LIM.lo} % · <span class="${outL ? 'warn-t' : ''}">${outL} above</span>${na ? ` · ${na} not worked out` : ''}</span></summary>
    <div class="row l30-ctl"><label class="f">Up to<input type="date" id="l30d" value="${end}" max="${iso(new Date())}"></label>${S.loss30 ? '<button class="btn ghost sm" id="l30t">Today</button>' : ''}</div>
    <div class="scroll"><table class="tbl"><thead><tr><th class="l">Date</th><th>Substation loss</th><th>Loss MU</th><th>400 kV bus</th><th>220 kV bus</th><th>ICT</th><th>Load MW</th><th>Status</th></tr></thead><tbody>${rows.join('')}</tbody></table></div></details>`;
}
function wireLoss30(main) {
  const d = $('#l30', main); if (!d) return;
  d.ontoggle = () => sessionStorage.setItem('kea.loss30', d.open ? '1' : '0');
  const re = () => { d.outerHTML = loss30Html(); wireLoss30(main); };
  $('#l30d', main).onchange = e => { const v = e.target.value; S.loss30 = v && v !== iso(new Date()) ? v : null; re(); };
  const t = $('#l30t', main); if (t) t.onclick = () => { S.loss30 = null; re(); };
}
// loading of a bay against its rating: lines and feeders by Amp rating at rated kV, ICT sides by 501 MVA, at the element's own power factor (MW and MVAr in the register)
function bayPct(b, mw) {
  const s = S.audit.s, pf = pfOf(b.ict ? 'ict' + b.ict : b.bay); if (mw == null || b.kind === 'aux') return null;
  const R = ['ictHV', 'ictLV'].includes(b.kind) ? s.ictRatingMVA * pf : Math.sqrt(3) * b.volt * (b.volt === 400 ? s.ratingA400 : s.ratingA220) * pf / 1000;
  return R > 0 ? 100 * Math.abs(mw) / R : null;
}
const ldCell = p => p == null ? '<td class="ldc"><span class="muted">–</span></td>'
  : `<td class="ldc"><div class="ldb" title="${p.toFixed(1)} % of rating"><i class="${p > 90 ? 'bad' : p > 80 ? 'warn' : ''}" style="width:${Math.min(100, p).toFixed(1)}%"></i><span class="m80"></span></div><b class="num">${p.toFixed(0)} %</b></td>`;
function bayTable(x, l7) {
  const rows = AUDIT_BAYS.filter(b => b.kind !== 'coupler').map(b => {
    const ks = [b.bay + 'I', b.bay + 'E'], main = ks.sort((p, q) => (l7.mw[q] || 0) - (l7.mw[p] || 0))[0];
    const now = x.mw[main], avg = l7.mw[main], ch = avg > 1 && now != null ? 100 * (now - avg) / avg : null;
    return `<tr><td>${['ictHV', 'ictLV'].includes(b.kind) ? esc(b.name) : `<a href="#/card/${b.bay}/${x.date.slice(0, 7)}">${esc(b.name)}</a>`}<div class="small muted">${CH[main].dir === 'I' ? 'import' : 'export'}</div></td><td class="r num">${fmt(now, 1)}</td><td class="r num muted">${fmt(avg, 1)}</td>
      <td class="r num ${ch == null ? '' : Math.abs(ch) > 25 ? 'down' : ''}">${ch == null ? '–' : (ch >= 0 ? '+' : '') + ch.toFixed(0) + ' %'}</td>${ldCell(bayPct(b, now))}</tr>`;
  }).join('');
  return `<table class="tbl"><thead><tr><th>Bay</th><th class="r">Avg MW</th><th class="r">7-day avg MW</th><th class="r">Change</th><th>% loading</th></tr></thead><tbody>${rows}</tbody></table>`;
}
function twins(x) {
  const pairs = [['404', '407', 'I', '400 kV Girawali–Karjat Ckt-1 / Ckt-2'], ['410', '413', 'E', '400 kV Lonikand–Karjat Ckt-1 / Ckt-2'], ['H1', 'H2', 'E', '501 MVA ICT-1 / ICT-2 HV'], ['211', '212', 'E', '220 kV Karjat–Jeur Ckt-1 / Ckt-2']];
  return pairs.map(([p, q, d, lab]) => {
    const a = x.mw[p + d] || 0, b = x.mw[q + d] || 0, s = a + b ? 100 * a / (a + b) : 50, off = Math.abs(s - 50) > 3;
    const out = x.date ? S.audit.intrOf(x.date, p) || S.audit.intrOf(x.date, q) : null;
    return `<div><div class="row small" style="justify-content:space-between"><b>${lab}</b>${out ? `<span class="status info">${esc(out.type)}</span>` : off ? '<span class="status warn">uneven</span>' : '<span class="status good">equal</span>'}</div>
      <div class="bar" style="margin:8px 0;height:10px;display:flex"><i style="width:${s}%;border-radius:6px 0 0 6px"></i><i style="width:${100 - s}%;background:linear-gradient(90deg,var(--ai-a),var(--ai-c));border-radius:0 6px 6px 0"></i></div>
      <div class="row small num muted" style="justify-content:space-between"><span>${a.toFixed(0)} MW</span><span>${b.toFixed(0)} MW</span></div></div>`;
  }).join('');
}
// ---------- the period bar: Monthly / Daily, earlier and later, and the picker that opens on "change" ----------
const ymOf = d => d.slice(0, 7);
const monthsOf = a => [...new Set(a.dates.map(ymOf))].filter(ym => monthX(ym));   // a month with no usable day is not offered
const ymLabel = ym => new Date(+ym.slice(0, 4), +ym.slice(5) - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
function periodBar(mode, cur) {
  const a = S.audit, months = monthsOf(a), list = mode === 'month' ? months : a.dates, i = list.indexOf(cur), last = list.length - 1;
  const lab = mode === 'month' ? ymLabel(cur) : `${fmtDate(cur)} · ${new Date(cur + 'T00:00').toLocaleDateString('en-GB', { weekday: 'long' })}`;
  const what = mode === 'month' ? 'month' : 'day';
  return `<section class="card pbar" aria-label="Period">
    <div class="seg" role="tablist" aria-label="Show"><button role="tab" data-hm="month" aria-selected="${mode === 'month'}">Monthly</button><button role="tab" data-hm="day" aria-selected="${mode === 'day'}">Daily</button></div>
    <div class="pnav"><button class="btn ghost nav" id="pp" ${i <= 0 ? 'disabled' : ''} aria-label="Earlier ${what}" title="Earlier ${what}">‹</button>
      <button class="btn pcur" id="pcur" aria-expanded="false" aria-controls="ppick" title="Choose another ${what}">${icon('cal')}<b>${esc(lab)}</b><span class="small muted">change</span></button>
      <button class="btn ghost nav" id="pn" ${i >= last ? 'disabled' : ''} aria-label="Later ${what}" title="Later ${what}">›</button></div>
    ${i < last ? `<button class="btn ghost sm" id="plast">Latest ${what}</button>` : `<span class="small muted">latest ${what}</span>`}
  </section><div id="ppick" class="card ppick" hidden></div>`;
}
function wirePeriod(main, mode, cur) {
  const a = S.audit, months = monthsOf(a), list = mode === 'month' ? months : a.dates, i = list.indexOf(cur);
  const go = v => { if (mode === 'month') S.homeYm = v; else S.sel = v; homePage(main); wireTop(); };
  $$('[data-hm]', main).forEach(b => b.onclick = () => { if (b.dataset.hm === mode) return; S.homeMode = b.dataset.hm;
    if (b.dataset.hm === 'day') { const ds = a.dates.filter(d => d.startsWith(cur)); if (ds.length && !(S.sel && S.sel.startsWith(cur))) S.sel = ds.at(-1); }
    else S.homeYm = ymOf(cur);
    homePage(main); wireTop(); });
  $('#pp').onclick = () => i > 0 && go(list[i - 1]);
  $('#pn').onclick = () => i < list.length - 1 && go(list[i + 1]);
  const pl = $('#plast'); if (pl) pl.onclick = () => go(list.at(-1));
  $('#pcur').onclick = () => {
    const pk = $('#ppick'), open = pk.hidden; pk.hidden = !open; $('#pcur').setAttribute('aria-expanded', open);
    if (!open) return;
    if (mode === 'day') { pk.innerHTML = '<div id="cal2"></div><div class="row small muted calkey"><span class="status good">under 1 %</span><span class="status warn">1–2 %</span><span class="status bad">2 % +</span><span class="status miss">not entered</span></div>'; calendar2(cur); }
    else monthPicker(cur, main);
  };
}
// a year of months, each coloured by its substation loss; ‹ › move a year
function monthPicker(cur, main) {
  const a = S.audit, months = monthsOf(a), Y = S.pickY || +cur.slice(0, 4), first = +months[0].slice(0, 4), lastY = +months.at(-1).slice(0, 4);
  const cells = Array.from({ length: 12 }, (_, k) => { const ym = `${Y}-${String(k + 1).padStart(2, '0')}`, m = months.includes(ym) ? monthX(ym) : null, l = m?.bal.SS.loss;
    return `<button class="mpc ${m ? lossCls(l) : 'miss'} ${ym === cur ? 'sel' : ''}" data-ym="${ym}" ${m ? '' : 'disabled'} aria-pressed="${ym === cur}"><b>${MONS[k]}</b><span class="num">${m && l != null ? l.toFixed(2) + ' %' : m ? '–' : ''}</span>${m ? `<small>${m.days} days</small>` : ''}</button>`; }).join('');
  const pk = $('#ppick');
  pk.innerHTML = `<div class="mpk"><div class="mph"><button class="btn ghost nav" data-y="-1" ${Y <= first ? 'disabled' : ''} aria-label="Earlier year">‹</button><b>${Y}</b><button class="btn ghost nav" data-y="1" ${Y >= lastY ? 'disabled' : ''} aria-label="Later year">›</button></div><div class="mpg">${cells}</div>
    <div class="row small muted calkey"><span class="status good">loss under ${LIM.lo} %</span><span class="status warn">${LIM.lo}–${LIM.hi} %</span><span class="status bad">${LIM.hi} % +</span></div></div>`;
  pk.onclick = e => { const y = e.target.closest('[data-y]'); if (y) { S.pickY = Y + +y.dataset.y; monthPicker(cur, main); return; }
    const b = e.target.closest('[data-ym]'); if (!b || b.disabled) return; S.homeYm = b.dataset.ym; S.pickY = null; homePage(main); wireTop(); };
}
const MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// beside the day's notes: the month the day sits in, so far
function monthSoFar(sel) {
  const a = S.audit, ym = ymOf(sel), m = monthX(ym), xs = a.dates.filter(d => d.startsWith(ym) && d <= sel).map(d => a.day(d)).filter(Boolean);
  const over = xs.filter(x => x.bal.SS.loss != null && Math.abs(x.bal.SS.loss) >= LIM.lo).length;
  const R = loadingRows(null, ym).filter(r => r.rp != null).sort((p, q) => q.rp - p.rp)[0];
  return `<section class="card msf"><h3>${icon('cal')} ${ymLabel(ym)} so far<span class="sp"></span><a class="small" href="#" id="tomonth">Monthly view ›</a></h3>
    <div class="msf-g"><div><span class="lab">Substation loss</span><b class="num ${lossCls(m?.bal.SS.loss)}-t">${m?.bal.SS.loss != null ? m.bal.SS.loss.toFixed(2) : '–'}<small> %</small></b><span class="small muted">${m ? m.bal.SS.lossMU.toFixed(3) + ' MU' : ''}</span></div>
      <div><span class="lab">Average loading</span><b class="num">${m ? m.loadMW.toFixed(0) : '–'}<small> MW</small></b><span class="small muted">${m ? m.days + ' days entered' : ''}</span></div>
      <div><span class="lab">Days over ${LIM.lo} %</span><b class="num ${over ? 'bad-t' : ''}">${over}</b><span class="small muted">of ${xs.length} up to ${fmtDate(sel).replace(/-\d{4}$/, '')}</span></div>
      <div><span class="lab">Highest maximum</span><b class="num ${R && R.rp > 80 ? 'warn-t' : ''}">${R ? R.rp.toFixed(0) : '–'}<small> %</small></b><span class="small muted">${R ? esc(R.e.name) : 'not in the register'}</span></div></div></section>`;
}

// ---------- home, the month ----------
function monthInsights(ym, m, pm, xs, R, ck, miss) {
  const a = S.audit, nm = a.norms(), out = [], L = m.bal.SS.loss;
  if (L != null) out.push({ level: Math.abs(L) < LIM.lo ? 'good' : Math.abs(L) < LIM.hi ? 'warn' : 'bad', text: `Substation loss for the month is ${L.toFixed(2)} % (${m.bal.SS.lossMU.toFixed(3)} MU); the usual is about ${nm.avgLoss.SS.toFixed(2)} %.` });
  if (pm && pm.bal.SS.loss != null && L != null) out.push({ level: 'info', text: `Against ${ymLabel(ymShift(ym, -1))}: loss ${L >= pm.bal.SS.loss ? 'up' : 'down'} by ${Math.abs(L - pm.bal.SS.loss).toFixed(2)} points, average load ${m.loadMW >= pm.loadMW ? 'up' : 'down'} ${Math.abs(100 * (m.loadMW - pm.loadMW) / pm.loadMW).toFixed(1)} %.` });
  const over = xs.filter(x => x.bal.SS.loss != null && Math.abs(x.bal.SS.loss) >= LIM.lo);
  if (over.length) out.push({ level: 'bad', text: `${over.length} day${over.length > 1 ? 's' : ''} over ${LIM.lo} %: ${over.slice(0, 5).map(x => fmtDate(x.date).replace(/-\d{4}$/, '')).join(', ')}${over.length > 5 ? '…' : ''}.` });
  for (const k of ['B4', 'B2']) { const l = m.bal[k].loss; if (l != null && Math.abs(l) >= LIM.lo) out.push({ level: Math.abs(l) >= LIM.hi ? 'bad' : 'warn', text: `${k === 'B4' ? '400' : '220'} kV bus loss for the month is ${l.toFixed(2)} %.` }); }
  if (miss.length) out.push({ level: 'warn', text: `${miss.length} date${miss.length > 1 ? 's are' : ' is'} not entered in this month.` });
  const hi = R.filter(r => r.rp != null).sort((p, q) => q.rp - p.rp);
  if (hi.length) out.push({ level: hi[0].rp > 80 ? 'warn' : 'good', text: `Highest maximum loading: ${hi[0].e.name} at ${hi[0].rp.toFixed(0)} % of rating${hi[0].r.date ? ' on ' + fmtDate(hi[0].r.date) : ''}.` });
  else out.push({ level: 'info', text: 'No maximum loading entered for this month yet.' });
  const ha = R.filter(r => r.mp != null).sort((p, q) => q.mp - p.mp)[0];
  if (ha) out.push({ level: ha.mp > 80 ? 'warn' : 'info', text: `Busiest on average: ${ha.e.name}, ${ha.mmw.toFixed(0)} MW (${ha.mp.toFixed(0)} % of rating).` });
  ck.filter(c => c.lv !== 'info').slice(0, 3).forEach(c => out.push({ level: c.lv, text: `${c.e.name}: ${c.t}` }));
  return out;
}
function homeMonth(main) {
  const a = S.audit, months = monthsOf(a), ym = S.homeYm && months.includes(S.homeYm) ? S.homeYm : months.at(-1), m = monthX(ym), pm = monthX(ymShift(ym, -1));
  const nDays = new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate(), last = a.dates.at(-1);
  const xs = a.dates.filter(d => d.startsWith(ym)).map(d => a.day(d)).filter(Boolean), miss = a.missingDates().filter(d => d.startsWith(ym));
  const nm = a.norms(), L = m.bal.SS.loss, R = loadingRows(null, ym);
  const ck = MAXEL.flatMap(e => checks(e, rowAt(e.id, ym), ym).map(c => ({ e, ...c })));
  const ldCh = pm ? 100 * (m.loadMW - pm.loadMW) / pm.loadMW : null, clean = y => y != null && Math.abs(y) < 5 ? y : null;
  const hour = new Date().getHours(), greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const twelve = months.filter(z => z <= ym).slice(-12), mx = twelve.map(monthX);
  const items = monthInsights(ym, m, pm, xs, R, ck, miss), issues = items.filter(i => i.level === 'bad' || i.level === 'warn').length;
  const hiMax = R.filter(r => r.rp != null).sort((p, q) => q.rp - p.rp)[0];
  const head = L == null ? `Loss for ${ymLabel(ym)} <em>cannot be worked out</em> yet` : Math.abs(L) < LIM.lo ? `${ymLabel(ym)} is <em>balanced</em> at ${L.toFixed(2)} %` : `Loss of ${L.toFixed(2)} % in ${ymLabel(ym)} <em>needs a look</em>`;
  const say = `${greet}, ${S.user.name}. In ${ymLabel(ym)} (${xs.length} of ${nDays} days entered) the substation carried ${m.loadMW.toFixed(0)} MW on average${ldCh == null ? '' : `, ${Math.abs(ldCh).toFixed(1)} % ${ldCh >= 0 ? 'above' : 'below'} the month before`}.${hiMax ? ` The highest maximum was ${hiMax.e.name} at ${hiMax.rp.toFixed(0)} % of rating.` : ''} ${issues ? `I found ${issues} point${issues > 1 ? 's' : ''} worth checking.` : 'Everything sits within its usual range.'}`;
  const kpi = (lab, v, foot, sp, cls, unit = '%', dp = 2, k = '') => `<div class="card kpi ${cls}" ${k ? `data-k="${k}" role="button" tabindex="0" title="Show the 12-month trend"` : ''}><div class="lab">${lab}</div><div class="val"><span data-count="${v ?? ''}" data-dp="${dp}">–</span><small> ${unit}</small></div><div class="foot">${foot}</div>${sp}</div>`;
  const ser = f => mx.map(z => z ? f(z) : null);
  const bar = (p, cls = '') => p == null ? '' : `<i class="lb2"><b style="width:${Math.min(100, p).toFixed(0)}%" class="${p > 80 ? 'w' : cls}"></b></i>`;
  const pc = p => p == null ? '–' : `<span class="${p > 80 ? 'warn-t' : ''}">${p.toFixed(0)} %</span>`;
  const days = Array.from({ length: nDays }, (_, k) => { const d = `${ym}-${String(k + 1).padStart(2, '0')}`, x = a.has(d) ? a.day(d) : null, l = x?.bal.SS.loss;
    const c = d > last ? 'fut' : !x ? 'na' : l == null ? 'na' : Math.abs(l) < LIM.lo ? 'g' : Math.abs(l) < LIM.hi ? 'w' : 'b';
    return `<button class="hc ${c}" data-day="${d}" ${d > last ? 'disabled' : ''} title="${fmtDate(d)} · ${x ? (l == null ? 'no balance' : l.toFixed(2) + ' %') : d > last ? '' : 'not entered'}">${k + 1}</button>`; }).join('');
  main.innerHTML = top('Overview', `Latest readings: <b>${fmtDate(last)}</b> · showing the month of <b>${ymLabel(ym)}</b>`) +
  (miss.length ? `<div class="alert" role="alert">${icon('alert')}<div><b>${miss.length} date${miss.length > 1 ? 's are' : ' is'} not entered in ${ymLabel(ym)}.</b><div class="chips">${miss.map(d => `<a class="chip" href="#/entry/${d}">${fmtDate(d)}</a>`).join('')}</div></div></div>` : '') +
  queryBar() + periodBar('month', ym) +
  `<div class="hero stagger">
    <section class="card lead ai-card" aria-label="Audit assistant">
      <div class="eyebrow"><span class="orb lg" aria-hidden="true"></span>Audit assistant · ${ymLabel(ym)}</div>
      <h2>${head}</h2><p class="say" id="say"></p>
      <div class="chips">
        <a class="btn pri sm" href="#/report">${icon('report')} Monthly audit</a>
        <a class="btn sm" href="#/card/ss/${ym}">${icon('cards')} Report card</a>
        <a class="btn sm" href="#/maxload/${ym}">${icon('gauge')} Max-min loading</a>
        <a class="btn sm" href="#/sld" id="tosld">${icon('sld')} Energy flow</a>
        <button class="btn ai sm" id="askh">${icon('spark')} Ask anything</button>
      </div>
      <details class="notice in-ai"><summary><h3>${icon('spark')} What I noticed<span class="sp"></span><span class="muted small">${items.length} point${items.length === 1 ? '' : 's'}${issues ? ` · <span class="warn-t">${issues} to check</span>` : ''}</span></h3></summary><ul class="insights" id="ins"></ul></details>
    </section>
    <section class="card losscard" aria-label="Substation loss">
      <div class="lc-hd"><span class="lab">Substation loss · ${ymLabel(ym)}</span><a class="small" href="#/card/ss/${ym}">Report card ›</a></div>
      <div class="lc-v ${lossCls(L)}"><span data-count="${L ?? ''}" data-dp="2">–</span><small>%</small><span class="lc-mu num">${m.bal.SS.lossMU.toFixed(3)} MU</span></div>
      ${lossMeter(L, { usual: nm.avgLoss.SS, range: p1090(xs.map(y => clean(y.bal.SS.loss))), label: 'Substation loss' })}
      <div class="lc-legend small muted"><span><i class="k usual"></i>usual ${nm.avgLoss.SS.toFixed(2)} % (all-time average)</span><span><i class="k rng"></i>middle 80 % of the month's days</span></div>
      ${balanceBars(
        [{ name: '400 kV lines in', v: sumI(m, L4B), color: 'var(--a1)' }, { name: '220 kV feeders in', v: sumI(m, F2B), color: 'var(--amber)' }],
        [{ name: '400 kV lines out', v: sumE(m, L4B), color: 'var(--a3)' }, { name: '220 kV feeders out', v: sumE(m, F2B), color: 'var(--a2)' }])}
    </section>
  </div>
  <div class="grid g5 stagger kpis" style="margin-bottom:18px">
    ${kpi('Substation loss', L, `${m.bal.SS.lossMU.toFixed(3)} MU · usual ${nm.avgLoss.SS.toFixed(2)} %`, spark(ser(y => clean(y.bal.SS.loss)), { band: [0, LIM.lo] }), lossCls(L), '%', 2, 'ss')}
    ${kpi('400 kV bus loss', m.bal.B4.loss, `${m.bal.B4.lossMU.toFixed(3)} MU · usual ${nm.avgLoss.B4.toFixed(2)} %`, spark(ser(y => clean(y.bal.B4.loss)), { color: 'var(--a2)', band: [0, LIM.lo] }), lossCls(m.bal.B4.loss), '%', 2, 'b4')}
    ${kpi('220 kV bus loss', m.bal.B2.loss, `${m.bal.B2.lossMU.toFixed(3)} MU · usual ${nm.avgLoss.B2.toFixed(2)} %`, spark(ser(y => clean(y.bal.B2.loss)), { color: 'var(--a3)', band: [0, LIM.lo] }), lossCls(m.bal.B2.loss), '%', 2, 'b2')}
    ${kpi('ICT loss', m.ict.loss, `${m.ict.lossMU.toFixed(3)} MU · HV ${m.ict.E.toFixed(1)} → LV ${m.ict.I.toFixed(1)}`, spark(ser(y => clean(y.ict.loss)), { color: 'var(--a4)', band: [0, LIM.lo] }), lossCls(m.ict.loss), '%', 2, 'ict')}
    ${kpi('Average loading', m.loadMW, ldCh == null ? `${m.days} days` : `${ldCh >= 0 ? '▲' : '▼'} ${Math.abs(ldCh).toFixed(1)} % on ${ymLabel(ymShift(ym, -1))}`, spark(ser(y => y.loadMW), { color: 'var(--amber)' }), '', 'MW', 0, 'mw')}
  </div>
  <section class="card flow" style="margin-bottom:18px" aria-label="Energy flow">
    <h3>${icon('bolt')} Energy flow · average MW over ${ymLabel(ym)}<span class="sp"></span>
      <span class="legend"><span><i style="background:var(--a1)"></i>import</span><span><i style="background:var(--a3)"></i>export</span><span><i style="background:var(--a2)"></i>transformation</span><span><i style="background:var(--amber)"></i>reverse flow</span></span></h3>
    <div class="wrap">${flowSVG(m.mw, { B4: m.bal.B4.loss, B2: m.bal.B2.loss }, { ictPct: m.ictPct, href: id => `#/card/${id}/${ym}` })}</div>
    <div class="small muted" style="margin-top:6px">The month's energy ÷ the hours of its audit days. Click a line, a bus or an ICT to open its report card.</div>
  </section>
  <section class="card" style="margin-bottom:18px"><h3>${icon('report')} Loading, month by month<span class="sp"></span><span class="muted small">average and highest day · tap a month to open it</span></h3>
    <div id="trend"></div><div class="small muted" id="trendnote" style="margin-top:4px"></div></section>
  <section class="card" style="margin-bottom:18px" id="ldsec">${ldSection(ym)}</section>
  <div class="grid g2">
    <section class="card"><h3>${icon('bolt')} ICT loading <span class="sp"></span><span class="muted small">${ymLabel(ym)}</span></h3>
      <div class="ictl">${[0, 1].map(i => { const r = R[i], ap = r.mp, mp2 = r.rp; return `<a class="ictl-r" href="#/card/ict${i + 1}/${ym}"><div class="row" style="justify-content:space-between"><b>${esc(r.e.name)}</b></div>
        <div class="c-avg"><div class="row small" style="justify-content:space-between"><span>Average</span><span class="num">${m.ictMW[i].toFixed(0)} MW · <b>${ap != null ? ap.toFixed(0) : '–'} %</b></span></div><div class="ld"><i style="width:${Math.max(0, Math.min(100, ap || 0))}%" class="${ap > 80 ? 'warn' : ''}"></i><span class="m80"></span></div></div>
        <div class="c-max" style="margin-top:6px"><div class="row small" style="justify-content:space-between"><span>Maximum</span><span class="num">${r.r ? `${r.rmva != null ? r.rmva.toFixed(0) : '–'} MVA · <b>${mp2.toFixed(0)} %</b>` : 'not entered'}</span></div><div class="ld"><i style="width:${Math.max(0, Math.min(100, mp2 || 0))}%" class="${mp2 > 90 ? 'bad' : mp2 > 80 ? 'warn' : ''}" ></i><span class="m80"></span></div>${r.r?.date ? `<div class="small muted">${fmtDate(r.r.date)} ${esc(r.r.time || '')}</div>` : ''}</div></a>`; }).join('')}</div>
      <div class="small muted" style="margin-top:12px">ICT loss ${m.ict.loss == null ? '–' : m.ict.loss.toFixed(2) + ' %'} · ${m.ict.lossMU.toFixed(3)} MU · rating 501 MVA, mark at 80 %</div>
    </section>
    <section class="card"><h3>${icon('users')} Twin circuits · share of the pair</h3><div class="grid g2t">${twins(m)}</div></section>
  </div>${loss30Html()}`;
  wirePeriod(main, 'month', ym); wireLd(main, ym); bindLv(main); wireLoss30(main);
  main.querySelectorAll('[data-count]').forEach(el => countUp(el, el.dataset.count === '' ? null : +el.dataset.count, +el.dataset.dp, 1200));
  typewrite($('#say'), say, 10);
  $('#askh').onclick = palette;
  $('#tosld').onclick = () => { S.sldMode = 'month'; S.sldYm = ym; };
  $('#ins').innerHTML = items.map((it, i) => `<li style="animation-delay:${300 + i * 110}ms"><span class="k ${it.level}"></span><span>${esc(it.text)}</span></li>`).join('');
  const labs = twelve.map(z => `${MONS[+z.slice(5) - 1]} ${z.slice(2, 4)}`), tips = twelve.map(ymLabel);
  const dayMax = twelve.map(z => { const v = a.dates.filter(d => d.startsWith(z)).map(d => a.day(d)).filter(y => y?.full).map(y => y.loadMW).filter(Number.isFinite); return v.length ? Math.max(...v) : null; });
  const show = () => { chart($('#trend'), { labels: labs, tipLabels: tips, h: 260, sel: twelve.indexOf(ym), pick: i => { S.homeYm = twelve[i]; homePage(main); wireTop(); },
    series: [{ name: 'Average MW', values: ser(y => y.loadMW), color: 'var(--a1)', type: 'area', fmt: v => v.toFixed(0) + ' MW' }, { name: 'Highest day, MW', values: dayMax, color: 'var(--amber)', type: 'line', fmt: v => v.toFixed(0) + ' MW' }],
    fmt: v => v.toFixed(0), unit: 'MW' });
    $('#trendnote').textContent = "Average: the month's substation import divided by the hours of its audit days. Highest day: the day with the largest average load in that month."; };
  show();
  $$('.kpi[data-k]', main).forEach(c => { const go = () => { $('#trend').closest('.card').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' }); }; c.onclick = go; c.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }; });
}

// Loading of ICTs and lines for one month: average MW with its change on the month before, % of rating,
// and the maximum from the register. The section has its own ‹ › to step a month without leaving the page.
// A month with no maximum entered shows Maximum struck through and its columns hidden.
function ldSection(ym) {
  const months = [...new Set(S.audit.dates.map(d => d.slice(0, 7)))], i = months.indexOf(ym);
  const R = loadingRows(null, ym), P = new Map(loadingRows(null, ymShift(ym, -1)).map(r => [r.e.id, r.mmw])), hasMax = R.some(r => r.r);
  const bar = p => p == null ? '' : `<i class="lb2"><b style="width:${Math.min(100, p).toFixed(0)}%" class="${p > 80 ? 'w' : ''}"></b></i>`;
  const pc = p => p == null ? '–' : `<span class="${p > 80 ? 'warn-t' : ''}">${p.toFixed(0)} %</span>`;
  const chg = (now, prev) => { if (now == null || !(prev > 1)) return ''; const c = 100 * (now - prev) / prev, z = Math.abs(c) < 0.5;
    return `<span class="chg ${z ? 'eq' : c > 0 ? 'up' : 'dn'}" title="${ymLabel(ymShift(ym, -1))}: ${prev.toFixed(0)} MW">${z ? '■' : c > 0 ? '▲' : '▼'} ${Math.abs(c).toFixed(0)} %</span>`; };
  const nav = (k, lab) => { const t = months[i + k]; return `<button class="btn ghost xs" data-ldm="${t || ''}" ${t ? '' : 'disabled'} aria-label="${t ? ymLabel(t) : ''}">${lab}</button>`; };
  return `<h3>${icon('gauge')} Loading of ICTs and lines · ${ymLabel(ym)}<span class="mnav">${nav(-1, '‹ ' + (months[i - 1] ? ymLabel(months[i - 1]) : ''))}${nav(1, (months[i + 1] ? ymLabel(months[i + 1]) : '') + ' ›')}</span><span class="sp"></span>${lvToggle('Show', { noMax: !hasMax })}${spanToggle()}</h3>
    <div class="scroll ${hasMax ? '' : 'nomaxd'}"><table class="tbl ldt"><thead><tr><th class="l">Element</th><th>Rating</th><th class="c-avg">Average<small>MW · on ${ymLabel(ymShift(ym, -1))}</small></th><th class="c-avg">Average<small>% rating</small></th><th class="c-max">Maximum<small>A · MW</small></th><th class="c-max">Maximum<small>% rating</small></th><th class="c-max">When</th><th class="c-max">Minimum<small>A · MW</small></th><th class="c-max">Load factor</th><th class="c-max">Highest<small>${spanLabel()} · A · %</small></th></tr></thead><tbody>
    ${R.map(r => `<tr><td class="l"><a href="#/card/${r.e.id}/${ym}"><b>${esc(r.e.name)}</b></a></td><td>${r.R.v} ${r.R.u}</td><td class="c-avg"><b>${r.mmw != null ? r.mmw.toFixed(0) : '–'}</b> ${chg(r.mmw, P.get(r.e.id))}</td><td class="pc c-avg">${pc(r.mp)}${bar(r.mp)}</td>
      <td class="c-max">${r.r ? `<b>${r.r.A != null ? r.r.A.toFixed(0) : '–'}</b> · ${r.r.MW != null ? r.r.MW.toFixed(0) : '–'}` : '<span class="muted">not entered</span>'}</td><td class="pc c-max">${pc(r.rp)}${bar(r.rp)}</td><td class="c-max">${r.r ? atDT(r.r, false) : '–'}</td><td class="c-max">${hasMin(r.r) ? `<b>${r.r.mnA != null ? r.r.mnA.toFixed(0) : '–'}</b> · ${r.r.mnMW != null ? +r.r.mnMW.toFixed(1) : '–'}<br>${atDT(asMin(r.r), false)}` : '–'}</td>
      <td class="c-max">${r.lf != null ? r.lf.toFixed(0) + ' %' : '–'}</td><td class="c-max">${r.all ? `${r.all.A != null ? r.all.A.toFixed(0) : '–'} · ${r.allp != null ? r.allp.toFixed(0) : '–'} %` : '–'}</td></tr>`).join('')}</tbody></table></div>
    <p class="small muted" style="margin:8px 2px 0">Average from the energy audit, with ▲ ▼ its change on ${ymLabel(ymShift(ym, -1))}; maximum from the maximum loading register${hasMax ? '' : ` (<b>not entered for ${ymLabel(ym)} yet</b>)`}. Load factor = average ÷ maximum MW. <a href="#/maxload/${ym}">Maximum loading page ›</a></p>`;
}
function wireLd(main, ym) {
  const sec = $('#ldsec', main); if (!sec) return;
  sec.onclick = e => { const b = e.target.closest('[data-ldm]'); if (!b || !b.dataset.ldm) return; sec.innerHTML = ldSection(b.dataset.ldm); bindLv(sec); };
  bindLv(sec);
}

// two months side by side: the previous month and the present one. The month holding the chosen day is
// in full colour; the other is greyed until a date in it is picked. ‹ › move the pair a month at a time.
function calendar2(sel) {
  const a = S.audit, last = a.dates.at(-1), ymOf = d => d.slice(0, 7);
  const shift = (ym, n) => { const [y, m] = ym.split('-').map(Number), d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const present = ymOf(iso(new Date())) > ymOf(last) ? ymOf(iso(new Date())) : ymOf(last);
  if (!S.calR || S.calFor !== sel) S.calFor = sel, S.calR = ymOf(sel) === present || ymOf(sel) === shift(present, -1) ? present : shift(ymOf(sel), 1);
  const R = S.calR, Lm = shift(R, -1), active = ymOf(sel);
  const month = ym => {
    const [y, m] = ym.split('-').map(Number), n = new Date(y, m, 0).getDate(), pad = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    let h = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<div class="h">${d}</div>`).join('') + '<div></div>'.repeat(pad);
    for (let i = 1; i <= n; i++) {
      const d = `${ym}-${String(i).padStart(2, '0')}`, fut = d > last, has = a.has(d), x = has ? a.day(d) : null, l = x && x.bal.SS.loss;
      const cls = fut ? 'fut' : !has ? 'miss' : !x ? '' : lossCls(l);
      h += `<button class="d ${cls} ${d === sel ? 'sel' : ''}" data-d="${d}" ${fut ? 'disabled' : ''} title="${fmtDate(d)}${fut ? '' : has ? (l != null ? ` · loss ${l.toFixed(2)} %` : '') : ' · not entered'}" aria-label="${fmtDate(d)}${has && l != null ? `, loss ${l.toFixed(2)} %` : fut ? '' : ', not entered'}" aria-pressed="${d === sel}">${i}</button>`;
    }
    const st = a.dates.filter(d => ymOf(d) === ym).map(d => a.day(d)).filter(Boolean), worst = st.filter(x => x.bal.SS.loss == null || Math.abs(x.bal.SS.loss) >= LIM.lo).length;
    return `<div class="mo ${ym === active ? 'on' : 'off'}"><div class="mh"><b>${monthName(...ym.split('-').map(Number))}</b><span class="small muted">${st.length} day${st.length === 1 ? '' : 's'}${worst ? ` · <span class="bad-t">${worst} over ${LIM.lo} %</span>` : ''}</span></div><div class="cal">${h}</div></div>`;
  };
  const c = $('#cal2');
  c.innerHTML = `<div class="cal2"><button class="btn ghost sm nav" data-sh="-1" aria-label="Earlier months">‹</button>${month(Lm)}${month(R)}<button class="btn ghost sm nav" data-sh="1" aria-label="Later months" ${R >= present ? 'disabled' : ''}>›</button></div>`;
  c.onclick = e => {
    const n = e.target.closest('[data-sh]'); if (n) { S.calR = shift(S.calR, +n.dataset.sh); calendar2(sel); return; }
    const b = e.target.closest('[data-d]'); if (!b || b.disabled) return;
    if (!a.has(b.dataset.d)) { location.hash = '#/entry/' + b.dataset.d; return; }
    S.sel = b.dataset.d; homePage($('#main')); wireTop();
  };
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
      for (const n of NAV.filter(n => n.id && shown(n))) if (!lc || n.label.toLowerCase().includes(lc)) opts.push({ ic: n.ic, label: `Go to ${n.label}`, run: () => { close(); if (n.url) location.href = n.url; else location.hash = '#/' + n.id; } });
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
// the 12-months / all-time switch redraws the page it sits on (the download previews redraw themselves)
document.addEventListener('kea:lv', e => { if (e.detail && e.detail.span && !/^#\/(downloads|maxload\/report)/.test(location.hash)) { const y = scrollY; route(); requestAnimationFrame(() => scrollTo(0, y)); } });
