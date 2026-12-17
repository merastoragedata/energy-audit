# Deploying the portal

The portal has two parts:

| Part | Where | Holds |
|---|---|---|
| Front end (`index.html`, `assets/`) | GitHub Pages | Code only. No sheet ID, PIN or meter data. |
| Data service (`apps-script/`) | Apps Script, bound to the "Online MWh Data" spreadsheet | The only route to the sheet. |

The browser talks only to the data service. The service URL is typed once on the sign-in page and kept in that browser.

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
   | `TARGET_SHEET` | optional, see *Trial* below |

5. **Deploy → New deployment → Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Authorise when asked, then copy the URL ending in `/exec`.

To update the code later: **Deploy → Manage deployments → Edit → Version: New version**. The URL stays the same.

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
| Engineer | Operator rights, plus review flagged readings and approve outages |
| Admin | Everything, any date, users and settings |

## 3. Keep out of the repo

- `ENERGY-AUDIT-HANDOFF.md`, `*.xlsx`, `*.xls`, `*.csv`, `.env` are in `.gitignore`.
- Never commit the `/exec` URL, a PIN, a sheet ID or a form ID.

## 4. Without the service

Press **Explore with demo data** on the sign-in page. It uses synthetic data kept in that browser tab only.
