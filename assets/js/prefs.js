// Display choices follow the user, not the browser: which loading (average / maximum) is shown, values on
// graphs, the graph axis, report view switches, animations and dark mode. They are kept in this browser for a
// quick start and in Supabase per user (table kea.prefs), so another device opens with the same choices.
import { store, rpc } from './api.js';
import { VIEW } from './report.js';

const KEYS = ['kea.lv', 'kea.vals', 'kea.axis3', 'kea.rep.view2', 'kea.motion', 'kea.theme', 'kea.autonext', 'kea.reptab', 'kea.dupok'];
let pushT = 0, quiet = false;
const snapshot = () => { const o = {}; KEYS.forEach(k => { const v = localStorage.getItem(k); if (v != null) o[k] = v; }); return o; };
function schedule() {
  if (store.demo || !store.user?.sess) return;
  clearTimeout(pushT); pushT = setTimeout(() => rpc('kea_prefs_set', { p_session: store.user.sess, p_prefs: snapshot() }).catch(() => { }), 800);
}
const setItem = Storage.prototype.setItem, removeItem = Storage.prototype.removeItem;
Storage.prototype.setItem = function (k, v) { setItem.call(this, k, v); if (this === localStorage && !quiet && KEYS.includes(k)) schedule(); };
Storage.prototype.removeItem = function (k) { removeItem.call(this, k); if (this === localStorage && !quiet && KEYS.includes(k)) schedule(); };

/** Bring this user's saved choices into the browser. Returns true when something changed. */
export async function syncPrefs() {
  if (store.demo || !store.user?.sess) return false;
  const j = await rpc('kea_prefs_get', { p_session: store.user.sess });
  if (!j.prefs) { schedule(); return false; }   // first time for this user: keep what this browser has
  let ch = false; quiet = true;
  try {
    for (const k of KEYS) { const v = j.prefs[k] ?? null; if (localStorage.getItem(k) !== v) { ch = true; v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } }
  } finally { quiet = false; }
  if (ch) { try { Object.assign(VIEW, { spare: false, meter: false, ssloss: false }, JSON.parse(localStorage.getItem('kea.rep.view2') || '{}')); } catch { } }
  return ch;
}
export function applyTheme() {
  const d = document.documentElement;
  d.dataset.theme = localStorage.getItem('kea.theme') === 'dark' ? 'dark' : 'light';
  d.dataset.motion = localStorage.getItem('kea.motion') || 'on';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', d.dataset.theme === 'dark' ? '#0B1220' : '#F4F7FB');
}
