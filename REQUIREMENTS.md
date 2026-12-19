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
- **Modules (built so more can be added without rework):** the portal is one shell (login, menu, roles, audit log) with separate modules. Phase 1: **Energy Audit**. Planned next: **Interruptions register**, **Outage report**, **Outage planning**. Each module has its own tab(s) in the sheet and its own Apps Script file, and all share one bay master (`Portal_Bays`: bay code, name, voltage, twin bay, meter channels, normal ratio to the twin). A bay added once appears in every module.
- **One interruption record, used everywhere:** an outage or tripping is entered once (bay, type, from, to, relay/reason, permit/PTW no., remarks) in `Portal_Interruptions`. The energy audit reads it for that day's checks, the outage report lists it, and outage planning compares planned against actual. Planned outages created in outage planning appear in the daily entry already filled in, for the operator to confirm or change.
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
- **Missing-date alert (top of the home page, red, cannot be hidden):** every date with no entry is listed with a remark, for example "12-Aug-2026 – not entered. Loss of this day is merged into 13-Aug-2026. Enter from the log book." It stays until the date is entered or the Admin records it as "no reading available" with a reason. Dates missing today: 12-Aug-2026, 14-Aug-2026, 13-Sep-2026, 25-Sep-2026, 21-Nov-2026.
- Other banners: unverified values pending, a rollover expected soon, a day whose loss is 1.5 % or more without a reason recorded.
- Space reserved on the home page for the coming modules: today's interruptions, outages planned for the next 7 days.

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
- **Order of evidence for an estimate (shown in this order in the panel):**
  1. Same day, same ICT: HV export against LV import at the ICT's normal ratio.
  2. Same day, twin circuit at its normal ratio (Girawali 1-2, Lonikand 1-2, Jeur 1-2, ICT-1/2), only when the interruption entry says both circuits were in service. If the twin was out, this step is skipped and the twin's outage is shown.
  3. Same day energy balance (substation, 400 kV bus, 220 kV bus) at the average loss (substation about 0.31 %).
  4. Neighbouring days only as a last resort, marked "estimate".
  If an estimate matches a typing pattern of the typed value, that pattern is shown first, with the exact digits.
- **Days with loss under 1.5 % are not flagged for correction.** They are only shown on the dashboard.
- If the 400 kV side balances but the 220 kV side does not and the two-day total is normal, the portal says "reading-time difference between panels" and suggests no change.
- Nothing is changed automatically. The operator taps an option, which fills the field, or keeps the value with a reason.
- Comparison is always against the last **good** reading.

#### Interruptions (outages and trippings) for the day

Shown on the entry page before the readings. It tells the portal why a feeder's MU can be lower or higher than normal, so checks do not raise false alarms and real errors are not passed off as outages.

- One row per bay: 404, 407, 410, 413, ICT-1, ICT-2, 205, 206, 209, 210, 211, 212, plus Bus coupler (207) and TBC (208).
- **Default for every bay: "No interruption".** The operator changes only the bays that had one.
- For each interruption: type, from time, to time (may cross midnight, may be more than one per bay per day), remark.
  - Types: Planned shutdown, Tripping (with relay indication, e.g. DPR Z1, O/C, E/F, Bucholz), Emergency shutdown, Hand-tripped / load management, Bay on TBC (transfer bus) from–to, Bus-coupler open / bus split, Meter or CT/PT problem (meter not recording).
- The portal works out each bay's **hours in service** and shows them beside the readings.

How the checks use it:

| Situation | Expected behaviour | Check applied |
|---|---|---|
| No interruption on either circuit | Twin circuits share load almost equally | **Girawali 1 = Girawali 2, Lonikand 1 = Lonikand 2, ICT-1 = ICT-2 (HV and LV), Jeur 1 = Jeur 2**, within that pair's normal band (worked out from past clean days). A larger difference is flagged as a reading error. |
| One twin circuit out for *h* hours | Healthy circuit carries the pair's load for those hours | Expected MU of the affected circuit ≈ twin MU × (24 − *h*)/24 × normal share; healthy circuit may rise. Twin check relaxed accordingly. |
| One ICT out | Other ICT carries full transformation; ICT loss % shifts | ICT-wise loss for the out ICT not judged; HV–LV match checked on the healthy ICT. |
| Bay on TBC | Feeder energy goes through the TBC meter, not the bay meter | Bay MU expected lower by the TBC share; TBC meter must move by about the same amount; TBC is then included for that bay's balance. |
| Bus split (bus coupler open) | Each bus section balances separately | 220 kV bus check done per section if section mapping is given; otherwise relaxed. |
| Meter/CT/PT problem | Reading not valid | Reading not used for loss; must be filled in "MWh Data Adjusted" with an assessed value and reason. |
| Feeder normally idle in one direction (e.g. Girawali export, Lonikand import) | Should not move | Any movement needs a reason (rare reverse flow during a grid event). |

- A reading is never accepted *because* an interruption was selected: the MU must still agree with the hours in service and with the twin circuit.
- Interruptions are saved to a `Portal_Interruptions` tab (date, bay, type, from, to, hours, relay, remark, user) and shown on the daily dashboard and in the monthly remarks (e.g. "Lonikand 2 under planned S/D 09:12–16:40 on 14-Nov").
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

## Later modules (planned, not in phase 1)

- **Interruptions register:** all outages and trippings by bay and date, with duration, relay, reason, and restoration. Monthly availability % per bay. Feeds the energy audit checks.
- **Outage report:** daily and monthly outage reports in the formats in use, with PDF and Excel download.
- **Outage planning:** request, approve and schedule planned shutdowns. Approved outages appear in the daily entry, and planned against actual is reported.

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
