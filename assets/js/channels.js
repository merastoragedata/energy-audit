// Bay master: one entry per pair of form columns (D..AY). idx = position after column C.
// Shared by every module (energy audit, interruptions, outage planning).
export const BAYS = [
  { bay: '404', name: '400 kV Girawali–Karjat Ckt-1', volt: 400, kind: 'line', twin: '407' },
  { bay: '407', name: '400 kV Girawali–Karjat Ckt-2', volt: 400, kind: 'line', twin: '404' },
  { bay: '410', name: '400 kV Lonikand–Karjat Ckt-1', volt: 400, kind: 'line', twin: '413' },
  { bay: '413', name: '400 kV Lonikand–Karjat Ckt-2', volt: 400, kind: 'line', twin: '410' },
  { bay: '412', name: 'Spare bay 412', volt: 400, kind: 'spare' },
  { bay: '415', name: 'Spare bay 415', volt: 400, kind: 'spare' },
  { bay: 'H1', name: '501 MVA ICT-1 HV (bay 403)', volt: 400, kind: 'ictHV', twin: 'H2', ict: 1 },
  { bay: 'H2', name: '501 MVA ICT-2 HV (bay 406)', volt: 400, kind: 'ictHV', twin: 'H1', ict: 2 },
  { bay: 'H3', name: 'ICT-3 HV (future)', volt: 400, kind: 'spare' },
  { bay: 'HS', name: 'Spare ICT 167 MVA HV', volt: 400, kind: 'spare' },
  { bay: '201', name: 'Spare bay 201', volt: 220, kind: 'spare' },
  { bay: '202', name: 'Spare bay 202', volt: 220, kind: 'spare' },
  { bay: 'L1', name: '501 MVA ICT-1 LV (bay 204)', volt: 220, kind: 'ictLV', twin: 'L2', ict: 1 },
  { bay: 'L2', name: '501 MVA ICT-2 LV (bay 203)', volt: 220, kind: 'ictLV', twin: 'L1', ict: 2 },
  { bay: '205', name: '220 kV Karjat–Ahilyanagar', volt: 220, kind: 'feeder' },
  { bay: '206', name: '220 kV Karjat–Bhose (Belwandi)', volt: 220, kind: 'feeder' },
  { bay: 'BC', name: '220 kV Bus coupler (bay 207)', volt: 220, kind: 'coupler' },
  { bay: 'TBC', name: '220 kV Transfer bus coupler (bay 208)', volt: 220, kind: 'coupler' },
  { bay: '209', name: '220 kV Karjat–Shirsuphal', volt: 220, kind: 'feeder' },
  { bay: '210', name: '220 kV Karjat–Bhigwan', volt: 220, kind: 'feeder' },
  { bay: '211', name: '220 kV Karjat–Jeur Ckt-1', volt: 220, kind: 'feeder', twin: '212' },
  { bay: '212', name: '220 kV Karjat–Jeur Ckt-2', volt: 220, kind: 'feeder', twin: '211' },
  { bay: '213', name: 'Spare bay 213', volt: 220, kind: 'spare' },
  { bay: '214', name: 'Spare bay 214', volt: 220, kind: 'spare' },
];

// channel key = bay + I/E ; idx = 0..47 (form column D + idx)
export const CHANNELS = [];
BAYS.forEach((b, i) => {
  ['I', 'E'].forEach((d, j) => CHANNELS.push({
    key: b.bay + d, bay: b.bay, dir: d, idx: i * 2 + j, name: `${b.name} ${d === 'I' ? 'import' : 'export'}`,
    bayName: b.name, volt: b.volt, kind: b.kind, twin: b.twin ? b.twin + d : null,
  }));
});
export const CH = Object.fromEntries(CHANNELS.map(c => [c.key, c]));
// Column AZ of the form: MSEDCL station-supply meter, cumulative kWh. Not part of any balance.
export const AUX = { key: 'AUX', idx: CHANNELS.length, name: 'MSEDCL station supply', bayName: 'MSEDCL station supply', unit: 'kWh', kind: 'aux' };
CH.AUX = AUX;
export const N_VALS = AUX.idx + 1;   // readings per form row (D..AZ)
export const colLetter = idx => { let c = 4 + idx, s = ''; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = (c - m - 1) / 26; } return s; };

// same-ICT pairs: HV export ~ LV import (power flows 400 -> 220)
export const SAME_ICT = { L1I: 'H1E', H1E: 'L1I', L2I: 'H2E', H2E: 'L2I' };

const L400 = ['404', '407', '410', '413'], F220 = ['205', '206', '209', '210', '211', '212'];
export const BALANCES = {
  SS: { label: 'Substation', imp: [...L400, ...F220].map(b => b + 'I'), exp: [...L400, ...F220].map(b => b + 'E') },
  B4: { label: '400 kV bus', imp: [...L400.map(b => b + 'I'), 'H1I', 'H2I'], exp: [...L400.map(b => b + 'E'), 'H1E', 'H2E'] },
  B2: { label: '220 kV bus', imp: [...F220.map(b => b + 'I'), 'L1I', 'L2I'], exp: [...F220.map(b => b + 'E'), 'L1E', 'L2E'] },
};
export const ICT = { label: 'ICT', exp: ['H1E', 'H2E', 'L1E', 'L2E'], imp: ['H1I', 'H2I', 'L1I', 'L2I'] };
export const AUDIT_BAYS = BAYS.filter(b => b.kind !== 'spare');
export const INTERRUPTION_TYPES = [
  'No interruption', 'Planned shutdown', 'Tripping (relay operated)', 'Emergency shutdown',
  'Hand tripped', 'Bay on TBC', 'Bus split', 'Meter / CT / PT problem',
];

// elements in the maximum-loading register, in the order of the MSETCL format.
// avg: the registers whose energy gives the average load (both directions: a line can reverse)
export const MAXEL = [
  { id: 'ict1', name: '501 MVA 400/220 kV ICT-1', short: 'ICT-1', grp: 'ICTs (400/220 kV transformers)', kind: 'ict', kv: 400, avg: ['H1E', 'H1I'], twin: 'ict2', sheet: /^ICT\s*-?1$/i },
  { id: 'ict2', name: '501 MVA 400/220 kV ICT-2', short: 'ICT-2', grp: 'ICTs (400/220 kV transformers)', kind: 'ict', kv: 400, avg: ['H2E', 'H2I'], twin: 'ict1', sheet: /^ICT\s*-?2$/i },
  { id: '404', name: '400 kV Girawali–Karjat Ckt-1', short: 'Girawali 1', grp: '400 kV lines', kind: 'l400', kv: 400, avg: ['404I', '404E'], twin: '407', sheet: /^Gir.*1$/i },
  { id: '407', name: '400 kV Girawali–Karjat Ckt-2', short: 'Girawali 2', grp: '400 kV lines', kind: 'l400', kv: 400, avg: ['407I', '407E'], twin: '404', sheet: /^Gir.*2$/i },
  { id: '410', name: '400 kV Lonikand–Karjat Ckt-1', short: 'Lonikand 1', grp: '400 kV lines', kind: 'l400', kv: 400, avg: ['410I', '410E'], twin: '413', sheet: /^Lonik.*1$/i },
  { id: '413', name: '400 kV Lonikand–Karjat Ckt-2', short: 'Lonikand 2', grp: '400 kV lines', kind: 'l400', kv: 400, avg: ['413I', '413E'], twin: '410', sheet: /^Lonik.*2$/i },
  { id: '205', name: '220 kV Karjat–Ahilyanagar', short: 'Ahilyanagar', grp: '220 kV lines', kind: 'l220', kv: 220, avg: ['205I', '205E'], sheet: /nagar/i },
  { id: '206', name: '220 kV Karjat–Bhose (Belwandi)', short: 'Bhose', grp: '220 kV lines', kind: 'l220', kv: 220, avg: ['206I', '206E'], sheet: /bhose|belwandi/i },
  { id: '209', name: '220 kV Karjat–Shirsuphal', short: 'Shirsuphal', grp: '220 kV lines', kind: 'l220', kv: 220, avg: ['209I', '209E'], sheet: /shirsu/i },
  { id: '210', name: '220 kV Karjat–Bhigwan', short: 'Bhigwan', grp: '220 kV lines', kind: 'l220', kv: 220, avg: ['210I', '210E'], sheet: /bhigwan/i },
  { id: '211', name: '220 kV Karjat–Jeur Ckt-1', short: 'Jeur 1', grp: '220 kV lines', kind: 'l220', kv: 220, avg: ['211I', '211E'], twin: '212', sheet: /^Jeur.*1$/i },
  { id: '212', name: '220 kV Karjat–Jeur Ckt-2', short: 'Jeur 2', grp: '220 kV lines', kind: 'l220', kv: 220, avg: ['212I', '212E'], twin: '211', sheet: /^Jeur.*2$/i },
];

// the full name of a bay, and the same split over two lines where a diagram has no room for one
export const bayFull = b => BAYS.find(x => x.bay === b)?.name || b;
export function split2(s, max = 16) {
  s = String(s); if (s.length <= max) return [s];
  let best = null;
  for (let i = 1; i < s.length; i++) {
    let a, b;
    if (s[i] === ' ') { a = s.slice(0, i); b = s.slice(i + 1); }
    else if (s[i - 1] === '–') { a = s.slice(0, i); b = s.slice(i); }
    else continue;
    const k = Math.max(a.length, b.length);
    if (!best || k < best.k) best = { k, a, b };
  }
  return best ? [best.a, best.b] : [s];
}

// a short name for narrow screens, where a table scrolls sideways: Girawali 1, ICT1 HV, Jeur 2, Bhose
export function shortOf(s) {
  s = String(s).trim(); let m, suf = '';
  if ((m = s.match(/^(.*) (import|export)$/))) { s = m[1]; suf = m[2] === 'import' ? ' imp' : ' exp'; }
  let r = null;
  if (/^Spare ICT/.test(s)) r = 'Spare ICT';
  else if ((m = s.match(/ICT-(\d)(?:.*?\b(HV|LV)\b)?/))) r = `ICT${m[1]}${m[2] ? ' ' + m[2] : ''}`;
  else if ((m = s.match(/(\w+)[–-]Karjat Ckt-(\d)/))) r = `${m[1]} ${m[2]}`;
  else if ((m = s.match(/Karjat[–-](\w+)(?:.*Ckt-(\d))?/))) r = m[1] + (m[2] ? ' ' + m[2] : '');
  else if (/transfer bus coupler/i.test(s)) r = 'TBC';
  else if (/bus coupler/i.test(s)) r = 'Bus coupler';
  else if ((m = s.match(/^Spare bay (\d+)/))) r = 'Spare ' + m[1];
  return r ? r + suf : null;
}
export const SHORT = new Map();
for (const n of [...BAYS.map(b => b.name), ...CHANNELS.map(c => c.name), ...MAXEL.map(e => e.name)]) { const v = shortOf(n); if (v) SHORT.set(n, v); }
