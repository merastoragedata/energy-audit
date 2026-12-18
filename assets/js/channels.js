// Bay master: one entry per pair of form columns (D..AY). idx = position after column C.
// Shared by every module (energy audit, interruptions, outage planning).
export const BAYS = [
  { bay: '404', name: 'Girawali 1', volt: 400, kind: 'line', twin: '407' },
  { bay: '407', name: 'Girawali 2', volt: 400, kind: 'line', twin: '404' },
  { bay: '410', name: 'Lonikand 1', volt: 400, kind: 'line', twin: '413' },
  { bay: '413', name: 'Lonikand 2', volt: 400, kind: 'line', twin: '410' },
  { bay: '412', name: 'Spare bay 412', volt: 400, kind: 'spare' },
  { bay: '415', name: 'Spare bay 415', volt: 400, kind: 'spare' },
  { bay: 'H1', name: 'ICT-1 HV (403)', volt: 400, kind: 'ictHV', twin: 'H2', ict: 1 },
  { bay: 'H2', name: 'ICT-2 HV (406)', volt: 400, kind: 'ictHV', twin: 'H1', ict: 2 },
  { bay: 'H3', name: 'ICT-3 HV (future)', volt: 400, kind: 'spare' },
  { bay: 'HS', name: 'Spare ICT 167 MVA HV', volt: 400, kind: 'spare' },
  { bay: '201', name: 'Spare bay 201', volt: 220, kind: 'spare' },
  { bay: '202', name: 'Spare bay 202', volt: 220, kind: 'spare' },
  { bay: 'L1', name: 'ICT-1 LV (204)', volt: 220, kind: 'ictLV', twin: 'L2', ict: 1 },
  { bay: 'L2', name: 'ICT-2 LV (203)', volt: 220, kind: 'ictLV', twin: 'L1', ict: 2 },
  { bay: '205', name: 'Ahilyanagar', volt: 220, kind: 'feeder' },
  { bay: '206', name: 'Bhose (Belwandi)', volt: 220, kind: 'feeder' },
  { bay: 'BC', name: 'Bus coupler (207)', volt: 220, kind: 'coupler' },
  { bay: 'TBC', name: 'TBC (208)', volt: 220, kind: 'coupler' },
  { bay: '209', name: 'Shirsuphal', volt: 220, kind: 'feeder' },
  { bay: '210', name: 'Bhigwan', volt: 220, kind: 'feeder' },
  { bay: '211', name: 'Jeur 1', volt: 220, kind: 'feeder', twin: '212' },
  { bay: '212', name: 'Jeur 2', volt: 220, kind: 'feeder', twin: '211' },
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
