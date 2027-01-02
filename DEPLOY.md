# Deploying the portal

The portal has two parts:

| Part | Where | Holds |
|---|---|---|
| Front end (`index.html`, `assets/`) | GitHub Pages | Code only. No sheet ID, PIN or meter data. |
| Data service (`apps-script/`) | Apps Script, bound to the "Online MWh Data" spreadsheet | The only route to the sheet. |

The browser talks only to the data service. Its `/exec` link is kept in **Supabase**, not in this repo: the portal reads it before sign-in, so people sign in with only their name and PIN.

### The service link in Supabase

- Table `kea_config`, row `key` = `service_url`, `value` = the `/exec` link. Anyone can read that one row; nobody can change it except from the Supabase dashboard. Only a `https://script.google.com/macros/s/…/exec` link is accepted.
- Set or change it: Supabase dashboard → **Table Editor → kea_config → Insert row** (or edit the row). After a new Apps Script deployment with a new link, change it here; every device picks it up at the next visit.
- Another Supabase project: change `url` and `key` in `assets/js/config.js` (Project Settings → API: project URL and publishable key), and create the table there with `supabase/kea_config.sql`.
- The sign-in page has no link box: the link comes only from the database. If Supabase cannot be reached, a browser that signed in before uses the link it used last.

### Remember me

Ticking **Remember me on this device** keeps the person signed in for 30 days on that device (otherwise until the tab is closed, at most 12 hours). Signing out ends it. Changing `TOKEN_SECRET` signs everyone out.

## 1. Data service (Apps Script)

1. Open the **Online MWh Data** spreadsheet → **Extensions → Apps Script**.
2. Replace the contents of `Code.gs` with `apps-script/Code.gs` from this repo.
3. **Project Settings** → tick *Show "appsscript.json"* → replace it with `apps-script/appsscript.json`.
4. **Project Settings → Script properties** → add:

   | Property | Value |
   |---|---|
   | `ADMIN_NAME` | the first admin's name, e.g. `Admin` |
   | `ADMIN_PIN` | the first admin's PIN (used only for the very first sign-in) |
   | `TOKEN_SECRET` | any long random text, e.g. 40 characters (signs session tokens) |
   | `SHEET_ID` | needed if the script was created at script.google.com (not from the sheet's Extensions → Apps Script): the long ID in the sheet's address, between `/d/` and `/edit` |
   | `TARGET_SHEET` | optional, see *Trial* below |
   | `MAX_FILE_ID` | the Drive file ID of the maximum-loading workbook (*Max Loading Info of ICTs and Lines*, .xlsx or Google Sheet): the long ID in its address between `/d/` and `/view` or `/edit`. The portal only reads it. After adding it, deploy a **New version** and allow the Drive permission Google asks for. |

5. **Deploy → New deployment → Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Authorise when asked, then copy the URL ending in `/exec`.

To update the code later: **Deploy → Manage deployments → Edit → Version: New version**. The URL stays the same.

From version 2027-01-02b the script rarely needs updating: a tab for a later feature is described in the database (`kea.xtab`) and the script makes and copies it by itself once the master database is connected. A new deployment is needed only if the form's columns change, or the way the readings themselves are written.

### Master database (Supabase)

After deploying a version that has the sync code:
1. In the Apps Script editor, run `testSheet` once and allow the permissions Google asks for (Drive, triggers, external requests).
2. On the portal, sign in as an admin and open **Admin → Master database and Google Sheet backup → Connect the master database**. This imports the sheet and installs the triggers. `SYNC_KEY` is created by itself; do not copy it anywhere.
3. From then on the portal works from Supabase, and Supabase and the sheets are kept the same both ways (AUDIT-LOGIC section 42). Changes typed into the maximum-loading workbook wait for the admin on **Sheet approvals** (section 64). The workbook must be a Google Sheet: an .xlsx can be read but not written.

The SQL for this is in `supabase/kea_sheet_approval.sql`.

### Trial before writing to the live tab

1. Duplicate `Form Responses 2` and name the copy, e.g. `Portal trial`.
2. Set script property `TARGET_SHEET` = `Portal trial`.

The portal now reads and writes only the copy. `MWh Data` and the audit sheets still read `Form Responses 2`, so nothing official changes. When you are satisfied, delete the `TARGET_SHEET` property.

### What the service adds to the spreadsheet

Hidden tabs, created on first use:

| Tab | Contents |
|---|---|
| `Portal_Users` | name, role, salted PIN hash; 5 wrong PINs lock the user for 15 minutes |
| `Portal_Log` | every cell the portal changes: old value, new value, reason, who, when |
| `Portal_Flags` | readings saved with a reason, waiting for an engineer |
| `Portal_Interruptions` | outages and trippings per bay and day |
| `Portal_OutagePlan` | planned outage requests and approvals |
| `Portal_Settings` | average losses, thresholds, ICT rating |

The service writes a correction into the **first row for that date** in `Form Responses 2`, because `MWh Data` takes the first row. It never deletes a row. A new date is appended as a new row.

## 2. Front end (GitHub Pages)

1. Repository **Settings → Pages**.
2. Source: *Deploy from a branch*, branch **main**, folder **/ (root)**.
3. Open the Pages address. On the sign-in page, open **Data service**, paste the `/exec` URL, and sign in with `ADMIN_NAME` / `ADMIN_PIN`.

The first sign-in registers you as Admin. Then open **Admin → Users** and add the others:

| Role | Can do |
|---|---|
| Operator | Enter and correct readings for last month and this month |
| Engineer (Editor in DMS) | Any date; review flagged readings, approve outages, choose the pages viewers see |
| Admin | Everything, any date, users and settings |

## 3. Keep out of the repo

- `ENERGY-AUDIT-HANDOFF.md`, `*.xlsx`, `*.xls`, `*.csv`, `.env` are in `.gitignore`.
- Never commit the `/exec` URL, a PIN, a sheet ID or a form ID.

## 4. Without the service

Press **Explore with demo data** on the sign-in page. It uses synthetic data kept in that browser tab only.


## Sign-in with EPM accounts

People sign in with the **same user ID and password as EPM**. The data service asks the Supabase function `public.kea_epm_login` (project msetcl-prod), which checks `epm.users` (approved users only) and locks a user ID for 15 minutes after 5 wrong passwords. Roles: EPM admin → Admin, user → Operator, viewer → Viewer (view only). To give someone a different role, add them under Admin → Users with the same name; that row's role wins. Disabling the row blocks the person here without touching EPM. The admin name/PIN in Script properties still works as a backup.

### Managing users (shared with EPM)

Admin → Users lists the EPM accounts (`epm.users`). An EPM admin can add a user, change the role, approve or reject a waiting registration, reset a password and delete a user. Everyone can change their own password (lock button next to the name, or More → Password). All of it writes to the same table EPM uses, through Supabase functions that check the person's sign-in session: `kea_users`, `kea_user_save`, `kea_user_delete`, `kea_change_password`, `kea_session_check`, `kea_logout`. A change made in EPM shows here at once, and the other way round. Resetting a password, rejecting or deleting a user ends that person's sessions here within about two minutes.
