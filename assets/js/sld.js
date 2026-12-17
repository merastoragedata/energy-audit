// Interactive single line diagram of 400/220 kV R.S. Karjat, redrawn from the station SLD
// (doc 11-Jan-2022, revision of 01-Nov-2025). Live MW and interruptions come from the audit data.
import { S } from './state.js';
import { fmtDate, addDays } from './engine.js';
import { $, $$, esc, icon, reduced } from './ui.js';
import { areaChart } from './viz.js';
import { top } from './app.js';

const W = 1700, H = 1180;
const Y4 = { b1: 150, b2: 430, aux: 505 }, Y2 = { aux: 715, m1: 790, m2: 850, tb: 1010 };
const DIA = [
  { x: 220, up: '413', tie: '414', dn: '415' }, { x: 440, up: '410', tie: '411', dn: '412' },
  { x: 660, up: '407', tie: '408', dn: '409' }, { x: 880, up: '404', tie: '405', dn: '406' },
  { x: 1100, up: '401', tie: '402', dn: '403' },
];
const ICTS = [
  { id: 'ICT3', n: 3, hv: '409', lv: '202', x: 580, bx: 230, ry: 655, future: true },
  { id: 'ICT2', n: 2, hv: '406', lv: '203', x: 800, bx: 380, ry: 668 },
  { id: 'ICT1', n: 1, hv: '403', lv: '204', x: 1020, bx: 520, ry: 681 },
];
const SPX = 1420;
const B220 = [['201', 110, 'fut'], ['202', 230, 'ictlv'], ['203', 380, 'ictlv'], ['204', 520, 'ictlv'], ['205', 640, 'feeder'], ['206', 740, 'feeder'],
  ['207', 840, 'bc'], ['208', 940, 'tbc'], ['209', 1040, 'feeder'], ['210', 1140, 'feeder'], ['211', 1240, 'feeder'], ['212', 1340, 'feeder'], ['213', 1440, 'fut'], ['214', 1540, 'fut']];

// ---------- element register ----------
const c400 = b => ['89A', '89AE', '52', 'CT', '89BE', '89B'].map(s => `${b}-${s}`);
const EL = {
  '413': { name: 'Lonikand 2', sub: '400 kV line · 85.4 km', kind: 'line', volt: 400, ch: '413', doc: '11-Jan-2022', codes: ['413-LA', '413-CVT', '413-WT', '413-89L', '413-89LE1', '413-89LE2', ...c400('413')] },
  '410': { name: 'Lonikand 1', sub: '400 kV line · 85.4 km', kind: 'line', volt: 400, ch: '410', doc: '11-Jan-2022', codes: ['410-LA', '410-CVT', '410-WT', '410-89L', '410-89LE1', '410-89LE2', ...c400('410')] },
  '407': { name: 'Girawali 2', sub: '400 kV line · 214.6 km', kind: 'line', volt: 400, ch: '407', doc: '11-Jan-2022', codes: ['407-LA', '407-CVT', '407-WT', '407-89L', '407-89LE1', '407-89LE2', ...c400('407')] },
  '404': { name: 'Girawali 1', sub: '400 kV line · 214.4 km', kind: 'line', volt: 400, ch: '404', doc: '11-Jan-2022', codes: ['404-LA', '404-CVT', '404-WT', '404-89L', '404-89LE1', '404-89LE2', ...c400('404')] },
  '401': { name: 'Bus reactor', sub: '125 MVAr · 400 kV', kind: 'reactor', volt: 400, codes: ['401-LA1', '401-LA2', '401-B/R', '401-89R', '401-89RE1', '401-89RE2', ...c400('401')] },
  '415': { name: 'Bay 415', sub: '400 kV future bay', kind: 'future', volt: 400, ch: '415', future: true, codes: ['415-89L', '415-89LE1', '415-89LE2', '415-WT', '415-CVT', '415-LA', ...c400('415')] },
  '412': { name: 'Bay 412', sub: '400 kV future bay', kind: 'future', volt: 400, ch: '412', future: true, codes: ['412-89L', '412-89LE1', '412-89LE2', '412-WT', '412-CVT', '412-LA', ...c400('412')] },
  '409': { name: 'ICT-3 HV bay', sub: '400 kV · ICT-3 is future', kind: 'icthv', volt: 400, ch: 'H3', future: true, codes: [...c400('409'), '409-89S', '409-89T', '409-89TE', '409-LA'] },
  '406': { name: 'ICT-2 HV bay', sub: '400 kV side of ICT-2', kind: 'icthv', volt: 400, ch: 'H2', doc: '11-Jan-2022', codes: [...c400('406'), '406-CVT', '406-89C', '406-89CE1', '406-89CE2', '406-89S', '406-89T', '406-89TE', '406-LA'] },
  '403': { name: 'ICT-1 HV bay', sub: '400 kV side of ICT-1', kind: 'icthv', volt: 400, ch: 'H1', doc: '11-Jan-2022', codes: [...c400('403'), '403-CVT', '403-89C', '403-89CE1', '403-89CE2', '403-89S', '403-89T', '403-89TE', '403-LA'] },
  '400': { name: 'Bay 400', sub: 'Bus-II to 400 kV aux bus (spare ICT)', kind: 'aux', volt: 400, codes: ['400-89A', '400-89AE', '400-52', '400-CT', '400-89BE', '400-89B', '400-89S', '400-89SE', '400-89T', '400-89TE', '400-LA'] },
  ICT1: { name: 'ICT-1', sub: '400/220/33 kV · 3 × 167 MVA', kind: 'ict', ict: 1, hv: 'H1', lv: 'L1', doc: '11-Jan-2022', codes: ['403', '204'] },
  ICT2: { name: 'ICT-2', sub: '400/220/33 kV · 3 × 167 MVA', kind: 'ict', ict: 2, hv: 'H2', lv: 'L2', doc: '11-Jan-2022', codes: ['406', '203'] },
  ICT3: { name: 'ICT-3', sub: '400/220/33 kV · 3 × 167 MVA (future)', kind: 'ict', ict: 3, hv: 'H3', future: true, codes: ['409', '202'] },
  ICTS: { name: 'Spare ICT', sub: '400/220/33 kV · 167 MVA single-phase spare', kind: 'ict', hv: 'HS', doc: '11-Jan-2022', codes: ['400-89S', '400-89T', '200-89S', '200-LA', '200-89S1E', '200-89S2E'] },
  '201': { name: 'Bay 201', sub: '220 kV future bay', kind: 'future', volt: 220, ch: '201', future: true },
  '202': { name: 'ICT-3 LV bay', sub: '220 kV · ICT-3 is future', kind: 'ictlv', volt: 220, ch: '202', future: true },
  '203': { name: 'ICT-2 LV bay', sub: '220 kV side of ICT-2', kind: 'ictlv', volt: 220, ch: 'L2' },
  '204': { name: 'ICT-1 LV bay', sub: '220 kV side of ICT-1', kind: 'ictlv', volt: 220, ch: 'L1' },
  '205': { name: 'Ahilyanagar', sub: '220 kV line · 79.6 km', kind: 'feeder', volt: 220, ch: '205', doc: '07-Sep-2022' },
  '206': { name: 'Bhose', sub: '220 kV line · 40.7 km', kind: 'feeder', volt: 220, ch: '206', doc: '07-Sep-2022' },
  '207': { name: 'Bus coupler', sub: '220 kV main bus-I ↔ main bus-II', kind: 'bc', volt: 220, ch: 'BC' },
  '208': { name: 'Transfer bus coupler', sub: '220 kV · TBC', kind: 'tbc', volt: 220, ch: 'TBC' },
  '209': { name: 'Shirsuphal', sub: '220 kV line · 19.84 km', kind: 'feeder', volt: 220, ch: '209', doc: '23-Aug-2024' },
  '210': { name: 'Bhigwan', sub: '220 kV line · 19.84 km', kind: 'feeder', volt: 220, ch: '210', doc: '23-Aug-2024' },
  '211': { name: 'Jeur 1', sub: '220 kV line · 50.69 km', kind: 'feeder', volt: 220, ch: '211', doc: '29-Oct-2024' },
  '212': { name: 'Jeur 2', sub: '220 kV line · 50.69 km', kind: 'feeder', volt: 220, ch: '212', doc: '29-Oct-2024' },
  '213': { name: 'Bay 213', sub: '220 kV future bay', kind: 'future', volt: 220, ch: '213', future: true },
  '214': { name: 'Bay 214', sub: '220 kV future bay', kind: 'future', volt: 220, future: true },
  B1: { name: '400 kV main bus-I', sub: '50 kA / 3 s · 4 × AAAC Morculla 640 sq mm', kind: 'bus', volt: 400, bal: 'B4' },
  B2: { name: '400 kV main bus-II', sub: '50 kA / 3 s · 4 × AAAC Morculla 640 sq mm', kind: 'bus', volt: 400, bal: 'B4' },
  AUX4: { name: '400 kV aux bus', sub: '50 kA / 3 s · 4.0" IPS Al tube · for the spare ICT', kind: 'bus', volt: 400 },
  AUX2: { name: '220 kV ICT aux bus', sub: '50 kA / 3 s · 4.0" IPS Al tube · for the spare ICT', kind: 'bus', volt: 220 },
  M1: { name: '220 kV main bus-I', sub: '50 kA / 3 s · 4 × AAAC Morculla 640 sq mm', kind: 'bus', volt: 220, bal: 'B2' },
  M2: { name: '220 kV main bus-II', sub: '50 kA / 3 s · 4 × AAAC Morculla 640 sq mm', kind: 'bus', volt: 220, bal: 'B2' },
  TB: { name: '220 kV transfer (aux) bus', sub: '50 kA / 3 s · 2 × AAAC Morculla 640 sq mm', kind: 'bus', volt: 220 },
};
['414', '411', '408', '405', '402'].forEach((t, i) => { const d = DIA[i]; EL[t] = { name: `Tie bay ${t}`, sub: `Middle breaker between ${EL[d.up].name} and ${EL[d.dn].name}`, kind: 'tie', volt: 400, codes: c400(t) }; });
for (const [id, , k] of B220) if (!EL[id].codes) EL[id].codes = (k === 'bc' ? ['89A', '89B', '52', 'CT'] : k === 'tbc' ? ['89A', '89B', '52', 'CT'] : k === 'ictlv' ? ['89A', '89B', '52', '89T', 'CT', '89C', '89T1', '89T1E', '89S', 'LA'] : ['89A', '89B', '52', '89L', '89LE', 'CT', '89C', 'WT', 'CC', 'LA']).map(s => `${id}-${s}`);

// ---------- drawing helpers ----------
const vh = (x, y1, y2, hops = []) => {
  const s = Math.sign(y2 - y1); let d = `M${x} ${y1}`;
  for (const h of hops.filter(h => (h - y1) * s > 8 && (y2 - h) * s > 8).sort((a, b) => (a - b) * s)) d += ` V${h - 6 * s} A6 6 0 0 ${s > 0 ? 1 : 0} ${x} ${h + 6 * s}`;
  return d + ` V${y2}`;
};
const dot = (x, y) => `<circle class="dot" cx="${x}" cy="${y}" r="3.6"/>`;
const code = (x, y, t, a = 'start') => `<text class="code" x="${x}" y="${y}" text-anchor="${a}">${esc(t)}</text>`;
const iso = (x, y, c, h = false) => (h
  ? `<rect class="mask" x="${x - 8}" y="${y - 4}" width="16" height="8"/><circle class="pin" cx="${x - 6}" cy="${y}" r="1.8"/><circle class="pin" cx="${x + 6}" cy="${y}" r="1.8"/><path class="blade" d="M${x - 6} ${y}L${x + 5} ${y - 7}"/>`
  : `<rect class="mask" x="${x - 4}" y="${y - 8}" width="8" height="16"/><circle class="pin" cx="${x}" cy="${y - 6}" r="1.8"/><circle class="pin" cx="${x}" cy="${y + 6}" r="1.8"/><path class="blade" d="M${x} ${y + 6}L${x + 7} ${y - 5}"/>`) + (c ? code(x + 11, y + 3, c) : '');
const cb = (x, y, c) => `<g class="cb"><rect x="${x - 7}" y="${y - 7}" width="14" height="14" rx="2.5"/><path d="M${x - 4.5} ${y - 4.5}L${x + 4.5} ${y + 4.5}M${x + 4.5} ${y - 4.5}L${x - 4.5} ${y + 4.5}"/></g>` + (c ? code(x + 12, y + 3, c) : '');
const ct = (x, y, c) => `<circle class="ct" cx="${x}" cy="${y}" r="5.5"/>` + (c ? code(x + 12, y + 3, c) : '');
const arrowUp = (x, y) => `<path class="tip" d="M${x - 6} ${y + 10}L${x} ${y}L${x + 6} ${y + 10}"/>`;
const arrowDn = (x, y) => `<path class="tip" d="M${x - 6} ${y - 10}L${x} ${y}L${x + 6} ${y - 10}"/>`;
const la = (x, y, side = 1) => `<path class="c thin" d="M${x} ${y}h${18 * side}"/><rect class="sym" x="${side > 0 ? x + 18 : x - 34}" y="${y - 4}" width="16" height="8" rx="2"/><path class="c thin" d="M${x + 34 * side} ${y}h${6 * side}m0 -5v10"/>`;
const cvt = (x, y) => `<path class="c thin" d="M${x} ${y}h16v10h8"/><circle class="sym" cx="${x + 30}" cy="${y + 8}" r="6"/><circle class="sym" cx="${x + 38}" cy="${y + 4}" r="6"/><circle class="sym" cx="${x + 38}" cy="${y + 13}" r="6"/>`;
const wt = (x, y) => `<path class="sym" d="M${x} ${y - 7}a6 6 0 1 1 0 14"/>`;
const flow = (id, d, dir = 1) => `<path class="cur" data-flow="${id}" data-dir="${dir}" d="${d}"/>`;
const pill = (id, x, y, a = 'end') => `<g class="mw" data-mw="${id}" data-a="${a}" transform="translate(${x} ${y})"><rect rx="11" height="24" y="-17"/><text y="0"></text></g>`;
const label = (x, y, id, a = 'middle') => `<text class="nm" x="${x}" y="${y}" text-anchor="${a}">${esc(EL[id].name)}</text><text class="sm" x="${x}" y="${y + 16}" text-anchor="${a}">${esc(EL[id].sub.split(' · ').slice(-1)[0])}</text>`;
const g = (id, cls, inner) => `<g class="el ${cls} ${EL[id].future ? 'futg' : ''}" data-id="${id}" tabindex="0" role="button" aria-label="${esc(EL[id].name + ', ' + EL[id].sub)}">${inner}</g>`;

function build() {
  let s = '';
  // ----- 400 kV buses -----
  const bus = (id, y, x1, x2, cls, lab, la2) => g(id, cls, `<path class="hit" d="M${x1} ${y}H${x2}"/><path class="c bus" d="M${x1} ${y}H${x2}"/><text class="bl" x="${la2 === 'end' ? x2 : x1 + 4}" y="${y - 10}" text-anchor="${la2 || 'start'}">${lab}</text>`);
  s += bus('B1', Y4.b1, 70, 1360, 'v4', '400 kV MAIN BUS-I') + bus('B2', Y4.b2, 70, 1360, 'v4', '400 kV MAIN BUS-II') + bus('AUX4', Y4.aux, 520, 1480, 'v4 auxb', '400 kV AUX BUS', 'end');
  // ----- diameters -----
  for (const d of DIA) {
    const x = d.x, f = x - 80, T1 = 240, T2 = 340;
    // upper element
    const up = d.up, U = EL[up];
    let path = vh(f, 70, T1, [Y4.b1]) + ` H${x}`;
    let inner = `<path class="hit" d="${path} M${x} ${Y4.b1}V${T1}"/><path class="c" d="M${x} ${Y4.b1}V${T1}"/>${dot(x, Y4.b1)}${iso(x, 170, up + '-89A')}${cb(x, 196, up + '-52')}${ct(x, 214)}${iso(x, 226)}`;
    if (U.kind === 'reactor') {
      path = vh(f, 96, T1, [Y4.b1]) + ` H${x}`;
      inner += `<path class="c" d="${path}"/><path class="sym coil" d="M${f} 58v6c8 0 8 8 0 8c8 0 8 8 0 8c8 0 8 8 0 8v8"/>${la(f, 50)}${iso(f, 200, up + '-89R')}${dot(x, T1)}<text class="nm" x="${f - 14}" y="62" text-anchor="end">Bus reactor</text><text class="sm" x="${f - 14}" y="78" text-anchor="end">125 MVAr</text>`;
    } else {
      inner += `<path class="c" d="${path}"/>${flow(up, path)}${arrowUp(f, 66)}${la(f, 92)}${cvt(f, 108)}${wt(f, 136)}${iso(f, 200, up + '-89L')}${dot(x, T1)}${label(f, 26, up)}${pill(up, f - 10, 118)}`;
    }
    s += g(up, 'v4', inner);
    // tie
    s += g(d.tie, 'v4', `<path class="hit" d="M${x} ${T1}V${T2}"/><path class="c" d="M${x} ${T1}V${T2}"/>${iso(x, 262, d.tie + '-89A')}${cb(x, 290, d.tie + '-52')}${ct(x, 306)}${iso(x, 320, d.tie + '-89B')}<text class="sm tie" x="${x - 12}" y="294" text-anchor="end">${d.tie}</text>`);
    // lower element
    const dn = d.dn, D = EL[dn], ict = ICTS.find(i => i.hv === dn);
    let low = `<path class="c" d="M${x} ${T2}V${Y4.b2}"/>${dot(x, Y4.b2)}${dot(x, T2)}${iso(x, 362, dn + '-89B')}${ct(x, 376)}${cb(x, 394, dn + '-52')}${iso(x, 414, dn + '-89A')}`;
    if (ict) {
      const p = `M${x} ${T2}H${f}` + vh(f, T2, 585, [Y4.b2, Y4.aux]).slice(`M${f} ${T2}`.length);
      low += `<path class="hit" d="${p}"/><path class="c ${ict.future ? 'fut' : ''}" d="${p}"/>${ict.future ? '' : flow(dn, p)}<path class="c ${ict.future ? 'fut' : ''}" d="M${f + 34} ${Y4.aux}V545H${f}"/>${dot(f + 34, Y4.aux)}${dot(f, 545)}${iso(f + 34, 525, dn + '-89S')}${iso(f, 565, dn + '-89T')}`;
    } else {
      const p = `M${x} ${T2}H${f}V${Y4.b2 - 6}`;
      low += `<path class="hit" d="${p}V480"/><path class="c" d="${p}"/><path class="c fut" d="M${f} ${Y4.b2 - 6}A6 6 0 0 1 ${f} ${Y4.b2 + 6}V478"/>${arrowDn(f, 482)}<text class="sm" x="${f}" y="500" text-anchor="middle">future bay</text>`;
    }
    s += g(dn, 'v4', low + `<path class="hit" d="M${x} ${T2}V${Y4.b2}"/>`);
  }
  // bay 400: bus-II to aux bus
  s += g('400', 'v4', `<path class="hit" d="M1300 ${Y4.b2}V${Y4.aux}"/><path class="c" d="M1300 ${Y4.b2}V${Y4.aux}"/>${dot(1300, Y4.b2)}${dot(1300, Y4.aux)}${iso(1300, 448, '400-89B')}${cb(1300, 468, '400-52')}${iso(1300, 488, '400-89A')}<text class="sm" x="1288" y="472" text-anchor="end">400</text>`);
  // ----- ICTs -----
  const tx = (x, id, fut) => `<circle class="wind ${fut ? 'fut' : ''}" cx="${x}" cy="600" r="19"/><circle class="wind lv ${fut ? 'fut' : ''}" cx="${x}" cy="625" r="19"/><path class="sym" d="M${x + 22} 606l7 12h-14z"/>`;
  for (const i of ICTS) {
    const lvp = `M${i.x} 644V${i.ry}H${i.bx - 26}` + vh(i.bx - 26, i.ry, 985, [Y2.aux, Y2.m1, Y2.m2]).slice(`M${i.bx - 26} ${i.ry}`.length) + `H${i.bx}`;
    s += g(i.id, 'v2 ict', `<path class="c v4c ${i.future ? 'fut' : ''}" d="M${i.x} 585V581"/>${tx(i.x, i.id, i.future)}<path class="hit" d="M${i.x} 580V645"/>
      <text class="nm" x="${i.x + 34}" y="598">ICT-${i.n}</text><text class="sm" x="${i.x + 34}" y="614">${i.future ? 'future' : '3 × 167 MVA'}</text>${i.future ? '' : pill(i.id, i.x + 34, 634, 'start')}`);
    s += g(i.lv, 'v2', `<path class="hit" d="${lvp}"/><path class="c ${i.future ? 'fut' : ''}" d="${lvp}"/>${i.future ? '' : flow(i.lv, lvp)}<path class="c ${i.future ? 'fut' : ''}" d="M${i.bx - 26} 740H${i.bx - 46}V${Y2.aux}"/>${dot(i.bx - 26, 740)}${dot(i.bx - 46, Y2.aux)}${iso(i.bx - 46, 728, i.lv + '-89S')}${iso(i.bx - 26, 760, i.lv + '-89T1')}`);
  }
  // spare ICT
  s += g('ICTS', 'v2 ict', `<path class="c v4c" d="M${SPX} ${Y4.aux}V581"/>${dot(SPX, Y4.aux)}${iso(SPX, 530, '400-89S')}${iso(SPX, 560, '400-89T')}${tx(SPX, 'ICTS')}<path class="c" d="M${SPX} 644V${Y2.aux}"/>${dot(SPX, Y2.aux)}${iso(SPX, 680, '200-89S')}
    <path class="hit" d="M${SPX} ${Y4.aux}V${Y2.aux}"/><text class="nm" x="${SPX + 34}" y="598">Spare ICT</text><text class="sm" x="${SPX + 34}" y="614">167 MVA, 1-phase</text><text class="sm" x="${SPX + 34}" y="630">stand-by</text>`);
  // ----- 220 kV buses -----
  s += bus('AUX2', Y2.aux, 160, 1480, 'v2 auxb', '220 kV ICT AUX BUS', 'end') + bus('M1', Y2.m1, 60, 1600, 'v2', '220 kV MAIN BUS-I') + bus('M2', Y2.m2, 60, 1600, 'v2', '220 kV MAIN BUS-II') + bus('TB', Y2.tb, 60, 1600, 'v2', '220 kV TRANSFER (AUX) BUS');
  // bus PTs
  s += `<g class="v2 pt"><path class="c thin" d="M300 ${Y2.m1}V764"/>${dot(300, Y2.m1)}<circle class="sym" cx="300" cy="754" r="8"/><circle class="sym" cx="300" cy="744" r="8"/><text class="sm" x="314" y="752">bus PT-I</text>
    <path class="c thin" d="M300 ${Y2.m2}V876"/>${dot(300, Y2.m2)}<circle class="sym" cx="300" cy="886" r="8"/><circle class="sym" cx="300" cy="896" r="8"/><text class="sm" x="314" y="894">bus PT-II</text></g>`;
  // ----- 220 kV bays -----
  for (const [id, x, k] of B220) {
    const fut = k === 'fut' || EL[id].future, F = fut ? 'fut' : '';
    let inner = '';
    if (k === 'bc') {
      const p = vh(x, Y2.m1, 935, [Y2.m2]) + ` H${x + 24}V${Y2.m2}`;
      inner = `<path class="hit" d="${p}"/><path class="c" d="${p}"/>${dot(x, Y2.m1)}${dot(x + 24, Y2.m2)}${iso(x, 812, id + '-89A')}${cb(x, 900, id + '-52')}${ct(x, 920)}${iso(x + 24, 890, id + '-89B')}${pill(id, x - 10, 960)}`;
    } else {
      const sel = vh(x - 12, Y2.m1, 878, [Y2.m2]) + ` M${x + 12} ${Y2.m2}V878 M${x - 12} 878H${x + 12}`;
      inner = `<path class="c ${F}" d="${sel}"/>${dot(x - 12, Y2.m1)}${dot(x + 12, Y2.m2)}${iso(x - 12, 812, id + '-89A')}${iso(x + 12, 866)}`;
      if (k === 'tbc') {
        inner += `<path class="hit" d="M${x} ${Y2.m1}V${Y2.tb}"/><path class="c" d="M${x} 878V${Y2.tb}"/>${dot(x, Y2.tb)}${cb(x, 905, id + '-52')}${ct(x, 935)}${pill(id, x - 10, 970)}`;
      } else {
        inner += `<path class="c ${F}" d="M${x} 878V985"/>${cb(x, 905, id + '-52')}${iso(x, 938, id + (k === 'ictlv' ? '-89T' : '-89L'))}${ct(x, 960)}${dot(x, 985)}
          <path class="c ${F}" d="M${x} 985H${x + 22}V${Y2.tb}"/>${dot(x + 22, Y2.tb)}${iso(x + 22, 998, '', false)}`;
        if (k === 'ictlv') inner += `<path class="hit" d="M${x} ${Y2.m1}V1000"/><text class="nm" x="${x}" y="1106" text-anchor="middle">${esc(EL[id].name.replace(' bay', ''))}</text><text class="sm" x="${x}" y="1124" text-anchor="middle">bay ${id}</text>`;
        else {
          const p = vh(x, 985, 1076, [Y2.tb]);
          inner += `<path class="hit" d="M${x} ${Y2.m1}V1080"/><path class="c ${F}" d="${p}"/>${fut ? '' : flow(id, p)}${arrowDn(x, 1080)}${fut ? '' : wt(x, 1022) + la(x, 1040)}
            <text class="nm" x="${x}" y="1106" text-anchor="middle">${esc(fut ? 'Future' : EL[id].name)}</text><text class="sm" x="${x}" y="1124" text-anchor="middle">bay ${id}</text>${fut ? '' : `<text class="sm" x="${x}" y="1141" text-anchor="middle">${esc(EL[id].sub.split(' · ')[1])}</text>` + pill(id, x - 10, 1066)}`;
        }
      }
    }
    s += g(id, 'v2', inner + (k === 'bc' || k === 'tbc' ? `<text class="nm" x="${x}" y="1106" text-anchor="middle">${k === 'bc' ? 'Bus coupler' : 'TBC'}</text><text class="sm" x="${x}" y="1124" text-anchor="middle">bay ${id}</text>` : ''));
  }
  return `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Single line diagram, 400/220 kV R.S. Karjat"><defs>
    <filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    <text class="zone" x="1680" y="40" text-anchor="end">400 kV · one-and-a-half breaker</text><text class="zone" x="1680" y="1170" text-anchor="end">220 kV · double main and transfer bus</text>${s}</svg>`;
}

// 33 kV station transformer bays (inset)
const st33 = () => `<svg viewBox="0 0 360 300" role="img" aria-label="33 kV station transformer bays"><g class="v3">
  ${[[90, 'STN TRAFO-02', true], [270, 'STN TRAFO-01', false]].map(([x, n, f]) => `<text class="nm" x="${x}" y="22" text-anchor="middle">${n}</text><text class="sm" x="${x}" y="38" text-anchor="middle">33 kV / 433 V · 500 kVA</text>
    <circle class="wind" cx="${x}" cy="62" r="13"/><circle class="wind lv" cx="${x}" cy="82" r="13"/><path class="c" d="M${x} 95V150"/><path class="c ${f ? 'fut' : ''}" d="M${x} 150V262"/>${iso(x, 120, '')}${iso(x, 180, '')}
    <circle class="ct" cx="${x}" cy="208" r="5"/>${arrowDn(x, 266)}<text class="sm" x="${x}" y="288" text-anchor="middle">from MSEDCL${f ? ' (future)' : ''}</text>`).join('')}
  <path class="c" d="M90 150H270"/>${dot(90, 150)}${dot(270, 150)}${iso(180, 150, '', true)}<text class="sm" x="180" y="170" text-anchor="middle">3089T</text></g></svg>`;

// ---------- page ----------
let vb = { x: 0, y: 0, w: W, h: H };
export function sldPage(main, arg) {
  const a = S.audit, last = a.dates.at(-1);
  let d = S.sldDay && a.has(S.sldDay) ? S.sldDay : S.sel && a.has(S.sel) ? S.sel : last;
  main.innerHTML = top('Single line diagram', `400/220 kV, 1002 MVA sub-station, Karjat · S/S code J966 · drawn from the station SLD (revised 01-Nov-2025)`) +
  `<div class="card toolbar sld-tools">
    <div class="row" style="gap:6px"><button class="btn sm" id="dp" aria-label="Previous day">‹</button><input type="date" id="dd" value="${d}" max="${last}" aria-label="Day"><button class="btn sm" id="dn" aria-label="Next day">›</button></div>
    <label class="tg"><input type="checkbox" id="tLive" checked> Live MW</label>
    <label class="tg"><input type="checkbox" id="tCodes"> Equipment codes</label>
    <label class="tg"><input type="checkbox" id="tFut" checked> Future bays</label>
    <span class="sp"></span>
    <form id="sf" class="row" style="gap:6px" role="search"><input id="sq" list="sl" placeholder="Find a bay or code, e.g. 404-52" aria-label="Find a bay or equipment code" style="width:230px"><datalist id="sl">${Object.entries(EL).map(([k, e]) => `<option value="${esc(e.name)}">`).join('')}</datalist></form>
    <div class="row" style="gap:4px"><button class="btn sm" id="zo" aria-label="Zoom out">−</button><button class="btn sm" id="zf" aria-label="Fit to view">Fit</button><button class="btn sm" id="zi" aria-label="Zoom in">+</button></div>
  </div>
  <div class="sld-stage">
    <div class="sld-canvas sld" id="cv">${build()}</div>
    <aside class="card sld-panel" id="sp" aria-live="polite" aria-label="Details"></aside>
  </div>
      <div class="row small muted" style="margin-top:10px;gap:16px;flex-wrap:wrap"><span>${icon('info')} Drag to move · Ctrl + scroll or − / + to zoom · click any bay</span>
        <span><i class="lg v4b"></i>400 kV</span><span><i class="lg v2b"></i>220 kV</span><span><i class="lg dash"></i>future / not in service</span><span><i class="lg cur"></i>moving dots: direction of average power flow</span><span><i class="lg off"></i>interruption recorded</span></div>
  <div class="grid g12" style="margin-top:18px">
    <section class="card"><h3>${icon('bolt')} 33 kV station transformer bays</h3><div class="sld sld-mini">${st33()}</div>
      <p class="small muted" style="margin:8px 0 0">Station auxiliary supply comes from MSEDCL at 33 kV. Link isolator 3089T joins the two bays.</p></section>
    <section class="card"><h3>${icon('info')} Scheme at a glance<span class="sp"></span><span class="muted small" id="gd"></span></h3><div id="glance"></div><div class="facts">
      <div><b>400 kV</b><span>One-and-a-half breaker scheme with 5 diameters on main bus-I and bus-II, plus an aux bus that lets the spare ICT replace any ICT.</span></div>
      <div><b>220 kV</b><span>Double main bus with a transfer (aux) bus. Bus coupler 207 and transfer bus coupler 208.</span></div>
      <div><b>Transformation</b><span>ICT-1 and ICT-2 in service, 3 × 167 MVA each. ICT-3 is planned. One 167 MVA single-phase spare.</span></div>
      <div><b>Lines</b><span>400 kV: Girawali 1 and 2, Lonikand 1 and 2. 220 kV: Ahilyanagar, Bhose, Shirsuphal, Bhigwan, Jeur 1 and 2.</span></div>
      <div><b>Reactive</b><span>125 MVAr bus reactor in bay 401.</span></div></div>
      <p class="small muted" style="margin:12px 0 0">For understanding and the audit only. Use the station's approved SLD for switching.</p></section>
  </div>`;

  const cv = $('#cv'), svg = $('svg', cv), sp = $('#sp');
  const setVB = () => svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  const clampVB = t => { t.w = Math.min(W * 1.15, Math.max(260, t.w)); t.h = t.w * H / W; t.x = Math.min(W - t.w * .3, Math.max(-t.w * .7, t.x)); t.y = Math.min(H - t.h * .3, Math.max(-t.h * .7, t.y)); return t; };
  const go = t => { t = clampVB({ ...t }); if (reduced()) { vb = t; setVB(); return; } const f = { ...vb }, t0 = performance.now();
    const step = n => { const k = Math.min(1, (n - t0) / 480), e = 1 - Math.pow(1 - k, 3); for (const p in vb) vb[p] = f[p] + (t[p] - f[p]) * e; setVB(); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); };
  const zoom = (k, cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2) => go({ x: cx - (cx - vb.x) * k, y: cy - (cy - vb.y) * k, w: vb.w * k, h: vb.h * k });
  setVB();
  $('#zi').onclick = () => zoom(0.7); $('#zo').onclick = () => zoom(1 / 0.7); $('#zf').onclick = () => go({ x: 0, y: 0, w: W, h: H });
  cv.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const r = svg.getBoundingClientRect(), px = vb.x + (e.clientX - r.left) / r.width * vb.w, py = vb.y + (e.clientY - r.top) / r.height * vb.h;
    const k = Math.exp(e.deltaY * 0.0022), t = clampVB({ w: vb.w * k, h: 0, x: 0, y: 0 }); t.x = px - (e.clientX - r.left) / r.width * t.w; t.y = py - (e.clientY - r.top) / r.height * t.h; vb = clampVB(t); setVB(); }, { passive: false });
  let drag = null;
  cv.onpointerdown = e => { if (e.pointerType === 'touch' && vb.w >= W) return; drag = { x: e.clientX, y: e.clientY, vb: { ...vb }, moved: false }; };
  window.onpointermove = e => { if (!drag) return; const r = svg.getBoundingClientRect(), dx = (e.clientX - drag.x) * vb.w / r.width, dy = (e.clientY - drag.y) * vb.h / r.height;
    if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) { drag.moved = true; cv.classList.add('drag'); }
    if (drag.moved) { vb = clampVB({ ...drag.vb, x: drag.vb.x - dx, y: drag.vb.y - dy }); setVB(); } };
  window.onpointerup = () => { if (drag?.moved) cv.dataset.justDragged = '1'; drag = null; cv.classList.remove('drag'); setTimeout(() => delete cv.dataset.justDragged, 0); };

  const toggles = () => { cv.classList.toggle('nolive', !$('#tLive').checked); cv.classList.toggle('codes', $('#tCodes').checked); cv.classList.toggle('nofut', !$('#tFut').checked); };
  ['#tLive', '#tCodes', '#tFut'].forEach(k => $(k).onchange = toggles);

  // selection
  const select = (id, focus) => {
    S.sldSel = id; $$('.el.sel', svg).forEach(e => e.classList.remove('sel'));
    const el = id && svg.querySelector(`.el[data-id="${CSS.escape(id)}"]`);
    if (el) { el.classList.add('sel'); if (focus) { const b = el.getBBox(), pad = 120, w = Math.max(b.width + pad * 2, 1000); go({ x: b.x + b.width / 2 - w / 2, y: b.y + b.height / 2 - w * H / W / 2, w, h: w * H / W }); el.classList.remove('ping'); void el.getBBox(); el.classList.add('ping'); } }
    panel(id);
  };
  svg.addEventListener('click', e => { if (cv.dataset.justDragged) return; const el = e.target.closest('.el'); select(el ? el.dataset.id : null); });
  svg.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.el')) { e.preventDefault(); select(e.target.closest('.el').dataset.id); } });
  $('#sf').onsubmit = e => {
    e.preventDefault(); const q = $('#sq').value.trim().toLowerCase(); if (!q) return;
    const hit = Object.entries(EL).find(([k, x]) => k.toLowerCase() === q || x.name.toLowerCase() === q)
      || Object.entries(EL).find(([, x]) => (x.codes || []).some(c => c.toLowerCase() === q))
      || Object.entries(EL).find(([k, x]) => x.name.toLowerCase().includes(q) || k.toLowerCase().startsWith(q) || (x.codes || []).some(c => c.toLowerCase().startsWith(q)));
    if (hit) select(hit[0], true); else sp.innerHTML = `<h3>${icon('search')} No match</h3><p class="muted">Nothing matches “${esc(q)}”. Try a bay number (404), a name (Jeur 2) or a code (405-52).</p>`;
  };

  // live data
  const net = (mw, ch) => (mw[ch + 'I'] || 0) - (mw[ch + 'E'] || 0);
  const signed = (id, mw) => { const e = EL[id]; if (!e) return 0; if (e.kind === 'line') return net(mw, e.ch); if (e.kind === 'icthv') return -net(mw, e.ch); if (e.kind === 'ictlv') return net(mw, e.ch); return -net(mw, e.ch); };
  const live = () => {
    const x = a.day(d), mw = x ? x.mw : {};
    $('#dd').value = d; S.sldDay = d;
    const max = Math.max(50, ...['404', '407', '410', '413'].map(b => Math.abs(net(mw, b))));
    $$('.cur', svg).forEach(p => {
      const id = p.dataset.flow, v = signed(id, mw), out = EL[id]?.ch && a.intrOf(d, EL[id].ch);
      p.style.display = Math.abs(v) < 0.5 || out ? 'none' : '';
      p.classList.toggle('rev', v < 0);
      p.style.strokeWidth = (2 + 4 * Math.min(1, Math.abs(v) / max)).toFixed(1);
      p.style.animationDuration = (Math.max(1.2, 6 - 4.5 * Math.min(1, Math.abs(v) / max))).toFixed(2) + 's';
    });
    $$('.mw', svg).forEach(m => {
      const id = m.dataset.mw, e = EL[id]; let t;
      if (e.kind === 'ict') t = e.hv && e.lv ? `${(mw[e.hv + 'E'] - (mw[e.hv + 'I'] || 0) || 0).toFixed(0)} MW · ${(x?.ictPct?.[e.ict - 1] ?? 0).toFixed(0)} %` : '';
      else if (e.kind === 'bc' || e.kind === 'tbc') { const v = Math.max(mw[e.ch + 'I'] || 0, mw[e.ch + 'E'] || 0); t = v > 0.5 ? `${v.toFixed(0)} MW` : 'idle'; }
      else { const v = net(mw, e.ch); t = `${Math.abs(v).toFixed(0)} MW ${v >= 0 ? 'in' : 'out'}`; }
      const out = e.ch && a.intrOf(d, e.ch) || (e.kind === 'ict' && e.hv && a.intrOf(d, e.hv));
      if (out) t = out.type.replace(/ \(.*\)/, '');
      const tx = $('text', m), r = $('rect', m), wd = 18 + t.length * 8.2;
      tx.textContent = t; m.style.display = t ? '' : 'none'; m.classList.toggle('out', !!out);
      const left = m.dataset.a === 'end' ? -wd : 0; r.setAttribute('x', left); r.setAttribute('width', wd); tx.setAttribute('x', left + 9);
    });
    $$('.el', svg).forEach(g2 => { const e = EL[g2.dataset.id]; g2.classList.toggle('off', !!(e?.ch && a.intrOf(d, e.ch))); });
    panel(S.sldSel);
  };
  const step = k => { const i = a.dates.indexOf(d) + k; if (a.dates[i]) { d = a.dates[i]; live(); } };
  $('#dp').onclick = () => step(-1); $('#dn').onclick = () => step(1);
  $('#dd').onchange = e => { if (a.has(e.target.value)) { d = e.target.value; live(); } else e.target.value = d; };

  // side panel
  function panel(id) {
    const x = a.day(d), mw = x ? x.mw : {};
    const gl = $('#glance');
    { const inSvc = ['404', '407', '410', '413', '205', '206', '209', '210', '211', '212'].filter(b => !a.intrOf(d, b)).length; $('#gd').textContent = fmtDate(d);
      gl.innerHTML = `<div class="stat3" style="margin:0 0 16px"><div><b>${inSvc}/10</b><span>lines in service</span></div><div><b>${x ? x.loadMW.toFixed(0) : '–'}</b><span>MW average</span></div><div><b>${x?.bal.SS.loss == null ? '–' : x.bal.SS.loss.toFixed(2)}</b><span>substation loss %</span></div></div>`; }
    sp.classList.toggle('open', !!(id && EL[id]));
    if (!id || !EL[id]) {
      const inSvc = ['404', '407', '410', '413', '205', '206', '209', '210', '211', '212'].filter(b => !a.intrOf(d, b)).length;
      sp.innerHTML = `<div class="eyebrow"><span class="orb" aria-hidden="true"></span>${fmtDate(d)}</div><h2 class="ph">Substation at a glance</h2>
        <div class="stat3" style="margin:12px 0 16px"><div><b>${inSvc}/10</b><span>lines in service</span></div><div><b>${x ? x.loadMW.toFixed(0) : '–'}</b><span>MW average</span></div><div><b>${x?.bal.SS.loss == null ? '–' : x.bal.SS.loss.toFixed(2)}</b><span>loss %</span></div></div>
        <dl class="kv"><dt>400 kV bus loss</dt><dd class="num">${x?.bal.B4.loss == null ? '–' : x.bal.B4.loss.toFixed(2) + ' %'}</dd><dt>220 kV bus loss</dt><dd class="num">${x?.bal.B2.loss == null ? '–' : x.bal.B2.loss.toFixed(2) + ' %'}</dd>
        <dt>ICT-1 / ICT-2 loading</dt><dd class="num">${x ? x.ictPct.map(p => p.toFixed(0) + ' %').join(' / ') : '–'}</dd></dl>
        <p class="muted small" style="margin-top:14px">Click any bay, bus or transformer on the diagram to see its equipment, today's flow and its last 30 days.</p>`;
      return;
    }
    const e = EL[id], out = e.ch && a.intrOf(d, e.ch), ch = e.kind === 'ict' ? e.hv : e.ch;
    const l7 = a.loading7(d).mw;
    const val = (m, c) => c ? (e.kind === 'ict' || e.kind === 'icthv' ? (m[c + 'E'] || 0) - (m[c + 'I'] || 0) : e.kind === 'line' || e.kind === 'ictlv' ? (m[c + 'I'] || 0) - (m[c + 'E'] || 0) : e.kind === 'bc' || e.kind === 'tbc' ? Math.max(m[c + 'I'] || 0, m[c + 'E'] || 0) : (m[c + 'E'] || 0) - (m[c + 'I'] || 0)) : null;
    const today = val(mw, ch), avg = val(l7, ch);
    const dirWord = e.kind === 'line' ? 'import (into the substation) is positive' : e.kind === 'feeder' ? 'export (out of the substation) is positive' : e.kind === 'icthv' || e.kind === 'ict' ? '400 kV to 220 kV is positive' : e.kind === 'ictlv' ? 'into the 220 kV bus is positive' : '';
    const bal = e.bal && x ? x.bal[e.bal] : null;
    sp.innerHTML = `<div class="eyebrow">${e.volt ? e.volt + ' kV · ' : ''}${esc({ line: 'line bay', feeder: 'line bay', tie: 'tie bay', reactor: 'reactor bay', icthv: 'ICT bay', ictlv: 'ICT bay', ict: 'transformer', bus: 'bus', bc: 'coupler', tbc: 'coupler', aux: 'aux bay', future: 'future bay' }[e.kind] || '')}${/^\d+$/.test(id) ? ' ' + id : ''}</div>
      <h2 class="ph">${esc(e.name)}</h2><p class="muted" style="margin:2px 0 12px">${esc(e.sub)}</p>
      ${out ? `<div class="banner" style="margin-bottom:12px">${icon('alert')}<span><b>${esc(out.type)}</b> recorded on ${fmtDate(d)}${out.hours ? ` · ${esc(out.hours)} h` : ''}.</span></div>` : e.future ? `<span class="status info">Future · not in service</span>` : ch ? `<span class="status good">In service on ${fmtDate(d)}</span>` : ''}
      ${ch && !e.future ? `<div class="stat3" style="margin:14px 0 4px"><div><b>${today == null ? '–' : today.toFixed(0)}</b><span>MW ${fmtDate(d).slice(0, 6)}</span></div><div><b>${avg == null ? '–' : avg.toFixed(0)}</b><span>MW 7-day</span></div><div><b>${today != null && avg ? ((today - avg) / Math.abs(avg) * 100).toFixed(0) + ' %' : '–'}</b><span>change</span></div></div>
        <div class="small muted">${dirWord ? 'Sign: ' + dirWord + '.' : ''}</div><div id="spc" style="margin-top:8px"></div>` : ''}
      ${bal ? `<dl class="kv" style="margin-top:12px"><dt>Bus loss</dt><dd class="num">${bal.loss == null ? '–' : bal.loss.toFixed(2) + ' %'}</dd><dt>In / out</dt><dd class="num">${bal.I.toFixed(3)} / ${bal.E.toFixed(3)} MU</dd></dl>` : ''}
      ${e.doc ? `<dl class="kv" style="margin-top:12px"><dt>Commissioned</dt><dd>${esc(e.doc)}</dd></dl>` : ''}
      ${e.codes && e.kind !== 'ict' ? `<h3 style="margin:16px 0 8px">${icon('cog')} Equipment</h3><div class="chips eq">${e.codes.map(c => `<span class="chip">${esc(c)}</span>`).join('')}</div>` : ''}
      ${e.kind === 'ict' ? `<div class="chips" style="margin-top:14px">${e.codes.filter(c => EL[c]).map(c => `<button class="chip" data-go="${c}">${esc(EL[c].name)} · ${c}</button>`).join('')}</div>` : ''}
      <div class="row" style="margin-top:16px;gap:8px;flex-wrap:wrap">${ch && !e.future ? `<a class="btn sm pri" href="#/entry/${d}">${icon('edit')} Readings ${fmtDate(d).slice(0, 6)}</a><a class="btn sm" href="#/interruptions">${icon('flash')} Interruptions</a>` : ''}<button class="btn sm ghost" id="clr">${icon('x')} Close</button></div>`;
    $('#clr', sp).onclick = () => select(null);
    $$('[data-go]', sp).forEach(b => b.onclick = () => select(b.dataset.go, true));
    const c = $('#spc', sp);
    if (c) { const ds = a.dates.filter(z => z <= d).slice(-30); areaChart(c, { values: ds.map(z => { const y = a.day(z); return y ? val(y.mw, ch) : null; }), labels: ds.map(z => fmtDate(z).replace(/-\d{4}$/, '')), h: 170, unit: ' MW', fmt: v => v.toFixed(0), color: e.volt === 220 || e.kind === 'ictlv' ? 'var(--a3)' : 'var(--a4)' }); }
  }

  toggles(); live();
  if (arg && EL[arg]) select(arg, true); else if (S.sldSel) select(S.sldSel);
}
