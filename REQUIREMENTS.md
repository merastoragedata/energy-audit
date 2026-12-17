# 400 kV R.S. Karjat Energy Audit Portal: requirement for approval

Draft 1, 17-Dec-2026. No code is written until this is approved.

## Decisions taken

| # | Topic | Decision |
|---|---|---|
| 1 | Login | **Admin controls access.** Admin creates users (name, role, PIN) and can disable them. Roles: Admin, Engineer, Operator. Every save records the user's name. |
| 2 | Suspicious value | Operator may save with a mandatory reason. It is marked **Unverified** until an Engineer/Admin clears it. |
| 3 | Corrections | Any user: readings of the **previous and current month**. Admin: any date. Every change is logged. |
| 4 | Formats | Exact copy of the present five formats, **PDF and Excel** both. |
| 5 | Energy Balance Lines | Keep as is. **Add one more format**, "Energy Balance 400 kV Bus (incl. ICT)", that counts ICT HV flow (see page 6). |
| 6 | Deployment | Owner runs the Apps Script deployment on 18-Dec-2026 from the control-room account. Front end on GitHub Pages from the **main** branch of the energy-audit repo. |
| 7 | Entry | Typed entry only. |
| 8 | Rollover | Use exactly the constants used in the existing formulae (audits up to Oct-2026 are correct). The value is read from the `MWh Data Adjusted` formulae and kept in one setting, not hard-coded. |

## Architecture

- **Front end:** plain HTML/CSS/JS on GitHub Pages. No sheet ID, form ID, PIN or meter data in the repo.
- **Back end:** one Google Apps Script web app bound to the "Online MWh Data" sheet, which also reads "Energy Audit". It is the only route to the data.
- **Session:** after PIN login, Apps Script issues a short-lived token (12 h). Every request carries it. The server repeats every check.
- **Writes:** go to `Form Responses 2`. If the date already has a row, the server **updates the first row for that date** and never appends a duplicate. `LockService` is held while saving. New tabs: `Portal_Log` (old value, new value, user, time, reason), `Portal_Users` (hidden), `Portal_Flags` (unverified values), `Portal_Settings`.
- **Trial:** writes go first to a **copy** of the sheet. Switch to the live sheet only after your approval. The Google Form stays available as a standby.

## Pages

### 1. Login
- Name drop-down + PIN. Lock-out after 5 wrong PINs for 15 minutes.
- Shows the last successful entry date and whether today's (yesterday's date) reading is pending.

### 2. Home / Daily dashboard (default page)
- Date picker, default yesterday.
- Status tiles: Substation loss %, 400 kV bus loss %, 220 kV bus loss %, ICT loss % (total and ICT-wise). Green/amber/red against the normal band (median 0.32 / 0.05 / – / 0.51 %).
- **Suspect feeder**: the channel that best explains an abnormal loss, with the candidate correction.
- Feeder table: daily MWh and average MW for each bay, against the 7-day average, with a % change column.
- Twin-circuit comparison: Girawali 1-2, Lonikand 1-2, Jeur 1-2, ICT 1-2.
- **Loss calendar** for the month: each day coloured by substation loss; click a day to open it.
- Banners: entry missing, unverified values pending, a rollover expected soon.

### 3. Reading entry
- Date (default yesterday). Warns if the date is already entered (then opens it in correction mode), is in the future, or is missing.
- 49 fields in bay order, grouped 400 kV / ICT HV / ICT LV / 220 kV / MSEDCL. Spare and future bays are collapsed and optional.
- Beside each field: last good reading and its date, expected range, resulting daily MWh.
- **Checks as each value is typed (rules 1–9 of the handoff):**
  1. below the last good reading
  2. rise above the channel's normal maximum for the days elapsed
  3. idle channel changed
  4. unchanged on a channel that normally moves
  5. twin circuits differ too much
  6. ICT HV and LV mismatch
  7. bus or substation loss outside the band (checked once all fields are filled)
  8. wrong date (readings fit another date better)
  9. import/export interchanged, or the value belongs to another bay
- For each flagged value, a panel lists **all candidate options**, each with the resulting daily MWh and loss: decimal missed or shifted, two digits interchanged, one digit wrong, one digit missing or extra, another bay's reading, import/export interchanged, rollover, meter replaced or reset, wrong date, *reading is correct (reason required)*, **re-read the meter** (always shown).
- Nothing is changed automatically. The operator taps an option, which fills the field, or keeps the value with a reason.
- Comparison is always against the last **good** reading.
- Save shows a summary of the losses and any flags, then a confirmation.

### 4. Corrections and review
- Choose a date and channel, see its history, change it with a reason. Limited to the previous and current month for non-admins.
- **Review queue** (Engineer/Admin): unverified values, with Accept or Correct.
- **Duplicate cleaner** (Admin): the ten dates that already have two form rows. Side by side, pick the correct value per cell, which is written into the first row. Pre-loaded with the known cases (30-Nov-2026 Bhose import 27768, 30-Nov-2025 Lonikand 2 export 12815265, and others).
- Known suspect readings from section 8 of the handoff are listed for confirmation from the log book. None is changed without confirmation.

### 5. Monthly dashboard
- Month picker (replaces `MONTHLY MWh Data`!B7 for the portal only. The sheet keeps working as before).
- Substation, 400 kV bus, 220 kV bus and ICT loss, against the previous month and the same month last year.
- **Ready to submit** check: every day entered, no unverified values, month-end reading confirmed by the next day's reading, rollover handled.
- Feeder share of import and export, peak day, auto remarks (for example "Loss higher than last month due to …").

### 6. Monthly formats (download)
- The present five: Energy audit Lines, Energy audit-ICT, Energy Balance Lines, Energy Balance ICT, SS & BUS LOSS. Cell-for-cell copies with the signatory block "Addl. Executive Engineer (Opr.), 400kV R.S. (O&M) Division, Karjat".
- **New sixth format: "Energy Balance – 400 kV Bus incl. ICT".** Input = 400 kV line imports + ICT HV imports. Output = 400 kV line exports + ICT HV exports. Gives the true 400 kV bus loss (Nov-2026: 0.23657 MU, 0.031 %) in place of 42.51 %. One line per bay, totals, loss MU and %.
- Each format is available as PDF and as Excel. "Download all" gives a zip.
- Blocked with a message if the month is not ready to submit. Admin can override.

### 7. SAP (optional)
- Paste the SAP sheet. Rows are matched by Bay Name (14 bays).
- Fills Import-Curr, Import-Assm, Export-Curr and Export-Assm. All other columns and the row order stay unchanged. Output can be copied back to SAP in one click.
- **Blocks copying** if the SAP month is not the selected month.
- Warns where SAP's previous reading differs from the stored reading.
- Users who fill SAP by hand can ignore this page.

### 8. Admin
- Users: add, disable, reset PIN, set role.
- Settings: rollover constant per meter, normal loss bands, check thresholds, sheet target (copy or live).
- Audit log viewer with filters and Excel export.
- Meter events: record a meter replacement or reset (date, old final reading, new initial reading) so losses stay correct.

## Acceptance tests (must pass before go-live)

| Case | Expected |
|---|---|
| Nov-2026 as stored | Import 1019.1653, export 767.26693, loss 24.72 % |
| Nov-2026, Bhose import 27768 | Import 769.1653, loss 1.89837 MU, 0.247 % |
| Nov-2026, 400 kV bus | 0.23657 MU, 0.031 % |
| Nov-2026, ICT | 1.56303 MU, 0.485 % |
| Oct-2026, substation | 0.31 % |
| Audits up to Oct-2026 | Equal to the existing sheet figures |
| Every reading in handoff section 8 | Flagged at entry, with the expected correction among the options |
| Backtest from 01-Sep-2025 | At least 81 % caught, at most 33 false alarms in 14,248 (the rules 1–2 baseline), improved by rule 3 |
| Second save for the same date | Updates the first row, no new row, logged |

## Build order

1. Apps Script data service with login (read only) → you deploy it on 18-Dec.
2. Calculation and checking module plus the acceptance tests.
3. Daily and monthly dashboards.
4. Entry and corrections, writing to the sheet **copy**.
5. Formats (6), then SAP.
6. Trial alongside the form, then switch to the live sheet.

## Still open

- Admin's name and the first list of users and roles.
- Whether the normal loss band for the 220 kV bus should come from the data (as for the others) or be given.
