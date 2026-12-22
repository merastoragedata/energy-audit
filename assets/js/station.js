// Station load: the substation's own consumption, taken from the MSEDCL station-supply meter (form column AZ,
// cumulative kWh read each morning with the other meters). Each day's kWh is the difference of two readings;
// over 24 hours it gives the average kW drawn by the station (lighting, battery chargers, cooling, compressors…).
// The page shows the month and the record: highest and lowest day, the trend, weekdays, the duration curve, the
// share of the energy the substation passes, and every reading that does not fit, with a value to use. A value
// is only suggested; the operator opens the day and chooses.
import { fmtDate } from './engine.js';
import { $, $$, esc, icon } from './ui.js';
import { S, isAdmin } from './state.js';
import { top } from './app.js';
import { chart } from './chart.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ok = v => v != null && Number.isFinite(v);
const f = (v, dp = 0) => ok(v) ? v.toFixed(dp) : '–';
const ymL = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const ymLong = ym => new Date(+ym.slice(0, 4), +ym.slice(5) - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const DAY = 864e5, P = d => new Date(d + 'T00:00:00');
const med = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

/** Every day with two readings: kWh used, average kW, and whether it fits the days around it. */
export function stationDays() {
  const a = S.audit; if (!a) return [];
  const mf = +(S.meters?.AUX?.mf) || 1, out = [];
  for (const d of a.dates) {
    const p = a.prevDate(d); if (!p) continue;
    const v0 = a.raw(p, 'AUX'), v1 = a.raw(d, 'AUX'); if (v0 == null || v1 == null) continue;
    const gap = Math.round((P(d) - P(p)) / DAY); if (gap < 1) continue;
    const kwh = (v1 - v0) * mf;
    const y0 = a.day(d), ss = y0?.full ? y0.bal.SS.I : null;   // MU into the substation
    out.push({ d, p, gap, read: v1, kwh, day: kwh / gap, kw: kwh / (24 * gap), ss });
  }
  // fit: against the median of the 30 days before and after (a reading error stands out, a season does not)
  out.forEach((o, i) => { const w = out.slice(Math.max(0, i - 15), i + 16).filter(z => z !== o && z.day >= 0).map(z => z.day), m = med(w); o.norm = m;
    o.lv = o.kwh < 0 ? 'bad' : m && o.day > 3 * m + 50 ? 'bad' : m && o.day > 1.8 * m + 30 ? 'warn' : m && o.day < 0.25 * m ? 'warn' : '';
    o.why = o.kwh < 0 ? `the reading ${f(o.read)} is below the one before (${f(o.read - o.kwh / mf)})` : o.lv ? `${f(o.day)} kWh a day against a usual ${f(m)} kWh` : ''; });
  return out;
}

export function stationPage(main, arg) {
  const all = stationDays(), good = all.filter(o => !o.lv);
  const yms = [...new Set(all.map(o => o.d.slice(0, 7)))].sort().reverse();
  if (!all.length) { main.innerHTML = top('Station load (MSEDCL)', 'The substation’s own consumption') + `<section class="card empty">${icon('info')} No station-supply readings yet. Enter the MSEDCL station-supply meter (kWh) with the daily readings, column AZ of the form.</section>`; return; }
  const ym = yms.includes(arg) ? arg : yms[0], days = all.filter(o => o.d.startsWith(ym)), gd = days.filter(o => !o.lv);
  const sum = gd.reduce((s, o) => s + o.kwh, 0), nD = gd.reduce((s, o) => s + o.gap, 0), avgDay = nD ? sum / nD : null;
  const hi = gd.reduce((b, o) => !b || o.day > b.day ? o : b, null), lo = gd.reduce((b, o) => !b || o.day < b.day ? o : b, null);
  const monthOf = m => { const z = good.filter(o => o.d.startsWith(m)), n = z.reduce((s, o) => s + o.gap, 0); return n ? { m, kwh: z.reduce((s, o) => s + o.kwh, 0), n, day: z.reduce((s, o) => s + o.kwh, 0) / n, ss: z.reduce((s, o) => s + (o.ss || 0), 0), kss: z.reduce((s, o) => s + (ok(o.ss) ? o.kwh : 0), 0) } : null; };
  const prevYm = yms[yms.indexOf(ym) + 1], ly = `${+ym.slice(0, 4) - 1}-${ym.slice(5)}`, pm = prevYm ? monthOf(prevYm) : null, lm = monthOf(ly), cm = monthOf(ym);
  const share = cm && cm.ss > 0 ? 100 * (cm.kss / 1e6) / cm.ss : null;   // kWh against MU passed
  const dlt = (now, then) => ok(now) && ok(then) && then > 0 ? `<span class="rh-d ${now > then ? 'up' : 'dn'}">${now > then ? '▲' : '▼'} ${f(Math.abs(100 * (now - then) / then), 1)} %</span>` : '';
  const months = yms.slice(0, 24).reverse().map(monthOf).filter(Boolean);
  const bad = all.filter(o => o.lv).slice(-40).reverse();
  const tile = (lab, val, foot, cls = '') => `<div class="mr-k ${cls}"><span>${lab}</span><b>${val}</b><small>${foot}</small></div>`;
  main.innerHTML = top('Station load (MSEDCL)', 'The substation’s own consumption, from the station-supply meter') + `
  <section class="card mr-top"><div class="st-intro small"><b>${icon('bolt')} What this is</b> The MSEDCL connection feeds the substation itself: lighting, battery chargers, transformer cooling, air conditioning, compressors. Its kWh meter is read every morning with the others; the difference of two readings is the day's use, and over 24 hours the average kW.${(+S.meters?.AUX?.mf || 1) !== 1 ? ` Multiplying factor ${esc(S.meters.AUX.mf)} applied.` : ''}</div>
    <div class="mr-pick"><button class="btn ghost sm" data-step="1" aria-label="Previous month"${yms.indexOf(ym) >= yms.length - 1 ? ' disabled' : ''}>‹</button><select id="stMonth" aria-label="Month">${yms.map(m => `<option value="${m}"${m === ym ? ' selected' : ''}>${ymLong(m)}</option>`).join('')}</select><button class="btn ghost sm" data-step="-1" aria-label="Next month"${yms.indexOf(ym) <= 0 ? ' disabled' : ''}>›</button><a class="btn sm" href="#/downloads/station/${ym}">${icon('down')} Report</a></div></section>
  <div class="mr-ks">
    ${tile('Used in the month', `${f(sum)}<small> kWh</small>`, `${nD} day${nD === 1 ? '' : 's'} read${days.length > gd.length ? ` · ${days.length - gd.length} left out (see checks)` : ''}`)}
    ${tile('Average load', `${f(avgDay / 24, 1)}<small> kW</small>`, `${f(avgDay)} kWh a day ${dlt(cm?.day, pm?.day)}${pm ? ' on ' + ymL(prevYm) : ''}`)}
    ${tile('Highest day', hi ? `${f(hi.kw, 1)}<small> kW</small>` : '–', hi ? `${fmtDate(hi.d)} · ${f(hi.day)} kWh` : '', hi && avgDay && hi.day > 1.4 * avgDay ? 'warn' : '')}
    ${tile('Lowest day', lo ? `${f(lo.kw, 1)}<small> kW</small>` : '–', lo ? `${fmtDate(lo.d)} · ${f(lo.day)} kWh` : '')}
    ${tile('Peak ÷ average', hi && avgDay ? `${f(hi.day / avgDay, 2)}` : '–', 'how uneven the days are')}
    ${tile('Share of energy passed', ok(share) ? `${f(share * 1000, 1)}<small> kWh/MU</small>` : '–', ok(share) ? `${f(share, 4)} % of the substation's import` : '')}
    ${lm ? tile('Same month last year', `${f(lm.day / 24, 1)}<small> kW</small>`, `${f(lm.day)} kWh a day ${dlt(cm?.day, lm.day)}`) : ''}
  </div>
  <div class="st-g2">
    <section class="card"><header class="mr-ch"><b>${icon('chart')} Each day · ${ymLong(ym)}</b><span class="small muted">kWh used · line: 7-day average</span></header><div id="stDay"></div></section>
    <section class="card"><header class="mr-ch"><b>${icon('cal')} Month by month</b><span class="small muted">average kW · highest and lowest day</span></header><div id="stMon"></div></section>
    <section class="card"><header class="mr-ch"><b>${icon('gauge')} Load duration · ${ymL(ym)}</b><span class="small muted">days sorted from the highest</span></header><div id="stDur"></div></section>
    <section class="card"><header class="mr-ch"><b>${icon('cal')} Day of the week</b><span class="small muted">average kWh, last 90 days</span></header><div id="stWk"></div></section>
  </div>
  <div class="st-g2">
    <section class="card"><header class="mr-ch"><b>${icon('review')} Readings that do not fit</b>${bad.length ? `<span class="status warn">${bad.length}</span>` : '<span class="status good">none</span>'}</header>
      <p class="small muted" style="margin:2px 0 8px">Each day is compared with the 30 days around it. Such a day is left out of the month's figures above. Open the day to correct the reading; the entry page offers values (a typing error, or the last reading plus the usual use). Nothing changes until you save there.</p>
      ${bad.length ? `<div class="scroll"><table class="tbl"><thead><tr><th class="l">Date</th><th>Reading</th><th>kWh / day</th><th>Usual</th><th class="l">Why</th><th></th></tr></thead><tbody>${bad.map(o => `<tr><td class="l">${fmtDate(o.d)}</td><td class="num">${f(o.read)}</td><td class="num ${o.lv}-t">${f(o.day)}</td><td class="num">${f(o.norm)}</td><td class="l small">${esc(o.why)}</td><td><a class="btn sm" href="#/entry/${o.d}">${icon('edit')} Open</a></td></tr>`).join('')}</tbody></table></div>` : `<div class="mr-none">${icon('check')} Every station-supply reading fits the days around it.</div>`}</section>
    <section class="card"><header class="mr-ch"><b>${icon('report')} The days of ${ymL(ym)}</b></header><div class="scroll" style="max-height:420px"><table class="tbl"><thead><tr><th class="l">Date</th><th>Reading</th><th>kWh</th><th>Avg kW</th><th>vs usual</th></tr></thead><tbody>
      ${days.slice().reverse().map(o => `<tr${o.lv ? ` class="${o.lv}"` : ''}><td class="l">${fmtDate(o.d)}${o.gap > 1 ? ` <small class="muted">(${o.gap} days)</small>` : ''}</td><td class="num">${f(o.read)}</td><td class="num">${f(o.kwh)}</td><td class="num">${f(o.kw, 1)}</td><td class="num">${o.norm ? (o.day >= o.norm ? '+' : '') + f(100 * (o.day - o.norm) / o.norm) + ' %' : '–'}</td></tr>`).join('')}</tbody></table></div></section>
  </div>`;
  document.body.dataset.page = 'station';
  const sel = $('#stMonth'); sel.onchange = () => { location.hash = '#/station/' + sel.value; };
  $$('[data-step]', main).forEach(b => b.onclick = () => { const m = yms[yms.indexOf(ym) + +b.dataset.step]; if (m) location.hash = '#/station/' + m; });
  // daily: kWh with its 7-day average (the average is drawn but only the kWh is labelled)
  const ma = days.map((o, i) => { const w = days.slice(Math.max(0, i - 6), i + 1).filter(z => !z.lv).map(z => z.day); return w.length ? mean(w) : null; });
  chart($('#stDay'), { label: 'kWh each day', labels: days.map(o => String(+o.d.slice(8))), tipLabels: days.map(o => fmtDate(o.d) + (o.lv ? ' · does not fit' : '')), h: 250, unit: 'kWh', fmt: v => v.toFixed(0), bars: true,
    series: [{ name: 'kWh used', values: days.map(o => o.lv ? null : o.day), color: '#0ea5e9', type: 'bar', main: true }, { name: '7-day average', values: ma, color: '#0f766e', type: 'line', labels: false }],
    ref: ok(avgDay) ? [{ v: avgDay, label: `month ${f(avgDay)}` }] : [] });
  const mh = months.map(m => { const z = good.filter(o => o.d.startsWith(m.m)); return { hi: Math.max(...z.map(o => o.kw)), lo: Math.min(...z.map(o => o.kw)) }; });
  chart($('#stMon'), { label: 'Average kW each month', labels: months.map(m => `${MON[+m.m.slice(5) - 1]} ${m.m.slice(2, 4)}`), tipLabels: months.map(m => `${ymLong(m.m)} · ${f(m.kwh)} kWh in ${m.n} days`), h: 250, unit: 'kW', fmt: v => v.toFixed(1), sel: months.findIndex(m => m.m === ym),
    pick: i => { location.hash = '#/station/' + months[i].m; },
    series: [{ name: 'Range of days', type: 'range', lo: mh.map(x => x.lo), hi: mh.map(x => x.hi), values: mh.map(x => x.hi), color: '#94a3b8' }, { name: 'Average kW', values: months.map(m => m.day / 24), color: '#0ea5e9', type: 'line', main: true }] });
  const dur = gd.map(o => o.kw).sort((p, q) => q - p);
  chart($('#stDur'), { label: 'Load duration', labels: dur.map((_, i) => String(i + 1)), tipLabels: dur.map((_, i) => `${i + 1} of ${dur.length} days at or above`), h: 210, unit: 'kW', fmt: v => v.toFixed(1), series: [{ name: 'Average kW of the day', values: dur, color: '#6366f1', type: 'area' }] });
  const last = good.slice(-90), wk = WD.map((_, i) => mean(last.filter(o => o.gap === 1 && P(o.d).getDay() === i).map(o => o.day)));
  chart($('#stWk'), { label: 'Average by weekday', labels: WD, h: 210, unit: 'kWh', fmt: v => v.toFixed(0), bars: true, series: [{ name: 'Average kWh', values: wk, color: '#14b8a6', type: 'bar' }] });
  void isAdmin;
}
