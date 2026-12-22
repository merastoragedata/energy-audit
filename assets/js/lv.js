// Show or hide the average and the maximum loading, everywhere: screen charts, tables and downloads.
// One preference for the whole portal, kept in the browser. At least one of the two stays on.
const K = 'kea.lv';
export function lv() {
  try { const o = JSON.parse(localStorage.getItem(K) || '{}'); return { avg: o.avg !== false, max: o.max !== false }; }
  catch { return { avg: true, max: true }; }
}
export function applyLv() {
  const o = lv(), r = document.documentElement;
  r.classList.toggle('lv-noavg', !o.avg); r.classList.toggle('lv-nomax', !o.max);
}
export function setLv(k, on) {
  const o = lv(); o[k] = on;
  if (!o.avg && !o.max) o[k === 'avg' ? 'max' : 'avg'] = true;
  localStorage.setItem(K, JSON.stringify(o));
  applyLv();
  document.dispatchEvent(new CustomEvent('kea:lv', { detail: o }));
}
/** The two switches. bindLv(root) wires every one inside root; the change event redraws what listens. */
export const lvToggle = (label = 'Show', opt = {}) => { const o = lv();
  return `<div class="ch-tg lvt" role="group" aria-label="${label}"><button type="button" data-lv="avg" aria-pressed="${o.avg}" title="Show or hide the average loading">Average</button>${opt.noMax
    ? `<button type="button" data-lvx aria-pressed="false" disabled title="The maximum loading is not entered for this month yet">Maximum</button>`
    : `<button type="button" data-lv="max" aria-pressed="${o.max}" title="Show or hide the maximum loading">Maximum</button>`}</div>`; };
export function bindLv(root = document) {
  root.querySelectorAll('[data-lv]').forEach(b => { if (b._lv) return; b._lv = 1;
    b.onclick = e => { e.stopPropagation(); setLv(b.dataset.lv, b.getAttribute('aria-pressed') !== 'true'); }; });
}
document.addEventListener('kea:lv', e => document.querySelectorAll('[data-lv]').forEach(b => b.setAttribute('aria-pressed', String(e.detail[b.dataset.lv]))));
applyLv();

// How far back the maximum loading reaches where a "highest ever" is shown: the last 12 months (the default) or all time.
const KS = 'kea.span';
export const span = () => { try { return localStorage.getItem(KS) === 'all' ? 'all' : '12m'; } catch { return '12m'; } };
export const spanLabel = (cap = false) => span() === 'all' ? (cap ? 'All-time' : 'all-time') : (cap ? 'Last 12 months' : 'last 12 months');
export function setSpan(v) { localStorage.setItem(KS, v); document.dispatchEvent(new CustomEvent('kea:lv', { detail: { ...lv(), span: v } })); }
export const spanToggle = () => `<div class="ch-tg spt" role="group" aria-label="Maximum over"><button type="button" data-span="12m" aria-pressed="${span() === '12m'}" title="The highest in the last 12 months">12 months</button><button type="button" data-span="all" aria-pressed="${span() === 'all'}" title="The highest ever recorded">All time</button></div>`;
/** The rows of a register inside the span: the last 12 months up to ym (or the latest month), or every row. */
export function inSpan(rows, ym) {
  if (span() === 'all' || !rows.length) return rows;
  const end = ym || rows.reduce((m, r) => r.ym > m ? r.ym : m, ''), d = new Date(+end.slice(0, 4), +end.slice(5) - 12, 1);
  const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return rows.filter(r => r.ym > from && r.ym <= end);
}
document.addEventListener('click', e => { const b = e.target.closest?.('[data-span]'); if (!b || b.disabled) return; e.stopPropagation(); setSpan(b.dataset.span); });
document.addEventListener('kea:lv', () => document.querySelectorAll('[data-span]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.span === span()))));
