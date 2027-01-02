/**
 * 400 kV R.S. Karjat – Energy Audit Portal: data service.
 * Bound to the "Online MWh Data" spreadsheet. Deploy as a Web App
 * (Execute as: Me, Who has access: Anyone). The front end on GitHub Pages
 * talks only to this service. No sheet ID, PIN or meter data lives in the repo.
 *
 * Script properties (Project Settings > Script properties):
 *   ADMIN_NAME   name of the first admin, e.g. "Admin"
 *   ADMIN_PIN    first admin PIN (used only while Portal_Users is empty)
 *   TOKEN_SECRET any long random text (signs session tokens)
 *   SHEET_ID     the sheet's ID, needed when this script is not opened from the sheet
 *
 * Sign-in: EPM users (Supabase project msetcl-prod, table epm.users) sign in with their
 * EPM user ID and password, checked by the Supabase function kea_epm_login. EPM roles map
 * to admin -> Admin, user -> Operator, viewer -> Viewer (view only). A Portal_Users row with
 * the same name overrides that role. The admin name/PIN and Portal_Users PINs still work.
 *   TARGET_SHEET optional: tab name to write to (default "Form Responses 2").
 *                Set it to a copy of the tab for the trial period.
 *   ORIGINAL_SHEET optional: the untouched copy of the tab kept before any correction
 *                (default: the first tab whose name starts "FR2 backup"). When the portal
 *                asks for the original data, every row that copy holds is read from it,
 *                and rows added since come from the live tab. Nothing is written to it.
 */
var SERVICE_VERSION = '2027-01-02b';   // the portal warns when the deployed service is older than this
var FORM_TAB = 'Form Responses 2';
var FIRST_COL = 4;          // column D = first reading
var N_READ = 49;            // D..AZ (48 bay registers + MSEDCL kWh)
var TOKEN_HOURS = 12;
var REMEMBER_DAYS = 30;     // "Remember me on this device"
var SUPA_URL = 'https://vjakvbaxkspozyplpnan.supabase.co';            // public project URL
var SUPA_KEY = 'sb_publishable_qVSvP7DYEKpgP_YcfKvszQ_42Q_r5jE';       // publishable key (public by design)
var EPM_ROLE = { admin: 'Admin', user: 'Operator', viewer: 'Viewer' };
var READ_ACTIONS = { data: 1, stamp: 1, log: 1, maxfile: 1, syncNow: 1, maxGrid: 1, sheetGrid: 1 };
var TABS = {
  users: ['Portal_Users', ['Name', 'Role', 'Salt', 'PinHash', 'Active', 'Created', 'FailCount', 'LockedUntil']],
  log: ['Portal_Log', ['Time', 'User', 'Action', 'Date', 'Cell', 'Old value', 'New value', 'Reason']],
  flags: ['Portal_Flags', ['Time', 'User', 'Date', 'Channel', 'Value', 'Check', 'Reason', 'Status', 'Reviewed by', 'Reviewed at']],
  intr: ['Portal_Interruptions', ['Id', 'Date', 'Bay', 'Type', 'From', 'To', 'Hours out', 'Relay / reason', 'PTW / permit', 'Remarks', 'User', 'Saved at', 'Planned id']],
  settings: ['Portal_Settings', ['Key', 'Value', 'Note']],
  plan: ['Portal_OutagePlan', ['Id', 'Bay', 'From', 'To', 'Purpose', 'Agency', 'Status', 'Requested by', 'Approved by', 'Remarks']],
  maxload: ['Portal_MaxLoading', ['Element', 'Month', 'Amp', 'MW', 'Date', 'Time', 'MVAr', 'kV', 'Avg MW (sheet)', 'User', 'Saved at']],
  maxmin: ['Portal_MaxMin', ['Element', 'Month', 'Min MW', 'Min Amp', 'MVAr at min', 'kV at min', 'Min date', 'Min time', 'Highest MVAr', 'MVAr date', 'CT ratio', 'User', 'Saved at']],
  assess: ['Portal_Assessment', ['Id', 'From', 'To', 'Register', 'MWh', 'Reason', 'User', 'Saved at']]
};

/** Run this once from the editor (select testSheet, press Run): it authorises access and shows which sheet is used. */
function testSheet() {
  var s = ss_(), name = prop_('TARGET_SHEET') || FORM_TAB;
  Logger.log('Spreadsheet: ' + s.getName() + (prop_('SHEET_ID') ? ' (from SHEET_ID)' : ' (the sheet this script is bound to)'));
  Logger.log('Tabs: ' + s.getSheets().map(function (x) { return x.getName(); }).join(', '));
  Logger.log(s.getSheetByName(name) ? 'OK: readings tab "' + name + '" found.' : 'PROBLEM: readings tab "' + name + '" is NOT in this spreadsheet. Fix SHEET_ID / TARGET_SHEET.');
  CacheService.getScriptCache().remove('syncOk');
  Logger.log('Master database (Supabase): ' + (syncKeyOk_() ? 'connected (triggers: ' + ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }).join(', ') + ')' : 'NOT connected. ' + NOT_LINKED + ' Until then the portal reads and writes the sheet directly, and the timed triggers do nothing.'));
  if (prop_('MAX_FILE_ID')) { var mb = maxBook_(); var mr = maxReadAll_();
    Logger.log('Max loading workbook: ' + mb.f.getName() + (mb.ss ? ' (Google Sheet: read and written)' : ' (.xlsx: read only; Admin → Make it a Google Sheet to write to it)') + ' · ' + mr.rows.length + ' monthly rows in ' + mr.els.length + ' tabs'); }
  else Logger.log('Max loading workbook: MAX_FILE_ID not set');
  Logger.log('Portal_Users: ' + (s.getSheetByName(TABS.users[0]) ? 'present' : 'not created yet (made at the first sign-in)'));
}

function doGet() {
  return json_({ ok: true, service: 'karjat-energy-audit', version: SERVICE_VERSION, time: new Date().toISOString() });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var req = JSON.parse(e.postData.contents || '{}');
    var a = req.action;
    if (a === 'login') {
      var L = login_(req.name, req.pin, req.remember === true);
      if (L.ok && req.withData) { try { L.data = data_(L.user, req.original); } catch (x) { } }   // saves a second round trip
      return json_(L);
    }
    var user = verify_(req.token) || (req.sess ? sessUser_(req.sess) : null);
    if (!user) return json_({ ok: false, error: 'Session expired. Please sign in again.', auth: true });
    if (user.role === 'Viewer' && !READ_ACTIONS[a] && !(a === 'users' && req.op === 'list'))
      return json_({ ok: false, error: 'View-only user: changes are not allowed.' });
    switch (a) {
      case 'data': return json_(data_(user, req.original));
      case 'stamp': return json_(stamp_());
      case 'save':
        lock.waitLock(20000);
        return json_(save_(user, req));
      case 'saveInterruptions':
        lock.waitLock(20000);
        return json_(saveInterruptions_(user, req.date, req.items || []));
      case 'resolveFlag':
        lock.waitLock(20000);
        return json_(resolveFlag_(user, req.row, req.status));
      case 'resolveFlags':
        lock.waitLock(20000);
        return json_(resolveFlags_(user, req.rows || [], req.status));
      case 'users': return json_(users_(user, req));
      case 'log': return json_(readTab_('log', 500));
      case 'tab':
        if (user.role === 'Viewer') return json_({ ok: false, error: 'Viewers cannot open this.' });
        return json_(tabShow_(user, req));
      case 'saveSettings':
        if (user.role !== 'Admin') return json_({ ok: false, error: 'Admin only' });
        return json_(saveSettings_(user, req.settings || {}));
      case 'savePlan':
        lock.waitLock(20000);
        return json_(savePlan_(user, req.item));
      case 'maxfile': return json_(maxFile_(req.since));
      case 'maxGrid': return json_(maxGrid_(req.tab, req.since));
      case 'maxCell':
        lock.waitLock(20000);
        return json_(maxCell_(user, req));
      case 'sheetGrid': return json_(mwhGrid_(req.tab, req.since));
      case 'sheetCell':
        lock.waitLock(20000);
        return json_(mwhCell_(user, req));
      case 'syncSetup':
        if (user.role !== 'Admin' || !req.sess) return json_({ ok: false, error: 'Sign in with an EPM admin account to connect the backup.' });
        lock.waitLock(30000);
        return json_(syncSetup_(req.sess));
      case 'maxConvert':
        if (user.role !== 'Admin') return json_({ ok: false, error: 'Only the admin can do this.' });
        lock.waitLock(30000);
        return json_(maxConvert_());
      case 'syncNow':
        if (!lock.tryLock(25000)) return json_({ ok: true, busy: true });
        var so = syncOut_(); if (so.ok) xSync_(false); return json_(so);
      case 'saveMaxLoad':
        lock.waitLock(30000);
        return json_(saveMaxLoad_(user, req.items || [], !!req.replace));
      default: return json_({ ok: false, error: 'Unknown action' });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

/* A light fingerprint of the readings and the portal tabs: the portal asks for it every minute and
   loads the data again only when it changes (a new form entry, a corrected cell, a flag, an outage). */
function stamp_() {
  var sh = target_(), last = sh.getLastRow(), n = Math.min(80, Math.max(0, last - 1)), parts = [last];
  if (n) parts.push(JSON.stringify(sh.getRange(last - n + 1, 1, n, FIRST_COL - 1 + N_READ).getValues()));
  ['flags', 'intr', 'plan', 'settings', 'maxload'].forEach(function (k) {
    var t = peek_(k); if (!t) { parts.push(k + ':0'); return; }
    var lr = t.getLastRow(); parts.push(k + ':' + lr + ':' + (lr > 1 ? JSON.stringify(t.getRange(lr, 1, 1, t.getLastColumn()).getValues()) : ''));
  });
  return { ok: true, stamp: hash_(parts.join('|')).slice(0, 24) };
}

/* ---------- helpers ---------- */
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
var SS_;
function ss_() {
  if (SS_) return SS_;
  var id = prop_('SHEET_ID');
  SS_ = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!SS_) throw new Error('Spreadsheet not found. Set the Script Property SHEET_ID to the ID of the energy audit sheet (Project Settings → Script Properties), or open this script from the sheet via Extensions → Apps Script.');
  return SS_;
}
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function tab_(key) {
  var def = TABS[key], sh = ss_().getSheetByName(def[0]);
  if (!sh) { sh = ss_().insertSheet(def[0]); sh.appendRow(def[1]); sh.setFrozenRows(1); if (key !== 'maxmin' && key !== 'assess') sh.hideSheet(); }
  return sh;
}
// reads never create a tab: a missing tab reads as empty, so opening the portal writes nothing to the sheet
function peek_(key) { return ss_().getSheetByName(TABS[key][0]); }
/** A row added by the portal looks like the row above it: same number formats, fonts, colours, borders. Only formatting is copied. */
function keepRowFormat_(sh, row) {
  if (row <= 2) return;
  try { var w = sh.getLastColumn(); sh.getRange(row - 1, 1, 1, w).copyTo(sh.getRange(row, 1, 1, w), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false); }
  catch (err) { console.warn('row format: ' + err); }
}
function target_() {
  var name = prop_('TARGET_SHEET') || FORM_TAB, sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('The tab "' + name + '" is not in the spreadsheet "' + ss_().getName() + '" (tabs: ' +
    ss_().getSheets().map(function (x) { return x.getName(); }).join(', ') + '). Check the Script properties SHEET_ID' +
    (prop_('TARGET_SHEET') ? ' and TARGET_SHEET' : '') + ' (Project Settings → Script properties), then run testSheet.');
  return sh;
}
function hash_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function sign_(payload) {
  var sig = Utilities.computeHmacSha256Signature(payload, prop_('TOKEN_SECRET') || 'change-me');
  return Utilities.base64EncodeWebSafe(sig);
}
function token_(u, remember) {
  var p = Utilities.base64EncodeWebSafe(JSON.stringify({ n: u.name, r: u.role, s: u.sess || '', o: u.over || '', x: Date.now() + (remember ? REMEMBER_DAYS * 24 : TOKEN_HOURS) * 3600e3 }));
  return p + '.' + sign_(p);
}
function verify_(t) {
  if (!t || t.indexOf('.') < 0) return null;
  var parts = t.split('.');
  if (sign_(parts[0]) !== parts[1]) return null;
  var o = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString());
  if (o.x < Date.now()) return null;
  if (o.s) {                // EPM account: follow removals, rejections, password and role changes made in either portal
    var c = CacheService.getScriptCache(), key = 'ks' + o.s.slice(0, 48), v = c.get(key);
    if (!v) {
      var r = rpc_('kea_session_check', { p_session: o.s });
      if (r.down) return { name: o.n, role: o.r };      // Supabase unreachable: keep working on the signed token
      v = JSON.stringify(r); c.put(key, v, 120);
    }
    var live = JSON.parse(v);
    if (!live.ok) return null;
    return { name: live.name || o.n, role: o.o || EPM_ROLE[String(live.role).toLowerCase()] || 'Viewer' };
  }
  return { name: o.n, role: o.r };
}
function iso_(d) { return Utilities.formatDate(d, ss_().getSpreadsheetTimeZone(), 'yyyy-MM-dd'); }
function parseIso_(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function log_(user, action, date, cell, oldv, newv, reason) {
  tab_('log').appendRow([new Date(), user.name, action, date || '', cell || '', oldv === undefined ? '' : oldv, newv === undefined ? '' : newv, reason || '']);
}
function colLetter_(c) { var s = ''; while (c > 0) { var m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = (c - m - 1) / 26; } return s; }

/* ---------- users and login ---------- */
/* EPM password fingerprint: the same function the EPM portal uses. */
function epmHash_(p) {
  var h = 0;
  for (var i = 0; i < p.length; i++) { h = ((h << 5) - h) + p.charCodeAt(i); h |= 0; }
  return 'h' + Math.abs(h).toString(36);
}
function rpc_(fn, args) {
  try {
    var r = UrlFetchApp.fetch(SUPA_URL + '/rest/v1/rpc/' + fn, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { apikey: SUPA_KEY }, payload: JSON.stringify(args)
    });
    if (r.getResponseCode() !== 200) return { ok: false, error: 'EPM sign-in service unavailable (' + r.getResponseCode() + ').', down: true };
    return JSON.parse(r.getContentText());
  } catch (e) { return { ok: false, error: 'EPM sign-in service unavailable.', down: true }; }
}
function epmLogin_(id, pass, remember) {
  return rpc_('kea_epm_login', { p_id: String(id), p_hash: epmHash_(String(pass)), p_days: remember ? REMEMBER_DAYS : 1 });
}

function login_(name, pin, remember) {
  if (!name || !pin) return { ok: false, error: 'Enter user ID and password.' };
  name = String(name).trim();   // phones often add a space after the user ID
  var sh = tab_('users'), v = sh.getDataRange().getValues(), epmTried = false, epmDown = false;
  if (!(v.length === 1 && name === prop_('ADMIN_NAME'))) {
    var e = epmLogin_(name, pin, remember); epmTried = true; epmDown = !!e.down;
    if (e.ok) {
      var u0 = { name: e.name, role: EPM_ROLE[String(e.role).toLowerCase()] || 'Viewer', id: e.id, epmRole: e.role, sess: e.session };
      for (var j = 1; j < v.length; j++) {
        if (String(v[j][0]).toLowerCase() !== String(e.name).toLowerCase() && String(v[j][0]).toLowerCase() !== String(e.id).toLowerCase()) continue;
        if (v[j][4] !== true) return { ok: false, error: 'This user is disabled in the portal.' };
        if (v[j][1]) { u0.role = v[j][1]; u0.over = v[j][1]; }
      }
      log_(u0, 'sign-in', '', 'EPM', '', u0.role, '');
      return { ok: true, token: token_(u0, remember), user: { name: u0.name, role: u0.role, id: u0.id, epmRole: u0.epmRole, sess: u0.sess } };
    }
    var local = false;
    for (var k = 1; k < v.length; k++) if (String(v[k][0]).toLowerCase() === String(name).toLowerCase()) local = true;
    if (!local) return { ok: false, error: e.error || 'Wrong user ID or password.' };
  }
  if (v.length === 1) {       // bootstrap the first admin from script properties
    if (name === prop_('ADMIN_NAME') && String(pin) === prop_('ADMIN_PIN')) {
      var salt = Utilities.getUuid();
      sh.appendRow([name, 'Admin', salt, hash_(salt + pin), true, new Date(), 0, '']);
      return { ok: true, token: token_({ name: name, role: 'Admin' }, remember), user: { name: name, role: 'Admin' } };
    }
    return { ok: false, error: 'No users yet. Sign in with the admin name and PIN set in Script properties.' };
  }
  for (var i = 1; i < v.length; i++) {
    if (String(v[i][0]).toLowerCase() !== String(name).toLowerCase()) continue;
    if (v[i][4] !== true) return { ok: false, error: 'This user is disabled.' };
    if (v[i][7] && new Date(v[i][7]) > new Date()) return { ok: false, error: 'Too many wrong PINs. Try again after ' + Utilities.formatDate(new Date(v[i][7]), ss_().getSpreadsheetTimeZone(), 'HH:mm') + '.' };
    if (hash_(v[i][2] + pin) !== v[i][3]) {
      var f = (+v[i][6] || 0) + 1;
      sh.getRange(i + 1, 7, 1, 2).setValues([[f, f >= 5 ? new Date(Date.now() + 15 * 60e3) : '']]);
      // the same name is both an EPM account and a portal user: the password matched neither
      return { ok: false, error: (epmTried ? (epmDown ? 'EPM sign-in is unreachable just now, and this is not the portal PIN for ' + v[i][0] + '.' : 'Wrong user ID or password (it matches neither the EPM password nor the portal PIN).') : 'Wrong PIN.') + (f >= 5 ? ' Locked for 15 minutes.' : '') };
    }
    sh.getRange(i + 1, 7, 1, 2).setValues([[0, '']]);
    var u = { name: v[i][0], role: v[i][1] };
    return { ok: true, token: token_(u, remember), user: u };
  }
  return { ok: false, error: 'Unknown user.' };
}

function users_(user, req) {
  var r = usersEdit_(user, req);
  if (r.ok && req.op !== 'list' && syncKeyOk_()) sbIn_('role_over', roleRows_(), true);   // roles set here count at once with the master database
  return r;
}
function roleRows_() {
  var u = peek_('users'); return u ? u.getDataRange().getValues().slice(1).filter(function (x) { return x[0] && x[1]; }).map(function (x) { return { name: String(x[0]), role: String(x[1]), active: x[4] === true }; }) : [];
}
function usersEdit_(user, req) {
  var sh = tab_('users'), v = sh.getDataRange().getValues();
  if (req.op === 'list') return { ok: true, users: v.slice(1).map(function (r) { return { name: r[0], role: r[1], active: r[4] === true }; }) };
  if (user.role !== 'Admin') return { ok: false, error: 'Admin only' };
  var u = req.user || {};
  for (var i = 1; i < v.length; i++) {
    if (String(v[i][0]).toLowerCase() === String(u.name).toLowerCase()) {
      if (u.role) sh.getRange(i + 1, 2).setValue(u.role);
      if (u.active !== undefined) sh.getRange(i + 1, 5).setValue(!!u.active);
      if (u.pin) { var s = Utilities.getUuid(); sh.getRange(i + 1, 3, 1, 2).setValues([[s, hash_(s + u.pin)]]); sh.getRange(i + 1, 7, 1, 2).setValues([[0, '']]); }
      log_(user, 'user-update', '', u.name, '', u.role || '', u.pin ? 'PIN reset' : '');
      return { ok: true };
    }
  }
  if (!u.pin) return { ok: false, error: 'New user needs a PIN.' };
  var salt = Utilities.getUuid();
  sh.appendRow([u.name, u.role || 'Operator', salt, hash_(salt + u.pin), true, new Date(), 0, '']);
  log_(user, 'user-add', '', u.name, '', u.role || 'Operator', '');
  return { ok: true };
}

/* ---------- read ---------- */
function original_() {
  var name = prop_('ORIGINAL_SHEET');
  if (name) return ss_().getSheetByName(name);
  var all = ss_().getSheets();
  for (var i = 0; i < all.length; i++) if (/^FR2 backup/i.test(all[i].getName())) return all[i];
  return null;
}
function data_(user, original) {
  var sh = target_(), last = sh.getLastRow();
  var v = sh.getRange(1, 1, last, FIRST_COL - 1 + N_READ).getValues();
  var org = original ? original_() : null, orgName = '';
  if (org) {   // the original copy: same rows in the same places; newer rows stay from the live tab
    var ov = org.getRange(1, 1, Math.min(org.getLastRow(), last), FIRST_COL - 1 + N_READ).getValues();
    // a row of the copy is used only when it holds the same date as the live row in that place;
    // blank or stray rows at the end of the copy (e.g. a lone "-") never hide newer live rows
    for (var k = 1; k < ov.length; k++) {
      var a = ov[k][2], b = v[k][2];
      if (a instanceof Date && b instanceof Date && iso_(a) === iso_(b)) v[k] = ov[k];
    }
    orgName = org.getName();
  }
  var rows = [];
  for (var i = 1; i < v.length; i++) {
    var d = v[i][2];
    if (!(d instanceof Date)) continue;
    rows.push({ row: i + 1, ts: v[i][0] instanceof Date ? v[i][0].toISOString() : '', by: v[i][1], date: iso_(d),
      vals: v[i].slice(FIRST_COL - 1).map(function (x) { return (x === '' || x === null || isNaN(+x)) ? null : +x; }) });
  }
  // the older register in "MWh Data" (history imported from the earlier register, and readings typed there before the
  // form began): every date the form does not have is added, read only. From the form's start that tab only mirrors the form.
  var seen = {}; rows.forEach(function (r) { seen[r.date] = 1; });
  var hist = histRows_(seen); rows = hist.concat(rows);
  return { ok: true, version: SERVICE_VERSION, user: user, rows: rows, header: v[0].slice(FIRST_COL - 1).map(String), history: hist.length ? HIST_TAB : '',
    settings: readTab_('settings').rows, interruptions: readTab_('intr').rows, flags: readTab_('flags').rows, plan: readTab_('plan').rows, maxload: readMaxLoad_(),
    target: sh.getName(), original: orgName, form: formInfo_(sh) };
}
var HIST_TAB = 'MWh Data', HIST_ROW = 5;   // dates in column A, readings in B.. in the form's column order (48 registers + MSEDCL)
// The older register changes rarely: its dates and values are kept in the script cache for 30 minutes,
// in pieces under the 100 KB limit, so a sign-in does not read about 1,300 rows each time.
function histCache_(sh, last) {
  var c = CacheService.getScriptCache(), k = 'hist.' + sh.getSheetId() + '.' + last, n = c.get(k + '.n');
  if (n) { var parts = c.getAll(Array.apply(null, Array(+n)).map(function (_, i) { return k + '.' + i; })), s = '';
    for (var i = 0; i < +n; i++) { if (parts[k + '.' + i] == null) { s = null; break; } s += parts[k + '.' + i]; }
    if (s) return JSON.parse(s); }
  var v = sh.getRange(HIST_ROW, 1, last - HIST_ROW + 1, 1 + N_READ).getValues().map(function (r) {
    return [r[0] instanceof Date ? iso_(r[0]) : '', r.slice(1).map(function (x) { return (x === '' || x === null || isNaN(+x)) ? null : +x; })]; });
  try { var s2 = JSON.stringify(v), put = {}, m = 0; for (var p = 0; p < s2.length; p += 90000) put[k + '.' + (m++)] = s2.slice(p, p + 90000);
    put[k + '.n'] = String(m); c.putAll(put, 1800); } catch (x) { }
  return v;
}
function histRows_(seen) {
  var sh = ss_().getSheetByName(prop_('HISTORY_SHEET') || HIST_TAB), out = []; if (!sh) return out;
  var last = sh.getLastRow(); if (last < HIST_ROW) return out;
  var v = histCache_(sh, last);
  for (var i = 0; i < v.length; i++) {
    var key = v[i][0]; if (!key || seen[key]) continue;
    var vals = v[i][1];
    if (!vals.some(function (x) { return x !== null; })) continue;
    seen[key] = 1;
    out.push({ row: null, hist: HIST_ROW + i, ts: '', by: '', date: key, vals: vals });
  }
  return out;
}

// Title, description and each question's help text from the Google Form linked to this sheet,
// so the portal shows users the same guidance the form shows. Cached for six hours.
function formInfo_(sh) {
  var cache = CacheService.getScriptCache(), hit = cache.get('formInfo');
  if (hit) return JSON.parse(hit);
  try {
    var url = sh.getFormUrl() || ss_().getFormUrl(); if (!url) return null;
    var f = FormApp.openByUrl(url), items = [];
    f.getItems().forEach(function (it) {
      items.push({ title: it.getTitle(), help: it.getHelpText(), type: String(it.getType()),
        required: it.getType() == FormApp.ItemType.TEXT ? it.asTextItem().isRequired() : null });
    });
    var out = { title: f.getTitle(), description: f.getDescription(), confirmation: f.getConfirmationMessage(), items: items };
    cache.put('formInfo', JSON.stringify(out), 21600);
    return out;
  } catch (err) { return { error: String(err && err.message || err) }; }
}
function readTab_(key, limit) {
  var sh = peek_(key); if (!sh) return { ok: true, rows: [] };
  var v = sh.getDataRange().getValues(), h = v[0], out = [];
  var start = limit ? Math.max(1, v.length - limit) : 1;
  for (var i = start; i < v.length; i++) {
    var o = { _row: i + 1 };
    h.forEach(function (k, j) { var x = v[i][j]; o[k] = x instanceof Date ? x.getFullYear() < 1901 ? Utilities.formatDate(x, ss_().getSpreadsheetTimeZone(), 'HH:mm') : ((k === 'Date' || k === 'From' || k === 'To') && key !== 'log' ? Utilities.formatDate(x, ss_().getSpreadsheetTimeZone(), k === 'Date' ? 'yyyy-MM-dd' : "yyyy-MM-dd'T'HH:mm") : x.toISOString()) : x; });
    out.push(o);
  }
  return { ok: true, rows: out };
}

/* ---------- write readings ---------- */
function canEdit_(user, dateIso) {
  if (user.role === 'Admin' || user.role === 'Engineer') return true;   // an Operator: this month and last month
  var d = parseIso_(dateIso), now = new Date();
  var startPrev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return d >= startPrev && d <= now;
}
/**
 * req: { date, values: {colIndex0: number|null}, reasons: {colIndex0: text}, flags:[{ch,value,check,reason}], expectRow }
 * Updates the FIRST row for that date; appends a row only if the date has none.
 */
function save_(user, req) {
  if (!req.date || !/^\d{4}-\d{2}-\d{2}$/.test(req.date)) return { ok: false, error: 'Bad date' };
  if (parseIso_(req.date) > new Date()) return { ok: false, error: 'Date is in the future.' };
  if (!canEdit_(user, req.date)) return { ok: false, error: 'Only an Engineer or Admin can change dates before last month.' };
  var sh = target_(), last = sh.getLastRow();
  var dates = sh.getRange(2, 3, last - 1, 1).getValues(), row = 0;
  for (var i = 0; i < dates.length; i++) if (dates[i][0] instanceof Date && iso_(dates[i][0]) === req.date) { row = i + 2; break; }
  var changes = 0;
  if (!row) {
    var line = [new Date(), '', parseIso_(req.date)];   // column B left empty, as the form leaves it; the log keeps who
    for (var c = 0; c < N_READ; c++) { var x = req.values[c]; line.push(x === null || x === undefined ? '' : x); }
    sh.appendRow(line);
    row = sh.getLastRow(); keepRowFormat_(sh, row);
    log_(user, 'new-entry', req.date, 'row ' + row, '', '', req.note || '');
    changes = N_READ;
  } else {
    var cur = sh.getRange(row, FIRST_COL, 1, N_READ).getValues()[0];
    Object.keys(req.values).forEach(function (k) {
      var c = +k, nv = req.values[k], ov = cur[c];
      var same = (nv === null || nv === '') ? (ov === '' || ov === null) : (+ov === +nv);
      if (same) return;
      sh.getRange(row, FIRST_COL + c).setValue(nv === null ? '' : nv);
      log_(user, 'edit', req.date, colLetter_(FIRST_COL + c) + row, ov, nv, (req.reasons || {})[k] || req.note || '');
      changes++;
    });
  }
  (req.flags || []).forEach(function (f) {
    tab_('flags').appendRow([new Date(), user.name, req.date, f.ch, f.value, f.check, f.reason || '', 'Open', '', '']);
  });
  return { ok: true, row: row, changes: changes };
}

function saveInterruptions_(user, date, items) {
  var sh = tab_('intr'), v = sh.getDataRange().getValues();
  for (var i = v.length - 1; i >= 1; i--) if (String(v[i][1]).slice(0, 10) === date || (v[i][1] instanceof Date && iso_(v[i][1]) === date)) sh.deleteRow(i + 1);
  items.forEach(function (it) {
    sh.appendRow([Utilities.getUuid().slice(0, 8), date, it.bay, it.type, it.from || '', it.to || '', it.hours || '', it.relay || '', it.ptw || '', it.remarks || '', user.name, new Date(), it.planId || '']);
  });
  log_(user, 'interruptions', date, '', '', items.length + ' item(s)', '');
  return { ok: true };
}

function resolveFlag_(user, row, status) {
  if (user.role === 'Operator') return { ok: false, error: 'Engineer or Admin only' };
  tab_('flags').getRange(row, 8, 1, 3).setValues([[status, user.name, new Date()]]);
  log_(user, 'flag-' + status, '', 'flag row ' + row, '', '', '');
  return { ok: true };
}

function resolveFlags_(user, rows, status) {
  if (user.role === 'Operator') return { ok: false, error: 'Engineer or Admin only' };
  if (['Accepted', 'Rejected'].indexOf(status) < 0) return { ok: false, error: 'Unknown status' };
  var sh = tab_('flags'), now = new Date();
  rows.forEach(function (r) { r = +r; if (r >= 2) sh.getRange(r, 8, 1, 3).setValues([[status, user.name, now]]); });
  log_(user, 'flag-' + status, '', rows.length + ' flag rows', '', '', '');
  return { ok: true, n: rows.length };
}

function saveSettings_(user, s) {
  var sh = tab_('settings'), v = sh.getDataRange().getValues();
  Object.keys(s).forEach(function (k) {
    var found = false;
    for (var i = 1; i < v.length; i++) if (v[i][0] === k) { sh.getRange(i + 1, 2).setValue(s[k]); found = true; }
    if (!found) sh.appendRow([k, s[k], '']);
  });
  log_(user, 'settings', '', '', '', JSON.stringify(s), '');
  return { ok: true };
}

/* ---------- Supabase master database; this spreadsheet is its backup ----------
 * The portal reads and writes Supabase. This script:
 *  - copies form submissions and hand edits (Form Responses 2, interruptions, flags, outage plan, settings) to Supabase at once (installable triggers);
 *  - offers a change made in the maximum-loading workbook to the admin, who accepts, corrects or refuses it on the portal;
 *  - copies every portal change from Supabase to the sheet (each minute, and at once when the portal asks);
 *  - once an hour compares Form Responses 2 and MWh Data with Supabase as a safety net.
 * Script property SYNC_KEY is made by syncSetup_; Supabase keeps only its SHA-256. */
function sessUser_(sess) {
  var c = CacheService.getScriptCache(), key = 'ss' + String(sess).slice(0, 48), v = c.get(key);
  if (!v) { var r = rpc_('kea_session_check', { p_session: sess }); if (r.down) return null; v = JSON.stringify(r); c.put(key, v, 120); }
  var o = JSON.parse(v); if (!o.ok) return null;
  return { name: o.name, role: ['Admin', 'Engineer', 'Operator', 'Viewer'].indexOf(o.portal) >= 0 ? o.portal : EPM_ROLE[String(o.role).toLowerCase()] || 'Viewer', sess: sess };
}
function sha256_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
var NOT_LINKED = 'The Google Sheet is not connected to the master database yet (or its key was reset). Open the portal as the EPM admin: Admin → Connect the master database.';
function sbIn_(kind, rows, replace) {
  var r = rpc_('kea_sync_in', { p_key: prop_('SYNC_KEY'), p_kind: kind, p_rows: rows, p_replace: !!replace });
  if (!r.ok) throw new Error('Supabase (' + kind + '): ' + (/key not accepted/i.test(r.error || '') ? NOT_LINKED : (r.error || 'failed')));
  return r.n;
}
/** True when Supabase accepts this script's sync key (an empty, harmless call). Cached for 10 minutes. */
function syncKeyOk_() {
  if (!prop_('SYNC_KEY')) return false;
  var c = CacheService.getScriptCache(), v = c.get('syncOk'); if (v) return v === '1';
  var r = rpc_('kea_sync_in', { p_key: prop_('SYNC_KEY'), p_kind: 'kv', p_rows: [], p_replace: false }), ok = !!r.ok;
  if (!r.down) c.put('syncOk', ok ? '1' : '0', 600); return ok;
}
/** The timed and sheet triggers do nothing until the backup is connected: no failure e-mails every hour. */
function linked_(who) { if (syncKeyOk_()) return true; console.warn(who + ': ' + NOT_LINKED); return false; }
function formRows_() {
  var sh = target_(), last = sh.getLastRow(), out = []; if (last < 2) return out;
  var v = sh.getRange(2, 1, last - 1, FIRST_COL - 1 + N_READ).getValues();
  for (var i = 0; i < v.length; i++) out.push(formRow_(v[i], i + 2)) ;
  return out.filter(function (r) { return r; });
}
function formRow_(r, row) {
  if (!(r[2] instanceof Date)) return null;
  return { sheet_row: row, date: iso_(r[2]), ts: r[0] instanceof Date ? r[0].toISOString() : '', by: String(r[1] || ''),
    vals: r.slice(FIRST_COL - 1, FIRST_COL - 1 + N_READ).map(function (x) { return (x === '' || x === null || isNaN(+x)) ? null : +x; }) };
}
function histAll_(formDates) {
  var sh = ss_().getSheetByName(prop_('HISTORY_SHEET') || HIST_TAB), out = []; if (!sh) return out;
  var last = sh.getLastRow(); if (last < HIST_ROW) return out;
  var v = sh.getRange(HIST_ROW, 1, last - HIST_ROW + 1, 1 + N_READ).getValues();
  for (var i = 0; i < v.length; i++) {
    if (!(v[i][0] instanceof Date)) continue; var d = iso_(v[i][0]); if (formDates[d]) continue;
    var vals = v[i].slice(1).map(function (x) { return (x === '' || x === null || isNaN(+x)) ? null : +x; });
    if (vals.some(function (x) { return x !== null; })) out.push({ hist_row: HIST_ROW + i, date: d, vals: vals });
  }
  return out;
}
function tabObjs_(key) { return readTab_(key).rows.map(function (o) { delete o._row; return o; }); }
/** First import: everything in the sheet goes to Supabase; then the triggers are made. */
function syncSetup_(sess) {
  var key = prop_('SYNC_KEY');
  if (!key) { key = Utilities.getUuid() + Utilities.getUuid(); PropertiesService.getScriptProperties().setProperty('SYNC_KEY', key); }
  var r = rpc_('kea_sync_setkey', { p_session: sess, p_hash: sha256_(key) }); CacheService.getScriptCache().remove('syncOk');
  if (!r.ok) return { ok: false, error: r.error || 'Supabase refused the key.' };
  var o = syncOut_(); if (!o.ok) return { ok: false, error: o.error };   // portal changes still waiting go to the sheet first, so the import cannot undo them
  var form = formRows_(), seen = {}; form.forEach(function (x) { seen[x.date] = 1; });
  var n = { form: sbIn_('form', form, true), hist: sbIn_('hist', histAll_(seen), true) };
  n.role_over = sbIn_('role_over', roleRows_(), true);
  SYNC_TABS.forEach(function (k) { var rows = tabRows_(k); n[k] = sbIn_(k, rows, true); tabMark_(k, rows); });
  n.maxload = sbIn_('maxload', readMaxLoad_(), true);
  n.maxmin = mmSync_(); n.assess = asSync_(); xSync_(true);
  if (prop_('MAX_FILE_ID')) n.maxsheet = maxIn_(true, null, true);
  sbIn_('kv', [{ key: 'formInfo', value: formInfo_(target_()) }, { key: 'version', value: SERVICE_VERSION }, { key: 'imported', value: new Date().toISOString() }]);
  installTriggers_();
  return { ok: true, counts: n };
}
function installTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (['syncTick', 'onFormIn', 'onSheetEdit', 'syncHourly', 'onMaxEdit'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t); });
  var s = ss_();
  ScriptApp.newTrigger('onFormIn').forSpreadsheet(s).onFormSubmit().create();
  ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(s).onEdit().create();
  ScriptApp.newTrigger('syncTick').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('syncHourly').timeBased().everyHours(1).create();
  var mb = prop_('MAX_FILE_ID') ? maxBook_() : null;
  if (mb && mb.ss) ScriptApp.newTrigger('onMaxEdit').forSpreadsheet(mb.ss).onEdit().create();
}
/** The whole readings tab goes to the master: rows are recognised by their time stamp, so a changed, moved or removed row is noticed. */
function locked_(who, fn) {
  if (!linked_(who)) return;
  var l = LockService.getScriptLock(); if (!l.tryLock(25000)) return;   // the hourly pass picks it up
  try { fn(); } catch (err) { console.error(who + ': ' + err); } finally { l.releaseLock(); }
}
/** A form submission: its row goes to Supabase at once. */
function onFormIn(e) { locked_('onFormIn', function () { sbIn_('form', formRows_(), true); }); }
/** A hand edit in Form Responses 2 or in the portal's own tabs goes to Supabase at once. Edits made by this script do not fire it. */
function onSheetEdit(e) {
  var rg = e && e.range; if (!rg || rg.getLastRow() < 2) return;
  var name = rg.getSheet().getName(), key = SYNC_TABS.filter(function (k) { return TABS[k][0] === name; })[0];
  if (key) locked_('onSheetEdit', function () { tabIn_(key); });
  else if (name === TABS.maxmin[0]) locked_('onSheetEdit', mmSync_);
  else if (name === TABS.assess[0]) locked_('onSheetEdit', asSync_);
  else if (xMarks_()[name]) locked_('onSheetEdit', function () { xSync_(true); });
  else if (name === target_().getName()) locked_('onSheetEdit', function () { sbIn_('form', formRows_(), true); });
}
/* Interruptions, flags, outage plan and settings: both ways. A tab goes to Supabase only when its content is not what was last written or read. */
var SYNC_TABS = ['flags', 'intr', 'settings', 'plan'], TAB_NEED = { flags: ['Date', 'Channel'], intr: ['Date', 'Bay', 'Type'], settings: ['Key'], plan: ['Bay', 'From'] };
function tabRows_(key) { return tabObjs_(key).filter(function (o) { return Object.keys(o).some(function (k) { return o[k] !== '' && o[k] !== null; }); }); }
function tabMark_(key, rows) { PropertiesService.getScriptProperties().setProperty('TAB_' + key, hash_(JSON.stringify(rows || tabRows_(key))).slice(0, 24)); }
function tabIn_(key) {
  if (!peek_(key)) return;
  var rows = tabRows_(key); if (prop_('TAB_' + key) === hash_(JSON.stringify(rows)).slice(0, 24)) return;
  if (rows.some(function (o) { return TAB_NEED[key].some(function (k) { return o[k] === '' || o[k] === null || o[k] === undefined; }); })) return;   // a row still being typed
  var r = rpc_('kea_sync_in', { p_key: prop_('SYNC_KEY'), p_kind: key, p_rows: rows, p_replace: true });
  if (!r.ok) throw new Error('Supabase (' + key + '): ' + (r.error || 'failed'));
  if (!r.busy && !r.restored) tabMark_(key, rows);
}
/* The monthly Max-Min, both ways. The database decides: a changed cell goes in, a portal change or a missing row is written here. */
var MM_KEYS = ['mnMW', 'mnA', 'mnMVAr', 'mnKV', 'mnDate', 'mnTime', 'hiMVAr', 'hiDate', 'ct'];
function mmRows_() {
  var sh = peek_('maxmin'), out = []; if (!sh) return out;
  var v = sh.getDataRange().getValues(), tz = ss_().getSpreadsheetTimeZone(), as = { ym: 'yyyy-MM', mnDate: 'yyyy-MM-dd', mnTime: 'HH:mm', hiDate: 'yyyy-MM-dd', ct: 'yyyy/M' };   // the sheet may turn 2000/1 into a date
  for (var i = 1; i < v.length; i++) {
    if (!v[i][0]) continue; var o = { el: String(v[i][0]).trim() };
    ['ym'].concat(MM_KEYS).forEach(function (k, j) { var x = v[i][j + 1]; o[k] = x instanceof Date ? Utilities.formatDate(x, tz, as[k] || 'yyyy-MM-dd') : x === null || x === undefined ? '' : x; });
    out.push(o);
  }
  return out;
}
function mmSync_() {
  try {
    for (var t = 0; t < 2; t++) {   // the second time only tells the database what the sheet now holds
      var r = rpc_('kea_sync_mm', { p_key: prop_('SYNC_KEY'), p_rows: mmRows_() });
      if (!r.ok) throw new Error(r.error || 'not accepted'); if (!r.write) break;
      writeTab_('maxmin', r.rows.map(function (x) { return [x.el, x.ym].concat(MM_KEYS.map(function (k) { return x[k]; }), [x.by, x.at ? new Date(x.at) : '']); }));
      SpreadsheetApp.flush();
    }
    return true;
  } catch (err) { console.error('max-min: ' + err); return false; }   // the hourly pass tries again
}
/* The assessment values (MWh), both ways, as the Max-Min. A row typed without an Id is a new entry; remove an entry in the portal. */
function asRows_() {
  var sh = peek_('assess'), out = []; if (!sh) return out;
  var v = sh.getDataRange().getValues(), tz = ss_().getSpreadsheetTimeZone(), day = function (x) { return x instanceof Date ? Utilities.formatDate(x, tz, 'yyyy-MM-dd') : String(x === null || x === undefined ? '' : x); };
  for (var i = 1; i < v.length; i++) if (v[i].slice(0, 6).join('') !== '') out.push({ id: String(v[i][0]), from: day(v[i][1]), to: day(v[i][2]), k: String(v[i][3]), mwh: v[i][4], reason: String(v[i][5] === undefined || v[i][5] === null ? '' : v[i][5]) });
  return out;
}
function asSync_() {
  try {
    for (var t = 0; t < 2; t++) {
      var r = rpc_('kea_sync_as', { p_key: prop_('SYNC_KEY'), p_rows: asRows_() });
      if (!r.ok) throw new Error(r.error || 'not accepted'); if (!r.write) break;
      writeTab_('assess', r.rows.map(function (x) { return [x.id, x.from, x.to, x.k, x.mwh, x.reason, x.by, x.at ? new Date(x.at) : '']; }));
      SpreadsheetApp.flush();
    }
    return true;
  } catch (err) { console.error('assessment: ' + err); return false; }
}
/* Tabs that the database describes (kea.xtab): later features get their tab here without a new deployment of this script.
   Only tabs named Portal_… that this script does not know by itself are written, so no answer can touch the readings or the tabs above. */
var X_NAME = /^Portal_[A-Za-z0-9_]{2,40}$/;
function xOwn_(name) { return X_NAME.test(name) && !Object.keys(TABS).some(function (k) { return TABS[k][0].toLowerCase() === name.toLowerCase(); }); }
function xMarks_() { try { return JSON.parse(prop_('X_TABS')) || {}; } catch (x) { return {}; } }
function xRows_(sh) { var v = sh.getDataRange().getDisplayValues().slice(1); return v.filter(function (r) { return r.join('') !== ''; }); }
function xHash_(rows) { return hash_(JSON.stringify(rows)).slice(0, 16); }
/** look: also read the tabs, to find what was changed by hand. */
function xSync_(look) {
  try {
    var M = xMarks_(), have = {}, back = {};
    Object.keys(M).forEach(function (n) {
      var sh = ss_().getSheetByName(n); if (!sh) return;   // a deleted tab is made again
      have[n] = M[n].m; if (!look) return;
      var rows = xRows_(sh); if (xHash_(rows) !== M[n].h) { back[n] = rows; delete have[n]; }
    });
    var r = rpc_('kea_sync_tabs', { p_key: prop_('SYNC_KEY'), p_have: have, p_in: back });
    if (!r.ok) return false;
    (r.tabs || []).forEach(function (t) {
      if (!xOwn_(t.name)) return;
      var sh = ss_().getSheetByName(t.name), w = t.head.length, rows = t.rows || [];
      if (!sh) { sh = ss_().insertSheet(t.name); sh.setFrozenRows(1); }
      if (sh.getLastRow() > 0) sh.getRange(1, 1, sh.getLastRow(), Math.max(w, sh.getLastColumn())).clearContent();
      sh.getRange(1, 1, 1, w).setValues([t.head]);
      if (rows.length) {
        for (var c = 0; c < w; c++) if (rows.some(function (x) { return typeof x[c] === 'string'; })) sh.getRange(2, c + 1, rows.length, 1).setNumberFormat('@');   // text stays as typed
        sh.getRange(2, 1, rows.length, w).setValues(rows.map(function (x) { var o = []; for (var c = 0; c < w; c++) o.push(x[c] === null || x[c] === undefined ? '' : x[c]); return o; }));
      }
      SpreadsheetApp.flush(); M[t.name] = { m: t.mark, h: xHash_(xRows_(sh)) };
    });
    PropertiesService.getScriptProperties().setProperty('X_TABS', JSON.stringify(M));
    return true;
  } catch (err) { console.error('tabs: ' + err); return false; }   // the next pass tries again
}
/** Any tab of this spreadsheet for a later page of the portal, as it is shown. The list of users is never given. */
function tabShow_(user, req) {
  var n = String(req.tab || ''), sh = n && n !== TABS.users[0] && n !== TABS.log[0] ? ss_().getSheetByName(n) : null;
  if (!sh) return { ok: false, error: 'No such tab.' };
  var v = sh.getDataRange().getDisplayValues(), most = 2000;
  return { ok: true, tab: n, head: v[0] || [], rows: v.slice(1).slice(-most), more: v.length - 1 > most };
}
function syncTick() { if (!linked_('syncTick')) return; var l = LockService.getScriptLock(); if (!l.tryLock(5000)) return; try { syncOut_(); xSync_(false); } finally { l.releaseLock(); } }
function syncHourly() {
  if (!linked_('syncHourly')) return;
  var l = LockService.getScriptLock(); if (!l.tryLock(20000)) return;
  try { syncOut_(); SYNC_TABS.forEach(function (k) { try { tabIn_(k); } catch (err) { console.error(err); } }); mmSync_(); asSync_(); xSync_(true); var form = formRows_(), seen = {}; form.forEach(function (x) { seen[x.date] = 1; }); sbIn_('form', form, true); sbIn_('hist', histAll_(seen), true);
    sbIn_('kv', [{ key: 'formInfo', value: formInfo_(target_()) }, { key: 'version', value: SERVICE_VERSION }]);
    if (prop_('MAX_FILE_ID')) try { maxIn_(false); } catch (err) { console.error(err); } } finally { l.releaseLock(); }
}
var TEXT_COLS = { flags: [3, 4], intr: [1, 2, 3, 5, 6, 13], settings: [1, 2], plan: [1, 2, 3, 4], maxmin: [1, 2, 7, 8, 10, 11], assess: [1, 2, 3, 4, 6] };
function writeTab_(key, rows) {
  var sh = tab_(key), w = TABS[key][1].length, last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, Math.max(w, sh.getLastColumn())).clearContent();
  // ids, dates, times and settings are kept as text, so the sheet does not turn them into other values
  if (rows.length) (TEXT_COLS[key] || []).forEach(function (c) { sh.getRange(2, c, rows.length, 1).setNumberFormat('@'); });
  if (rows.length) sh.getRange(2, 1, rows.length, w).setValues(rows.map(function (r) { var x = r.slice(0, w); while (x.length < w) x.push(''); return x.map(function (c) { return c === null || c === undefined ? '' : c; }); }));
  if (SYNC_TABS.indexOf(key) >= 0) { SpreadsheetApp.flush(); tabMark_(key); }
}
/** Finds a reading's row in the sheet as it is now: by its time stamp, else by its known place if the date there is right.
 *  A row number alone is not trusted, because rows move when others are deleted or sorted. */
function rowFinder_(sh) {
  var last = sh.getLastRow(), v = last > 1 ? sh.getRange(2, 1, last - 1, 3).getValues() : [];
  var ms = v.map(function (x) { return x[0] instanceof Date ? x[0].getTime() : null; }), day = v.map(function (x) { return x[2] instanceof Date ? iso_(x[2]) : ''; });
  return function (r) {
    var t = r.ts ? new Date(r.ts).getTime() : null, i = r.sheet_row ? r.sheet_row - 2 : -1;
    var near = function (k) { return t !== null && ms[k] !== null && ms[k] !== undefined && Math.abs(ms[k] - t) < 1000; };
    if (near(i)) return i + 2;
    for (var k = 0; k < ms.length; k++) if (near(k)) return k + 2;
    return i >= 0 && i < v.length && day[i] === r.date && (t === null || ms[i] === null) ? i + 2 : 0;
  };
}
/** Portal changes from Supabase to the sheet. Readings go to their row in Form Responses 2 (a new date is appended). */
function syncOut_() {
  if (!prop_('SYNC_KEY')) return { ok: false, error: 'The backup is not connected yet.' };
  var j = rpc_('kea_sync_out', { p_key: prop_('SYNC_KEY') });
  if (!j.ok) return { ok: false, error: j.error || 'Supabase unavailable' };
  if (j.upto === null || j.upto === undefined) return { ok: true, sent: 0 };
  var sh = target_(), done = [];
  var find = (j.readings || []).length ? rowFinder_(sh) : null;
  (j.readings || []).forEach(function (r) {
    var vals = r.vals.map(function (x) { return x === null ? '' : x; }), row = find(r);
    if (row) {
      sh.getRange(row, FIRST_COL, 1, N_READ).setValues([vals]);
      var dc = sh.getRange(row, 3), dv = dc.getValue(); if (!(dv instanceof Date) || iso_(dv) !== r.date) dc.setValue(parseIso_(r.date));
    } else { sh.appendRow([r.ts ? new Date(r.ts) : new Date(), '', parseIso_(r.date)].concat(vals)); row = sh.getLastRow(); keepRowFormat_(sh, row); }
    if (row !== r.sheet_row) done.push({ id: r.id, sheet_row: row });
  });
  var kinds = j.kinds || [];
  if (kinds.indexOf('flags') >= 0) writeTab_('flags', j.flags.map(function (x) { return [x[0] ? new Date(x[0]) : '', x[1], x[2], x[3], x[4], x[5], x[6], x[7], x[8], x[9] ? new Date(x[9]) : '']; }));
  if (kinds.indexOf('intr') >= 0) writeTab_('intr', j.intr.map(function (x) { x[11] = x[11] ? new Date(x[11]) : ''; return x; }));
  if (kinds.indexOf('settings') >= 0) writeTab_('settings', j.settings);
  if (kinds.indexOf('plan') >= 0) writeTab_('plan', j.plan);
  if (kinds.indexOf('maxload') >= 0) { var ml = tab_('maxload'); writeTab_('maxload', j.maxload.map(function (x) { x[10] = x[10] ? new Date(x[10]) : ''; return x; }));
    if (j.maxload.length) ml.getRange(2, 1, j.maxload.length, 2).setNumberFormat('@'); }
  if (kinds.indexOf('maxmin') >= 0) mmSync_();
  if (kinds.indexOf('assess') >= 0) asSync_();
  if (j.log && j.log.length) { var lg = tab_('log'); lg.getRange(lg.getLastRow() + 1, 1, j.log.length, 8).setValues(j.log.map(function (x) { x[0] = x[0] ? new Date(x[0]) : ''; return x.map(function (c) { return c === null ? '' : c; }); })); }
  var mels = [];
  if (j.maxcells && j.maxcells.length && prop_('MAX_FILE_ID')) try { mels = maxWrite_(j.maxcells); } catch (err) { console.error('max workbook: ' + err); }
  SpreadsheetApp.flush();
  var d = rpc_('kea_sync_done', { p_key: prop_('SYNC_KEY'), p_upto: j.upto, p_rows: done, p_log_to: j.logTo });
  if (mels.length) try { maxIn_(true, mels); } catch (err) { console.error(err); }   // the workbook as it now stands goes back to Supabase
  return { ok: !!d.ok, sent: (j.readings || []).length, kinds: kinds, workbook: mels.length };
}

/* ---------- maximum loading: one row per element and month ---------- */
// Month, Date and Time are kept as text (yyyy-MM, yyyy-MM-dd, HH:mm) so the sheet never turns them into other dates.
function readMaxLoad_() {
  var sh = peek_('maxload'), out = []; if (!sh) return out;
  var v = sh.getDataRange().getValues();
  for (var i = 1; i < v.length; i++) {
    if (!v[i][0]) continue;
    var tz = ss_().getSpreadsheetTimeZone(), t = function (x, f) { return x instanceof Date ? Utilities.formatDate(x, tz, f) : String(x); };
    out.push({ el: String(v[i][0]), ym: t(v[i][1], 'yyyy-MM'), A: v[i][2], MW: v[i][3], date: t(v[i][4], 'yyyy-MM-dd'), time: t(v[i][5], 'HH:mm'), MVAr: v[i][6], kV: v[i][7], avg: v[i][8], by: v[i][9] });
  }
  return out;
}
// The maximum-loading workbook ("Max Loading Info of ICTs and Lines") stays where it is and is only read.
// Script property MAX_FILE_ID = its Drive file ID (an .xlsx or a Google Sheet). The browser reads the file's tabs.
function maxFile_(since) {
  var id = prop_('MAX_FILE_ID'); if (!id) return { ok: true, none: true };
  var f = DriveApp.getFileById(id), mod = f.getLastUpdated().toISOString();
  if (since && since === mod) return { ok: true, same: true, modified: mod, name: f.getName(), live: f.getMimeType() === 'application/vnd.google-apps.spreadsheet' };
  var XL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', blob;
  if (f.getMimeType() === 'application/vnd.google-apps.spreadsheet')
    blob = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + id + '/export?mimeType=' + encodeURIComponent(XL), { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } }).getBlob();
  else blob = f.getBlob();
  return { ok: true, modified: mod, name: f.getName(), live: f.getMimeType() === 'application/vnd.google-apps.spreadsheet', b64: Utilities.base64Encode(blob.getBytes()) };
}
function saveMaxLoad_(user, items, replace) {
  if (replace && user.role !== 'Admin') return { ok: false, error: 'Only the admin can import the whole register.' };
  if (!replace && user.role === 'Operator') return { ok: false, error: 'Engineer or Admin enters the maximum loading.' };
  var sh = tab_('maxload'), v = sh.getDataRange().getValues(), now = new Date(), idx = {};
  var FMT = ['@', '@', '0', '0.0', '@', '@', '0.00', '0', '0.0', '@', 'dd-mm-yyyy hh:mm'];
  if (replace && v.length > 1) { sh.getRange(2, 1, v.length - 1, v[0].length).clearContent(); v = [v[0]]; }
  for (var i = 1; i < v.length; i++) idx[v[i][0] + '|' + (v[i][1] instanceof Date ? Utilities.formatDate(v[i][1], ss_().getSpreadsheetTimeZone(), 'yyyy-MM') : String(v[i][1]))] = i + 1;
  var add = [];
  items.forEach(function (it) {
    var row = [it.el, it.ym, num_(it.A), num_(it.MW), it.date || '', it.time || '', num_(it.MVAr), num_(it.kV), num_(it.avg), user.name, now];
    var at = idx[it.el + '|' + it.ym];
    if (at) { sh.getRange(at, 1, 1, row.length).setNumberFormats([FMT]).setValues([row]); }
    else add.push(row);
  });
  if (add.length) {
    var r0 = sh.getLastRow() + 1;
    sh.getRange(r0, 1, add.length, 11).setNumberFormats(add.map(function () { return FMT; })).setValues(add);
  }
  log_(user, replace ? 'maxload-import' : 'maxload', '', '', '', items.length + ' row(s)', '');
  var wb = 0; if (!replace && !syncKeyOk_() && prop_('MAX_FILE_ID')) try { wb = maxWrite_(items).length; } catch (err) { console.error('max workbook: ' + err); }
  return { ok: true, n: items.length, workbook: wb };
}
function num_(x) { return x === '' || x === null || x === undefined || isNaN(+x) ? '' : +x; }

function savePlan_(user, it) {
  var sh = tab_('plan');
  if (!it.Id) { it.Id = Utilities.getUuid().slice(0, 8); sh.appendRow([it.Id, it.Bay, it.From, it.To, it.Purpose, it.Agency || '', 'Requested', user.name, '', it.Remarks || '']); }
  else {
    var v = sh.getDataRange().getValues();
    for (var i = 1; i < v.length; i++) if (v[i][0] === it.Id) {
      if (it.Status && it.Status !== v[i][6] && user.role === 'Operator') return { ok: false, error: 'Engineer or Admin approves.' };
      sh.getRange(i + 1, 1, 1, 10).setValues([[it.Id, it.Bay, it.From, it.To, it.Purpose, it.Agency || '', it.Status || v[i][6], v[i][7], it.Status === 'Approved' ? user.name : v[i][8], it.Remarks || '']]);
    }
  }
  log_(user, 'outage-plan', '', it.Id, '', it.Status || 'Requested', it.Purpose);
  return { ok: true, id: it.Id };
}


/* ---------- the maximum-loading workbook, both ways ----------
 * MAX_FILE_ID names the workbook "Max Loading Info of ICTs and Lines".
 *  - A Google Sheet is read and written: a hand edit goes to Supabase at once (trigger onMaxEdit),
 *    and a month entered on the portal is written into that element's tab, in its month's row.
 *  - An .xlsx can only be read (through a temporary Google Sheet copy, made again only when the file changes).
 *    Admin → "Make it a Google Sheet" makes a Google Sheet copy beside it and links the copy; the .xlsx is kept unchanged.
 * Only the columns Month, Amp, MW, Date, Time, C MVAr, C Voltage and Average are written, never a cell holding a formula. */
var MAX_TABS = [['ict1', /^ICT\s*-?1$/i], ['ict2', /^ICT\s*-?2$/i], ['404', /^Gir.*1$/i], ['407', /^Gir.*2$/i], ['410', /^Lonik.*1$/i], ['413', /^Lonik.*2$/i],
  ['205', /nagar/i], ['206', /bhose|belwandi/i], ['209', /shirsu/i], ['210', /bhigwan/i], ['211', /^Jeur.*1$/i], ['212', /^Jeur.*2$/i]];
var GSHEET = 'application/vnd.google-apps.spreadsheet';
/* Never called. Apps Script grants the permissions it sees in the code, and copying the workbook through the
 * Drive API needs full Drive access (create files), not only reading. This line makes Google ask for it once. */
function needDriveWrite_() { return DriveApp.createFile('unused', ''); }
function maxElOf_(name) { name = String(name).trim(); for (var i = 0; i < MAX_TABS.length; i++) if (MAX_TABS[i][1].test(name)) return MAX_TABS[i][0]; return null; }
function maxBook_() {
  var f = DriveApp.getFileById(prop_('MAX_FILE_ID'));
  return { f: f, ss: f.getMimeType() === GSHEET ? SpreadsheetApp.openById(f.getId()) : null };
}
function driveCopy_(id, name, parent) {
  var body = { name: name, mimeType: GSHEET }; if (parent) body.parents = [parent];
  var r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + id + '/copy?supportsAllDrives=true', { method: 'post', contentType: 'application/json',
    payload: JSON.stringify(body), headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  var j = JSON.parse(r.getContentText()); if (!j.id) throw new Error('Drive could not copy the workbook: ' + r.getContentText().slice(0, 200));
  return j.id;
}
const MAXP = { pad: function (n) { return ('0' + n).slice(-2); } };
function maxYM_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM');
  if (typeof v === 'number') { var d = new Date(Date.UTC(1899, 11, 30) + Math.round(v * 864e5)); return d.getUTCFullYear() + '-' + MAXP.pad(d.getUTCMonth() + 1); }
  var s = String(v), x = s.match(/(\d{4})-(\d{2})/); if (x) return x[1] + '-' + x[2];
  x = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/); return x ? x[3] + '-' + MAXP.pad(+x[2]) : null;
}
function maxDate_(v, tz) {
  if (v === '' || v === null) return '';
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  if (typeof v === 'number') { var d = new Date(Date.UTC(1899, 11, 30) + Math.round(v * 864e5)); return d.getUTCFullYear() + '-' + MAXP.pad(d.getUTCMonth() + 1) + '-' + MAXP.pad(d.getUTCDate()); }
  var x = String(v).match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/); return x ? x[3] + '-' + MAXP.pad(+x[2]) + '-' + MAXP.pad(+x[1]) : String(v);
}
function maxTime_(v, shown) {
  if (v === '' || v === null) return '';
  var x = String(shown || '').match(/(\d{1,2}):(\d{2})/); if (x) return MAXP.pad(+x[1]) + ':' + x[2];
  if (typeof v === 'number') { var m = Math.round((v % 1) * 1440); return MAXP.pad(Math.floor(m / 60) % 24) + ':' + MAXP.pad(m % 60); }
  x = String(v).match(/(\d{1,2}):(\d{2})/); return x ? MAXP.pad(+x[1]) + ':' + x[2] : String(v);
}
function maxNum_(x) { return x === '' || x === null || x === undefined || typeof x === 'boolean' || x instanceof Date || !isFinite(+x) ? null : +x; }
/** One element tab: the rows of its MAX LOADING DETAILS table (same rules as the portal's reader of the .xlsx). */
function maxReadTab_(sh, el, tz) {
  var n = Math.min(sh.getLastRow(), 1800), out = { rows: [], head: 0, months: {}, last: 0 }; if (n < 2) return out;
  var rg = sh.getRange(1, 1, n, 11), v = rg.getValues(), d = rg.getDisplayValues(), kf = sh.getRange(1, 11, n, 1).getFormulas(), A = function (r) { return r >= 1 && r <= n ? v[r - 1][0] : ''; };
  var r0 = 0; for (var r = 1; r < Math.min(n, 400); r++) if (String(A(r)).toUpperCase().indexOf('MAX LOADING DETAILS') >= 0) { r0 = r; break; }
  if (!r0) return out;
  while (r0 < Math.min(n, 420) && String(A(r0)).trim().toLowerCase() !== 'month') r0++;
  out.head = r0;
  for (var r = r0 + 1; r <= n && r < r0 + 1200; r++) {
    var m = A(r); if (m === '' || m === null) { if (A(r + 1) === '' && A(r + 2) === '' && r > r0 + 2) break; continue; }
    var ym = maxYM_(m, tz); if (!ym) continue;
    if (!out.months[ym]) out.months[ym] = r; out.last = r;   // a month row, filled or still empty
    var row = v[r - 1], a = maxNum_(row[1]), mw = maxNum_(row[2]); if (a === null && mw === null) continue;
    out.rows.push({ el: el, ym: ym, A: a, MW: mw, date: maxDate_(row[3], tz), time: maxTime_(row[4], d[r - 1][4]), MVAr: maxNum_(row[5]), kV: maxNum_(row[6]), avg: maxNum_(row[10]) || '', avgf: !!kf[r - 1][0], tab: sh.getName(), sheet_row: r });
  }
  return out;
}
function maxReadSS_(ss, only) {
  var tz = ss.getSpreadsheetTimeZone(), rows = [], els = [];
  ss.getSheets().forEach(function (sh) { var el = maxElOf_(sh.getName()); if (!el || els.indexOf(el) >= 0 || (only && only.indexOf(el) < 0)) return;
    els.push(el); rows = rows.concat(maxReadTab_(sh, el, tz).rows); });
  return { rows: rows, els: els };
}
/** Every element tab of the workbook (an .xlsx is read through a temporary Google Sheet copy, deleted at once). */
function maxReadAll_(only) {
  var mb = maxBook_(); if (mb.ss) return maxReadSS_(mb.ss, only);
  var tmp = driveCopy_(mb.f.getId(), 'tmp max loading read', null);
  try { return maxReadSS_(SpreadsheetApp.openById(tmp), only); }
  finally { UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + tmp + '?supportsAllDrives=true', { method: 'delete', headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }); }
}
/** Workbook → Supabase. force: read even if the file has not changed. only: element ids to read.
 *  Months that differ from the master wait for the admin's approval; direct: straight in (the import an admin asks for). */
function maxIn_(force, only, direct) {
  var mb = maxBook_(), mod = mb.f.getLastUpdated().toISOString();
  if (!force && !only && prop_('MAX_SEEN') === mod) return 0;
  var r = maxReadAll_(only);
  var res = rpc_('kea_sync_maxsheet', { p_key: prop_('SYNC_KEY'), p_rows: { els: r.els, rows: r.rows, direct: !!direct, info: { name: mb.f.getName(), modified: mod, live: !!mb.ss, n: r.rows.length } } });
  if (!res.ok) throw new Error('Supabase (max workbook): ' + (res.error || 'failed'));
  if (!only) PropertiesService.getScriptProperties().setProperty('MAX_SEEN', mod);
  return res.n;
}
/** A hand edit in the workbook (Google Sheet): that tab is compared with the master at once; the change waits for the admin. */
function onMaxEdit(e) {
  var sh = e && e.range && e.range.getSheet(), el = sh && maxElOf_(sh.getName()); if (!el || !linked_('onMaxEdit')) return;
  var l = LockService.getScriptLock(); if (!l.tryLock(25000)) return;   // the hourly pass picks it up
  try {
    var tz = sh.getParent().getSpreadsheetTimeZone(), mb = maxBook_();
    var r = rpc_('kea_sync_maxsheet', { p_key: prop_('SYNC_KEY'), p_rows: { els: [el], rows: maxReadTab_(sh, el, tz).rows, info: { name: mb.f.getName(), modified: new Date().toISOString(), live: true } } });
    if (!r.ok) console.error('max sync: ' + r.error);
  } catch (err) { console.error(err); } finally { l.releaseLock(); }
}
/** Portal months → the workbook's tabs. Returns the element ids written. An .xlsx is left alone.
 *  exact: the row is made equal to the master, blanks included. del: a month the admin refused is emptied (its row stays). */
function maxWrite_(items) {
  var mb = maxBook_(); if (!mb.ss) return [];
  var ss = mb.ss, tz = ss.getSpreadsheetTimeZone(), tabs = {}, done = [];
  ss.getSheets().forEach(function (sh) { var el = maxElOf_(sh.getName()); if (el && !tabs[el]) tabs[el] = sh; });
  items.forEach(function (it) {
    var sh = tabs[it.el]; if (!sh || !/^\d{4}-\d{2}$/.test(it.ym)) return;
    var t = maxReadTab_(sh, it.el, tz); if (!t.head) return;
    if (it.del && !t.months[it.ym]) { if (done.indexOf(it.el) < 0) done.push(it.el); return; }
    var at = t.months[it.ym] || 0, before = 0, last = Math.max(t.head, t.last);
    Object.keys(t.months).forEach(function (ym) { var r = t.months[ym]; if (ym > it.ym && (!before || r < before)) before = r; });
    if (!at) {   // a new month: a row in date order, formatted and with formulas like its neighbour
      var ref = before ? before : last;
      if (before) { sh.insertRowBefore(before); at = before; ref = before + 1; } else { sh.insertRowAfter(last); at = last + 1; }
      if (ref !== t.head) {
        var src = sh.getRange(ref, 1, 1, sh.getLastColumn()), fx = src.getFormulasR1C1()[0];
        src.copyTo(sh.getRange(at, 1, 1, fx.length), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
        fx.forEach(function (f, c) { if (f) sh.getRange(at, c + 1).setFormulaR1C1(f); });
      }
      var m0 = sh.getRange(ref, 1).getValue();
      sh.getRange(at, 1).setValue(m0 instanceof Date || ref === t.head ? Utilities.parseDate(it.ym + '-01', tz, 'yyyy-MM-dd') : Utilities.formatDate(Utilities.parseDate(it.ym + '-01', tz, 'yyyy-MM-dd'), tz, 'MMM-yyyy'));
    }
    var cur = sh.getRange(at, 1, 1, 11), fml = cur.getFormulas()[0], vals = cur.getValues()[0];
    var put = function (col, val) { if (fml[col - 1]) return;
      if (val === '' || val === null || val === undefined) { if ((it.exact || it.del) && vals[col - 1] !== '') sh.getRange(at, col).clearContent(); return; }
      sh.getRange(at, col).setValue(val); };
    put(2, maxNum_(it.A)); put(3, maxNum_(it.MW));
    if (it.date && /^\d{4}-\d{2}-\d{2}$/.test(it.date)) {
      var dv = Utilities.parseDate(it.date, tz, 'yyyy-MM-dd');
      put(4, vals[3] === '' || vals[3] instanceof Date || typeof vals[3] === 'number' ? dv : Utilities.formatDate(dv, tz, 'dd-MM-yyyy'));
    }
    else if (!it.date) put(4, '');
    if (!it.time || /^\d{1,2}:\d{2}$/.test(it.time)) put(5, it.time || '');
    put(6, maxNum_(it.MVAr)); put(7, maxNum_(it.kV)); put(11, maxNum_(it.avg));
    if (done.indexOf(it.el) < 0) done.push(it.el);
  });
  return done;
}
/** Run this once from the editor (select makeMaxGoogleSheet, press Run) to turn the .xlsx into a linked Google Sheet. */
function makeMaxGoogleSheet() {
  var r = maxConvert_();
  Logger.log(r.ok ? (r.already ? 'Already a Google Sheet: ' : 'Done. The portal now uses the Google Sheet: ') + r.name + '  ' + r.url + (r.already ? '' : '  (the .xlsx is unchanged)') : 'PROBLEM: ' + r.error);
}
/** Admin: make a Google Sheet copy of the .xlsx beside it and link the copy (the .xlsx itself is not changed). */
function maxConvert_() {
  if (!prop_('MAX_FILE_ID')) return { ok: false, error: 'MAX_FILE_ID is not set.' };
  var mb = maxBook_(); if (mb.ss) return { ok: true, already: true, name: mb.f.getName(), url: mb.ss.getUrl() };
  var par = null; try { var it = mb.f.getParents(); if (it.hasNext()) par = it.next().getId(); } catch (e) { }
  var id = driveCopy_(mb.f.getId(), mb.f.getName().replace(/\.xlsx$/i, '') + ' (Google Sheet)', par);
  var P = PropertiesService.getScriptProperties(); P.setProperty('MAX_FILE_XLSX', mb.f.getId()); P.setProperty('MAX_FILE_ID', id); P.deleteProperty('MAX_SEEN');
  var n = 0; if (syncKeyOk_()) { installTriggers_(); n = maxIn_(true); }
  var f = DriveApp.getFileById(id);
  return { ok: true, name: f.getName(), url: f.getUrl(), rows: n };
}


/* ---------- the maximum-loading Google Sheet, cell by cell, as it looks ----------
 * maxGrid: one tab with its values as shown, colours, fonts, borders, merges, widths and heights.
 * maxCell: one cell written from the portal. Only the value changes, so the sheet keeps its formatting;
 * formula cells are refused, and a cell changed in the sheet since the portal read it is not overwritten.
 * The edited tab is then compared with the master like a hand edit (onMaxEdit): the change waits for the admin's approval. */
var MAXG_ROWS = 700, MAXG_COLS = 30;
function maxColA1_(c) { var s = ''; while (c > 0) { var m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; }
function maxGrid_(tab, since) {
  if (!prop_('MAX_FILE_ID')) return { ok: false, error: 'The maximum loading workbook is not linked (Script property MAX_FILE_ID).' };
  var mb = maxBook_(); if (!mb.ss) return { ok: false, xlsx: true, error: 'The linked workbook is an .xlsx file. Admin: run makeMaxGoogleSheet once (or Admin → Make it a Google Sheet) so it can be shown and edited here.' };
  var sheets = mb.ss.getSheets();
  return bookGrid_(mb.ss, mb.f, sheets.filter(function (x) { return !x.isSheetHidden(); }), (tab && mb.ss.getSheetByName(tab)) || sheets.filter(function (x) { return maxElOf_(x.getName()); })[0] || sheets[0], since);
}
/** The online MWh sheet (the readings spreadsheet): every visible tab except the portal's own; edits only in Form Responses 2. */
function mwhGrid_(tab, since) {
  var ss = ss_(), f = DriveApp.getFileById(ss.getId()), sheets = ss.getSheets().filter(function (x) { return !x.isSheetHidden() && !/^Portal_/.test(x.getName()); });
  var g = bookGrid_(ss, f, sheets, (tab && ss.getSheetByName(tab)) || target_(), since, true);
  if (g.ok && !g.same) g.editTab = target_().getName();
  return g;
}
function bookGrid_(ss, file, sheets, sh, since, latest) {
  var mod = file.getLastUpdated().toISOString(), tabs = sheets.map(function (x) { return x.getName(); });
  if (since && since === mod + '|' + sh.getName()) return { ok: true, same: true, modified: mod };
  var mb = { f: file };
  var nc = Math.max(1, Math.min(sh.getLastColumn(), MAXG_COLS)), r1 = 1, nr = Math.max(1, Math.min(sh.getLastRow(), MAXG_ROWS));
  var hd = Math.min(5, Math.max(1, sh.getFrozenRows()));
  if (latest && sh.getLastRow() > MAXG_ROWS) r1 = sh.getLastRow() - (MAXG_ROWS - hd) + 1;   // a long tab: its header rows and the latest rows
  var g = null; try { g = r1 > 1 ? maxGridJoin_(maxGridApi_(ss.getId(), sh, hd, nc, 0), maxGridApi_(ss.getId(), sh, nr - hd, nc, -r1), hd) : maxGridApi_(ss.getId(), sh, nr, nc, 0); } catch (err) { console.warn('Sheets API: ' + err); }
  if (!g) g = r1 > 1 ? maxGridJoin_(maxGridApp_(sh, hd, nc, 0), maxGridApp_(sh, nr - hd, nc, -r1), hd) : maxGridApp_(sh, nr, nc, 0);
  g.ok = true; g.modified = mod; g.tab = sh.getName(); g.tabs = tabs; g.nr = nr; g.nc = nc; g.more = r1 > 1 ? 'latest' : sh.getLastRow() > nr; g.rowNo = r1 > 1 ? Array.apply(null, Array(nr)).map(function (_, k) { return k < hd ? k + 1 : r1 + k - hd; }) : null;
  g.name = mb.f.getName(); g.frozen = [sh.getFrozenRows(), sh.getFrozenColumns()];
  return g;
}
function maxHex_(c) { if (!c) return ''; var h = function (x) { return ('0' + Math.round((x || 0) * 255).toString(16)).slice(-2); }; return '#' + h(c.red) + h(c.green) + h(c.blue); }
function maxBorder_(b) {
  if (!b || !b.style || b.style === 'NONE') return '';
  var w = { SOLID_MEDIUM: 2, SOLID_THICK: 3, DOUBLE: 3 }[b.style] || 1, st = { DASHED: 'dashed', DOTTED: 'dotted', DOUBLE: 'double' }[b.style] || 'solid';
  return w + 'px ' + st + ' ' + (maxHex_(b.colorStyle && b.colorStyle.rgbColor || b.color) || '#000');
}
/** Through the Sheets API: the exact look, borders included. */
function maxGridApi_(id, sh, nr, nc, r1) {
  var a = r1 < 0 ? -r1 : 1, rng = "'" + sh.getName().replace(/'/g, "''") + "'!A" + a + ":" + maxColA1_(nc) + (a + nr - 1);
  var f = 'sheets(merges,data(rowMetadata(pixelSize,hiddenByUser),columnMetadata(pixelSize,hiddenByUser),rowData(values(formattedValue,userEnteredValue,effectiveValue,effectiveFormat(backgroundColor,borders,horizontalAlignment,verticalAlignment,wrapStrategy,textFormat(foregroundColor,bold,italic,fontSize,fontFamily,underline,strikethrough))))))';
  var r = UrlFetchApp.fetch('https://sheets.googleapis.com/v4/spreadsheets/' + id + '?includeGridData=true&ranges=' + encodeURIComponent(rng) + '&fields=' + encodeURIComponent(f),
    { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error(r.getResponseCode() + ' ' + r.getContentText().slice(0, 160));
  var S0 = JSON.parse(r.getContentText()).sheets[0], D = S0.data[0], st = [], sx = {}, cells = [];
  var sid = function (css) { if (sx[css] == null) { sx[css] = st.length; st.push(css); } return sx[css]; };
  for (var i = 0; i < nr; i++) {
    var vs = (D.rowData && D.rowData[i] && D.rowData[i].values) || [], row = [];
    for (var j = 0; j < nc; j++) {
      var v = vs[j] || {}, e = v.effectiveFormat || {}, t = e.textFormat || {}, b = e.borders || {}, css = [];
      var bg = maxHex_(e.backgroundColor); if (bg && bg !== '#ffffff') css.push('background:' + bg);
      var fg = maxHex_(t.foregroundColor); if (fg && fg !== '#000000') css.push('color:' + fg);
      if (t.bold) css.push('font-weight:700'); if (t.italic) css.push('font-style:italic');
      if (t.underline || t.strikethrough) css.push('text-decoration:' + (t.underline ? 'underline ' : '') + (t.strikethrough ? 'line-through' : ''));
      if (t.fontSize && t.fontSize !== 10) css.push('font-size:' + (t.fontSize * 4 / 3).toFixed(1) + 'px');
      var num = v.effectiveValue && v.effectiveValue.numberValue != null;
      var ha = e.horizontalAlignment ? e.horizontalAlignment.toLowerCase() : num ? 'right' : '';
      if (ha && ha !== 'left') css.push('text-align:' + ha);
      if (e.verticalAlignment && e.verticalAlignment !== 'BOTTOM') css.push('vertical-align:' + (e.verticalAlignment === 'MIDDLE' ? 'middle' : 'top'));
      if (e.wrapStrategy === 'WRAP') css.push('white-space:normal');
      ['top', 'right', 'bottom', 'left'].forEach(function (k) { var x = maxBorder_(b[k]); if (x) css.push('border-' + k + ':' + x); });
      var fx = v.userEnteredValue && v.userEnteredValue.formulaValue ? 1 : 0;
      row.push(fx ? [v.formattedValue || '', sid(css.join(';')), 1] : [v.formattedValue || '', sid(css.join(';'))]);
    }
    cells.push(row);
  }
  var px = function (m, n, d) { var o = []; for (var k = 0; k < n; k++) { var x = m && m[k]; o.push(x && x.hiddenByUser ? 0 : (x && x.pixelSize) || d); } return o; };
  return { api: true, styles: st, cells: cells, cols: px(D.columnMetadata, nc, 100), rows: px(D.rowMetadata, nr, 21),
    merges: (S0.merges || []).map(function (m) { return [m.startRowIndex - (a - 1), m.startColumnIndex, m.endRowIndex - (a - 1), m.endColumnIndex]; })
      .filter(function (m) { return m[0] >= 0 && m[0] < nr && m[1] < nc; }).map(function (m) { return [m[0], m[1], Math.min(m[2], nr), Math.min(m[3], nc)]; }) };
}
/** Without the Sheets API: the same, from SpreadsheetApp (no borders: Apps Script cannot read them). */
function maxGridJoin_(hd, body, n) {   // header rows + a block further down: styles renumbered, merges shifted
  var off = hd.styles.length; body.cells.forEach(function (row) { row.forEach(function (c) { c[1] += off; }); });
  return { api: hd.api, styles: hd.styles.concat(body.styles), cells: hd.cells.concat(body.cells), cols: hd.cols, rows: hd.rows.concat(body.rows),
    merges: hd.merges.concat(body.merges.map(function (m) { return [m[0] + n, m[1], m[2] + n, m[3]]; })) };
}
function maxGridApp_(sh, nr, nc, r1) {
  var a = r1 < 0 ? -r1 : 1, R = sh.getRange(a, 1, nr, nc), dv = R.getDisplayValues(), fm = R.getFormulas(), val = R.getValues(), bg = R.getBackgrounds(), fc = R.getFontColors(), fw = R.getFontWeights(),
    fs = R.getFontStyles(), sz = R.getFontSizes(), ha = R.getHorizontalAlignments(), va = R.getVerticalAlignments(), wr = R.getWraps(), st = [], sx = {}, cells = [];
  var sid = function (css) { if (sx[css] == null) { sx[css] = st.length; st.push(css); } return sx[css]; };
  for (var i = 0; i < nr; i++) { var row = [];
    for (var j = 0; j < nc; j++) { var css = [];
      if (bg[i][j] && bg[i][j] !== '#ffffff') css.push('background:' + bg[i][j]); if (fc[i][j] && fc[i][j] !== '#000000') css.push('color:' + fc[i][j]);
      if (fw[i][j] === 'bold') css.push('font-weight:700'); if (fs[i][j] === 'italic') css.push('font-style:italic');
      if (sz[i][j] && sz[i][j] !== 10) css.push('font-size:' + (sz[i][j] * 4 / 3).toFixed(1) + 'px');
      var h = String(ha[i][j] || '').replace('general-', ''), num = typeof val[i][j] === 'number';
      if (h === 'center' || h === 'right') css.push('text-align:' + h); else if (!h || h === 'general') { if (num) css.push('text-align:right'); }
      if (va[i][j] === 'middle' || va[i][j] === 'top') css.push('vertical-align:' + va[i][j]); if (wr[i][j]) css.push('white-space:normal');
      row.push(fm[i][j] ? [dv[i][j], sid(css.join(';')), 1] : [dv[i][j], sid(css.join(';'))]); }
    cells.push(row); }
  var cols = [], rows = []; for (var c = 1; c <= nc; c++) cols.push(sh.isColumnHiddenByUser(c) ? 0 : sh.getColumnWidth(c));
  for (var r = a; r < a + nr; r++) rows.push(sh.isRowHiddenByUser(r) ? 0 : sh.getRowHeight(r));
  return { api: false, styles: st, cells: cells, cols: cols, rows: rows,
    merges: R.getMergedRanges().map(function (m) { return [m.getRow() - a, m.getColumn() - 1, m.getRow() - a + m.getNumRows(), m.getColumn() - 1 + m.getNumColumns()]; }) };
}
var MAXG_MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function maxCell_(user, req) {
  if (user.role !== 'Admin' && user.role !== 'Engineer') return { ok: false, error: 'Only the Admin (or an Engineer) edits the maximum loading sheet.' };
  var mb = maxBook_(); if (!mb.ss) return { ok: false, error: 'The workbook is an .xlsx file: make it a Google Sheet first.' };
  var sh = mb.ss.getSheetByName(String(req.tab || '')); if (!sh) return { ok: false, error: 'Tab "' + req.tab + '" is not in the workbook.' };
  var r = +req.r, c = +req.c; if (!(r >= 1 && c >= 1)) return { ok: false, error: 'Bad cell.' };
  var w = cellWrite_(sh, r, c, req.value, req.old, mb.ss.getSpreadsheetTimeZone()); if (!w.ok) return w;
  var cell = w.cell, a1 = w.a1, now = w.old, tz = mb.ss.getSpreadsheetTimeZone();
  log_(user, 'maxsheet', '', sh.getName() + '!' + a1, now, cell.getDisplayValue(), '');
  var el = maxElOf_(sh.getName()), synced = false;
  if (el && syncKeyOk_()) try {
    rpc_('kea_sync_maxsheet', { p_key: prop_('SYNC_KEY'), p_rows: { els: [el], rows: maxReadTab_(sh, el, tz).rows, info: { name: mb.f.getName(), modified: new Date().toISOString(), live: true } } });
    synced = true; } catch (err) { console.error('max sync: ' + err); }
  return { ok: true, a1: a1, text: cell.getDisplayValue(), old: now, synced: synced };
}
/** One cell of the online MWh sheet, only in Form Responses 2 (MWh Data and the other tabs hold formulas or history). */
function mwhCell_(user, req) {
  if (user.role !== 'Admin' && user.role !== 'Engineer') return { ok: false, error: 'Only the Admin (or an Engineer) edits the sheet here. Operators correct readings on Enter / edit readings.' };
  var sh = target_(); if (String(req.tab || '') !== sh.getName()) return { ok: false, error: 'Only ' + sh.getName() + ' is edited from the portal: the other tabs hold formulas or the older register.' };
  var r = +req.r, c = +req.c; if (!(r >= 2 && c >= 1)) return { ok: false, error: 'The header row is not edited here.' };
  var w = cellWrite_(sh, r, c, req.value, req.old, ss_().getSpreadsheetTimeZone()); if (!w.ok) return w;
  var d = sh.getRange(r, 3).getValue();
  log_(user, 'sheet-edit', d instanceof Date ? iso_(d) : '', w.a1, w.old, w.cell.getDisplayValue(), req.reason || '');
  var synced = false;
  if (syncKeyOk_()) try { var x = formRow_(sh.getRange(r, 1, 1, FIRST_COL - 1 + N_READ).getValues()[0], r); if (x) { sbIn_('form', formRows_(), true); synced = true; } } catch (err) { console.error('form sync: ' + err); }
  return { ok: true, a1: w.a1, text: w.cell.getDisplayValue(), old: w.old, synced: synced };
}
/** Writes one value; the cell keeps its formatting. Refuses formulas, merged non-anchor cells and cells changed since the portal read them. */
function cellWrite_(sh, r, c, value, old, tz) {
  var cell = sh.getRange(r, c), a1 = cell.getA1Notation();
  if (cell.getFormula()) return { ok: false, error: a1 + ' is worked out by a formula in the sheet; change the cells it uses.' };
  var mr = cell.getMergedRanges(); if (mr.length && (mr[0].getRow() !== r || mr[0].getColumn() !== c)) return { ok: false, error: 'Edit the top-left cell of the merged block.' };
  var now = cell.getDisplayValue();
  if (old !== undefined && old !== null && String(old) !== now) return { ok: false, conflict: true, now: now, error: a1 + ' was changed in the sheet to "' + now + '" while you were editing. Look again and retry.' };
  var cur = cell.getValue(), s = String(value == null ? '' : value).trim(), v = s, m;
  if (s === '') cell.clearContent();
  else {
    if (/^[-+]?\d+(\.\d+)?$/.test(s)) v = +s;
    else if ((m = s.match(/^(\d{1,2})[-\/. ]([A-Za-z]{3})[A-Za-z]*[-\/. ](\d{4})$/)) && MAXG_MON[m[2].toLowerCase()] != null) v = new Date(+m[3], MAXG_MON[m[2].toLowerCase()], +m[1]);
    else if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/))) v = new Date(+m[3], +m[2] - 1, +m[1]);
    else if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/))) v = new Date(+m[1], +m[2] - 1, +m[3]);
    else if ((m = s.match(/^([A-Za-z]{3})[A-Za-z]*[-\/. ](\d{4})$/)) && MAXG_MON[m[1].toLowerCase()] != null && cur instanceof Date) v = new Date(+m[2], MAXG_MON[m[1].toLowerCase()], 1);
    cell.setValue(v);   // only the value: number format, colours, fonts and borders stay
  }
  SpreadsheetApp.flush();
  return { ok: true, cell: cell, a1: a1, old: now };
}
