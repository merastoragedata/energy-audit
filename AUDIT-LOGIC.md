
## 31. Older register (MWh Data)
The data service also reads the tab "MWh Data" (read only): column A dates from row 5, then the 48 registers and the MSEDCL meter in the form's column order. Every date that Form Responses 2 does not have is added (imported history from 2022 and readings typed there before the form began). These days are read only in the portal; correct them in MWh Data or its source. From the form's start that tab only mirrors the form, so nothing is counted twice. "Dates not entered" starts at the form's first date.

## 32. Original copy
A row of the "FR2 backup" copy is used only when it holds the same date as the live row in that place, so stray cells at the end of the copy never hide newer live rows.

## 33. Typing-error suggestions
A one-key slip is offered when it lies within 6 % of the day's MU of the best estimate and keeps the register between the day before and the day after.

Checked against the sheet's MUs tab (1-5 Aug 2025, 12-18 Dec 2026): substation loss and every bay MU agree exactly. The sheet counts a blank reading as 0 (e.g. TBC on 1-Aug-2025 gives -0.129 MU); the portal leaves blank readings out.

## 34. Unsaved readings are never lost
Every keystroke on Enter readings is written at once to this device (localStorage, key kea.draft.<date>): the typed values, reasons, interruptions and note. Opening that date again restores them with a banner and a Discard button; a successful save clears the draft; leaving the page with a draft asks first.

## 35. Data service version
Code.gs carries SERVICE_VERSION and returns it with the data. When it is older than the version in config.js, every page says so and shows the admin how to deploy a new version; an EPM admin can also paste a new /exec link there (Supabase function kea_set_service_url, admin only, /exec links only).

## 36. Several rows for one date
The portal scores every row of that date: substation loss away from its usual value (counted twice), 400 kV and 220 kV bus losses, on that day and the next; +5 for each register that would run backwards; +0.5 for each blank reading. The first row is kept unless another scores clearly better (by more than 0.2). An admin can fix the choice for a date (setting pick.<date>); other users can choose on their own device. The sheet's MWh Data always reads the first row, so where the portal uses another row the date page says so and offers to copy that row's readings into the first row: the values appear for review and nothing is written until Save. Checked on 30-Nov-2026 (row 463 complete, row 464 holds two readings): row 463 is used in either order.

## 37. Loss limit
The loss limit is 1.5 %. A loss within ±1.5 % is green and needs no correction. From 1.5 % to 3 % it is yellow; at 3 % or more it is orange/red. "Days over the limit" counts days at 1.5 % or more. Every page, card, download and the review list reads the same two numbers (ignoreBelow 1.5, alertAbove 3). An admin can change them on the Admin page; a value saved there overrides these defaults.

## 38. Maximum loading without a register
Where the maximum loading register has no row for an element and month, the page shows the highest daily average from the energy readings: the day with the most MWh in that month, divided by 24 h. Amp and MVAr are worked out at rated kV and the pf setting. These rows carry a notice saying the true maximum is higher. They are never saved and never prefilled into the entry form. A real entry or import replaces them.

## 39. Where maximum loading comes from
With the master database connected, the register is `kea.maxload` in Supabase and sections 45 and 64 apply. The rules below apply only while it is not connected.
1. The workbook *Max Loading Info of ICTs and Lines* on Drive (Script property MAX_FILE_ID). The data service only reads it; the browser reads each element tab's MAX LOADING DETAILS table. It is fetched again only when the file has changed.
2. A month entered on the portal (Portal_MaxLoading tab) is used where the workbook has no row for that element and month. Where both have it, the workbook is shown and the page counts the months that differ.
3. Any month still empty shows the highest daily average from the energy readings (section 38).

## 40. Reading check, review and home
- The Reading check menu opens the Settlement plan first; Review is the second tab. Review has Accept all, which accepts every waiting reading in one go.
- Changing a reading no longer asks for a reason. A note on a flagged reading is optional.
- Sign-in returns the data in the same request, the older register is cached on the server for 30 minutes, and this device keeps the last data to show at once while the fresh copy loads.
- Home: no 30-day loss graphs. A collapsed section at the foot lists the loss status of the 30 days up to the chosen date (today by default), newest first.
- Bay loading shows average MW and % of rating (lines by Amp rating at rated kV, ICT sides by 501 MVA, at the pf setting) on a bordered bar with an 80 % mark.

## 41. Accounts, theme and where saves go
- New users register on the sign-in page (Supabase function kea_register). The account waits until an admin approves it in Admin → Users or in EPM. An admin can also add a user there directly.
- Every password box has Show/Hide.
- Light theme only.
- Saves are written to the Google Sheet at once. Keeping changes in the browser is an opt-in test setting. Changes kept on a device by the earlier default show a banner with Send to the sheet / Discard.
- Original data is off by default, so a saved correction shows at once.
- Maximum loading shows only the workbook and portal entries; nothing is estimated (section 38 is withdrawn).

## 42. Master database (Supabase) and Google Sheet backup
- Once an admin presses **Connect the master database** (Admin page), the portal reads and writes the Supabase schema `kea` directly: sign-in is one request (`kea_epm_login`) and the data comes from `kea_data`. Saves go to `kea_save`, `kea_save_intr`, `kea_resolve_flags`, `kea_save_settings`, `kea_save_plan` and `kea_save_maxload`.
- The first press imports everything from the sheet: Form Responses 2, the older MWh Data register, flags, interruptions, settings, outage plan, maximum loading and the user role list.
- **Both ways, directly, no approval:** readings, interruptions, flags, outage plan and settings. (The maximum-loading workbook is different: section 64.)
- **Sheet → Supabase.** A form response is copied at once (`onFormIn`). A hand edit in Form Responses 2, Portal_Interruptions, Portal_Flags, Portal_OutagePlan or Portal_Settings is copied at once (`onSheetEdit`). Every hour `syncHourly` compares everything again.
- A readings row is recognised by its **time stamp**, then by its place and date, so sorting the sheet or deleting a row does not move values to another date. A row removed from the sheet is removed from Supabase; the log keeps its values.
- **Supabase → sheet.** Every portal save is put in an outbox and written to the sheet within a minute (`syncTick`), and also 0.4 s after each save. A correction goes into the first row for that date; a new date is appended.
- While a portal save is waiting in the outbox, the sheet's copy of the same row or list does not overwrite it.
- **Mishaps are not copied.** If more than half of the readings are missing from the tab, nothing is deleted in Supabase. If one of the other tabs is emptied in one go, it is written back.
- `Portal_Log` and `Portal_MaxLoading` are copies, written by the portal only.
- The sheet link to Supabase uses a key that only the data service holds (Script property SYNC_KEY, made automatically; Supabase keeps only its SHA-256).
- If Supabase cannot be reached at sign-in, the portal falls back to the data service, as before.

## 43. Settlement plan: accept from the list
Each day with proposed changes has **Accept changes**. It lists every reading, its value now and the new value, and saves only after **Save these readings** is pressed. The save goes to the first row for that date, like a save from the editor, and the log records "Settlement plan: <reason>". Days should be accepted oldest first, because later days are worked out with the earlier changes in place. Viewers, and users outside their editing window, see only Open in editor.

## 44. Loading speed
All page modules are fetched in parallel (modulepreload in index.html) instead of one after another, and the web font no longer holds up the first paint. Sign-in with the master database is one request, and the last data on this device is shown while the fresh copy loads.

## 45. Maximum loading in the master database, both ways
- The workbook *Max Loading Info of ICTs and Lines* (Script property MAX_FILE_ID) is read by the data service into Supabase (table kea.maxsheet). The reader follows the same rules as the portal's .xlsx reader; on the real workbook both give the same 532 monthly rows, value for value.
- **Workbook → Supabase.** If the workbook is a Google Sheet, a hand edit in an element tab is noticed at once (trigger onMaxEdit) and waits for the admin (section 64). Either way, every hour the file is read again when it has changed.
- **Portal → workbook.** A month entered on the portal is saved in Supabase (kea.maxload), copied to the Portal_MaxLoading tab, and written into the element's tab of the workbook, in that month's row. An empty month row is filled in place; a new month gets a new row in date order, with the formatting and formulas of the row next to it. Only Month, Amp, MW, Date, Time, C MVAr, C Voltage and Average are written, and never into a cell that holds a formula. A blank portal field leaves the workbook's value as it is.
- While a portal month is waiting to be written, a read of the workbook does not overwrite it in Supabase.
- **An .xlsx cannot be written by Apps Script.** It is read through a temporary Google Sheet copy, deleted at once. Admin → *Make it a Google Sheet* makes a Google Sheet copy beside the .xlsx and links the copy; the .xlsx is left unchanged as the archive. Enter later months in the Google Sheet or on the portal.
- The register shown is the master's; the workbook reaches it only through an approval.

## 46. Portal preferences, theme and automatic sending
Readings saved on a device while the connection was down are sent automatically at start-up; a banner shows only if that fails. Light is the default theme; each user can switch to dark with the moon button. The theme, motion setting, report tab, report view options and every graph series a user hides or shows are kept per user in the database (kea.prefs), so they follow the user to any browser or phone.

## 47. Home and report cards
The home page's "Loading of ICTs and lines" shows the month's average MW, its change on the month before (▲/▼ %) and the % of rating, with ‹ › buttons for the previous and next month. Until the month's maximum is entered, the Maximum series stays struck off. "What I noticed" sits collapsed inside the audit assistant. On Report cards, "Highest loss" is replaced by "To settle" (days beyond ±1.5 % and open reading flags, linking to the settlement plan). "Where the energy comes from and goes to" is a flow picture: every bay that brought energy in on the left, every bay that took it out on the right, band width = the month's MU, the loss as a red band. "Every element" is grouped into Substation and buses, ICTs, 400 kV lines and 220 kV feeders. All percentage rings use one drawing that fits its text and animates.

## 48. Monthly audit Excel and PDF
The Excel file uses the same column widths as the page, and every number or wrapped heading the page shrinks to fit its cell is given the same smaller font in the file, so nothing spills over or wraps differently. All borders are thin in the page, the PDF and the Excel. A check recalculates the Excel file and compares every visible cell with the page: no differences.

## 49. Maximum loading page
The source note is not shown. "One element" opens on a chooser with every ICT and line (latest maximum % and trend); an element's page has a strip to move between elements, and its month-by-month table is collapsed until opened.

## 50. Live updates
An open page does not wait for a reload. Every minute while it is visible, and at once when the tab or phone app comes back to the front, the portal asks the data service for a small fingerprint of the readings tab (its last 80 rows) and of the portal tabs; when it changes (a new form entry, a corrected cell, a flag, an outage) the data is loaded again and the page redrawn in place. If someone is typing or a dialog is open, the update waits until they finish. A data service older than this (no fingerprint) is reloaded in full every two minutes instead; the master database is reloaded every 45 seconds.

## 51. Timed triggers before the master database is connected
The sync triggers (each minute, each hour, form submit, sheet edit, max-workbook edit) first check, once per 10 minutes, that Supabase accepts the script's sync key. Until the EPM admin presses Admin → Connect the master database, they do nothing and only write a note in the Apps Script log, so there are no hourly failure e-mails. A key left from an unfinished setup no longer counts as connected: portal saves of maximum loading keep going straight into the workbook. testSheet says plainly whether the master database is connected.

## 52. Hiding the duplicate-row note
When a date has more than one form row and the row the portal uses is already the first row (the sheet's), nothing needs doing, so the note has an "OK, hide" button. It is hidden per date and row and remembered per user; a further row for that date brings the note back. A date whose best row is not yet the first row stays in the note until it is copied into the first row (adopted or accepted), and can then be hidden too.

## 53. Entry date and date format
Enter readings opens on yesterday's date (readings are entered the next morning); missing dates are still listed on the home page. Every date in the portal reads like 20-Dec-2026, and a date with a time like 20-Dec-2026 14:30. Date boxes show that format over the browser's own calendar picker, which is still used to choose the date.

## 54. Entry on phones: keyboard, auto next and the Save bar

- **Auto next only for fresh entries.** A box moves on to the next one by itself only when it was empty when it got focus. Correcting a saved value never jumps away after the first key, which used to close or confuse the Android keyboard.
- The next box gets focus without a scroll jump (`preventScroll`), then scrolls gently into view; on touch phones focus never jumps to Save.
- Each route clears the previous page's `main.onclick` and `window.onresize`, so handlers left by the monthly audit cannot act on the entry page.
- On touch screens the field row no longer slides or blurs on focus, which some Android keyboards treat as the box moving away.
- **Phone action bar:** two rows. Top: progress, SS chip, undo, redo, more tools. Bottom: **Next ›** and a full-width **Save**. While a reading box has focus, only Next and Save stay, so the bar is short above the keyboard.

## 55. No loss % graphs on report cards, monthly audit and downloads

Loss stays in the tables and checks; the graphs show load analytics instead.

- **Report cards hub:** the loss ring is now a **load factor** ring (month average ÷ busiest day's average). The KPI "Days entered" became **Peak day load**. The "To settle" finding became **Most variable bay** (spread of daily MW around the mean). "Loss health" became **Load profile**: the load-duration curve, the day-of-week rhythm and energy per day for the last months. Element tiles show **% of rating** instead of loss.
- **Monthly audit:** the loss chips on top became Energy in, Energy out, Through the ICTs, Average loading, Peak day and Load factor. The Monthly Overview chart (screen, PDF and Excel) shows load only: the Excel export drops the line series and its % axis, and the title loses "and substation loss".
- **Downloads:** the daily report's 30-day chart shows load with its 30-day average; the element report has no loss line and shows **Energy per day, each month** instead of Monthly loss; the monthly summary shows **Load factor for the month** for each element instead of Loss for the month.
- **Maximum loading** had no loss graph; it is unchanged.

## 56. Typing a reading on a phone

- While a reading box has focus (`body.typing`), the bottom menu hides, the section pills stop sticking to the top, and the action bar shrinks to **Next ›** and **Save** just above the keyboard.
- The box being typed is scrolled into the clear upper part of the screen, again when the keyboard finishes opening (`visualViewport` resize).
- Import and export boxes stay inside their half of the row; the live impact lines under a box are plain rows that wrap, not round pills spilling over the next box. The two boxes of a bay line up at the top.

## 57. Locked reading boxes say why

- A box is locked (read only, so no phone keyboard) when the account is **View only** in EPM, the date is before the start of last month (non-Admin), the date is in the future, or the readings come from the older register.
- The yellow note names the exact reason; a View-only account is told to ask the Admin for the **User** role in EPM and to sign in again. Tapping a locked box shows the same reason; locked boxes are hatched and dashed.
- Tapping an open box focuses it inside the tap itself, which makes Android show the keyboard even where an earlier focus did not.

## 58. Max loading register (replaces the Google Sheet view)
The page **Max loading register** (`#/maxsheet`, `maxreg.js`) shows the register as a table, not as a copy of the sheet.
- **One month, all elements** or **one element, all months**. The entry columns are Amp, MW, MVAr, kV, Date and Time, as in the workbook. Beside them the portal works out MVA, the loading as % of the rating, the energy audit's average MW, the busiest and the lightest day (24-hour averages from the readings), the load factor and the checks.
- **Edit** (Admin or Engineer) turns the entry cells into boxes that are typed into directly. Enter or ↓ moves down, ↑ up, Esc restores the saved value. Dates: `17`, `17-11-2026` or `17-Nov-2026`; time `19:00`, `1900` or `19`. The analysis and the checks follow as you type. A changed cell is marked; nothing is written until **Save**, which lists every change first.
- Save uses `saveMaxLoad`, the same path as the monthly form: the values go into the workbook's own row for the month (formats and formulas stay; a new month gets a row formatted like its neighbour) and into the master database. A hand edit in the workbook reaches the register after the admin's approval (section 64).
- **Checks on the same page**, in a panel beside the table (above it on smaller screens). Each check only points. Where a value can be worked out, the check offers it; pressing it puts the value in the box, and it is written only on Save.

### Checks for the maximum and the minimum
- (Section 65 adds the pair, bus and substation checks.)
- The amps must agree with MW, MVAr and kV (√3·kV·A against √(MW²+MVAr²), within 5 %; above 15 % it is marked to correct). The check offers the amps that fit.
- The voltage must be possible for the element; a likely meant value is offered (for example 4000 → 400).
- The date must fall in the month and must not be still to come. The time must be a time of day.
- **The maximum can never be below a daily average.** If the busiest day of the month (MWh ÷ 24 h) is above the maximum MW, the entry or that day's readings are wrong.
- **A maximum falls on a loaded day.** If the element averaged less than half its monthly average on the date given, the date is doubtful; the busiest day is offered.
- **The minimum**: the lightest day is shown; a day near zero is noted (an outage, or readings not taken).
- MVAr larger than MW (power factor below 0.7) suggests MW and MVAr were swapped; the swap is offered.
- Against the element's own record: a maximum above 1.8 times or below 0.45 times the median of its last 12 months is a spike or a typing error. If dividing or multiplying by 10 fits the record, that value is offered.
- The checks that were already there stay: above 80 % and 100 % of the rating, the energy audit's average above the maximum, a very low load factor, the register's average against the audit's, the twin circuit or ICT.

## 59. Formatting of the online MWh sheet
A row the portal adds to `Form Responses 2` (a new date, or a row copied from the master database) gets the formatting of the row above it: number formats, fonts, colours and borders (`keepRowFormat_`). Column B is left empty, as the form leaves it; the change log keeps who saved the row. An existing row is changed one cell at a time with the value only, so its format stays.

## 60. Station load (MSEDCL)
The page **Station load (MSEDCL)** (`#/station`) is the substation's own consumption, from the MSEDCL station-supply meter (column AZ, cumulative kWh read with the other meters).
- Day's use = difference of two readings (times the meter's multiplying factor, if one is set in the meter details); average kW = kWh ÷ 24 h.
- For the month: energy used, average kW (against the month before), the highest and the lowest day, peak ÷ average, kWh per MU passed by the substation, and the same month last year.
- Graphs: each day with its 7-day average; month by month with the range of days; the load duration curve; the weekdays.
- A reading is checked against the median of the 30 days around it: below the reading before, above 1.8 or 3 times the usual, or below a quarter of it. Such a day is left out of the month's figures and listed with a link to the day; the entry page offers a value (a typing error, or the last reading plus the usual use).

## 61. Reading time: readings taken at another hour
When the meters are read late one morning and on time the next, one day gets more than 24 hours of energy and the next day less. All meters move together, so the losses stay right, but the daily MU and the average load swing and the moving average is disturbed (example: 10–12 Dec 2026).
- **Finding it** (`#/timing`, under Reading check): for each day and each active meter, the day's MWh against the median of the same meter 2 to 8 days either side. The day's deviation is the median over the meters. A day is off when it is 6 % or more and at least 70 % of the meters agree in direction.
- A **run** is a set of such days that swing up and down (at most one quiet day between), whose deviations cancel (the net is at most half the swing) and where one day at least is 10 % off. A real change of load does not cancel, and ordinary swings of a few per cent are not taken for it. The page shows each run with the hours each reading was off.
- **The proposal**: two readings taken on time are kept, A and B (the run's ends, or any two the operator picks). Every meter's reading in between, the station supply too, is set at its share of the time between A and B. The energy of the run stays as metered, each day follows the trend, and each day's loss becomes the run's average.
- The page shows the import MU, load and loss of every day before and after, and the readings meter by meter. Nothing is saved until the operator accepts one day or all; each reading goes to the first row of its date with the reason in the change log. Only the Admin can change dates before last month.

## 62. Values on graphs
Where a graph has more than one series, only one is labelled: the MW (or the main series). The others are read from the legend and the tooltip. Labels are placed so none touches another: the highest, the lowest, the last and the first value first, then the turning points, then the rest. A label that would touch one already placed, a reference line's label, or the edge of the plot is left out. On bars a label sits above the bar. The same placing is used on the screen, in the PDFs and in the monthly audit.

## 63. Days that count, names, dates and tables
- **Full days only:** a day counts towards average load only when every substation import and export channel has a usable reading (present, not negative, not above 2500 MW). Other days are left out, not counted as zero. Months with no full day are not drawn. An element's figures are blank on days when one of its own readings is missing.
- **Meter rollover** is applied only when the earlier reading is below the rollover value; otherwise a backward reading is treated as an error.
- **Highest loading** covers the last 12 months by default. The "12 months / All time" switch changes the screen, PDF and Excel together, and the browser remembers it.
- **Short names** (Girawali 1, ICT1, Jeur 2) replace full names in tables on phones, in any table that would be wider than its card with full names, and in print where the full name does not fit. Excel sheets made from pages keep the full name unless the printed page uses the short one.
- **Dates with times** read *@ 04-Dec-26, 13:00 hrs*, in italics, 24-hour. In the maximum report the value is on the first line (A / MW · %) and the date below it.
- **Financial-year tables** print at most three years side by side; more years go in further tables.
- **Station consumption report** (Downloads): the MSEDCL station-supply meter for a month, as PDF and Excel: total kWh, average kW, highest and lowest day, each reading, and up to 24 months. A reading that does not fit is listed but left out of the totals, as on the Station load page.
- **Tables** have a tinted header, tinted group rows, soft column and row lines and light alternate rows, in both themes.

## 64. Sheet approvals: changes made in the maximum-loading workbook
- A change made by hand in the workbook is compared with what the workbook held before and with the register. If it differs from the register it becomes a request (`kea.sheetreq`). Every page and report keeps the register's value until an **Admin** decides on **Sheet approvals** (`#/approvals`, `sheetreq.js`). The admin sees a banner on every page.
- Each request shows the register's value, the sheet's value and an **Accept as** box, with the register's checks (section 58) run on the new values. Where a check can work out a better value it is offered as a button. In a changed month a correction is offered only for the cells changed in the sheet: if MW was changed and the amps disagree, the MW that fits the amps is offered.
- Nothing is corrected by itself. **Accept** takes the sheet's value. **Accept corrected** saves the admin's value and writes it back into the workbook. **Refuse** puts the register's value back into the workbook.
- If the portal changed the same value after the sheet did, the portal's value stays and the admin is told.
- A change undone in the sheet closes its request. The average, where it is a formula, follows the workbook without approval.
- Connecting the master database, or **Import the sheet again**, takes the workbook as it stands, without approval.
- The workbook has no minimum columns. The minimum on the portal is worked out from the readings.

## 65. The register checked as one electrical system
The maximum-loading Google Sheet is the only source of the maxima. No scans or logbook pages are needed: every value is checked against the other values in the sheet and against the energy readings. The panel **Substation, equipment and pair check** is on the register and on Maximum loading; the same checks run on **Sheet approvals**, where rows waiting together are judged together.

**Substation**
- **Bus limit (Kirchhoff's current law).** What one element carries at any hour is shared by the rest of its bus. So its maximum can never exceed the maxima of all the others added together, whatever hours they fall in. A plain sum of maxima is not used as a balance, because they fall at different hours.
- **ICTs against lines.** When both ICTs peak in the same hour, their MW together cannot exceed the sum of the line maxima on the 400 kV side or on the 220 kV side.
- **One bus, one voltage.** Elements read at the same date and hour on the same bus must show the same kV (within 1.5 %). Of two that differ, the one whose own amps and MVA do not fit its voltage is named.
- A bus is judged only when every element in service that month is entered.

**Equipment**
- √3 × kV × A must equal √(MW² + MVAr²) within **5 %**: above that look at, above 15 % correct. A blank Amp, MW or kV is reported, because the check cannot then be made. The correction offered is the bus voltage of that hour if that settles it. Otherwise it is the MW or the amps, whichever is further from the pair (or from the element's own record). If that cannot be told, or the pair shows the same amps and MVA at that hour, nothing is offered.
- The maximum must be above the energy audit's average, its busiest day, and the average written in the register.

**Pairs** (ICTs, Girawali, Lonikand, Jeur)
- At the same hour MVA (MW and MVAr as one) and Amp of a pair agree within **5 %**. ICTs within 5 % at any hour. Line circuits within 15 % when their maxima are at different hours, because the load itself has changed between them. For MVA this is after allowing for the share each carried by energy in the month.
- A jump against the element's own record is not reported when its pair moved with it and the amps agree.

Ratings follow the sheet's All-Time Max tab: ICT 501 MVA, 400 kV lines 1672 A, 220 kV lines 737 A (Admin → settings can change them).

## 66. MVAr in the calculations
- **MVA** is √(MW² + MVAr²) everywhere. ICT loading is on MVA. Line loading is on amps, which already carry the MVAr.
- **Several elements in the same hour** (ICT N-1, bus check): MW and MVAr are added apart and then combined. At different hours the MVA values are added, which is the upper limit.
- **Average loading.** The energy meters give no MVAr. The average MW is turned into MVA or amps with the element's own power factor: the middle value of its last 12 register entries. The power factor setting is used only where the register has fewer than three entries with MVAr.
- **MW and MVAr are one quantity in the checks: the MVA.** Pairs and buses are compared on MVA, with 5 %. MW and MVAr are not judged one by one, so a difference in MVAr alone is reported only when it moves the MVA by more than 5 %.
- **Buses.** The bus limit is on MVA with 5 % allowed on both sides. The ICT MVAr is read on the HV side; what the ICT itself uses is within that allowance.
- **MW alone** is used only against the energy meters, which give no MVAr: the maximum against the daily averages and the load factor.
- **MVAr not entered** is reported. The pair's value at the same hour is offered, or else what the amps and kV leave after the MW.

## 67. Downloads: five financial years and the SLD
- **Maximum loading:** the last five financial years are on one page, for all ICTs and lines.
- **Monthly energy audit → SLD:** average and maximum loading of every ICT and line on the single line diagram. The Average and Maximum switches choose what is printed; *All-time max* adds the highest ever recorded. *This tab* saves that page; *In the full PDF* adds it after the audit sheets.
- The average is the month's energy from the audit ÷ the hours of the month. The maximum is the month's entry in the register.

## 68. Monthly Max-Min
- Minimum load (MW, Amp, MVAr, kV, date, time), highest MVAr with its date, and CT ratio are entered with the month's maximum. Each is optional; the CT ratio of the last month entered is offered.
- They are kept in the shared database (`kea.maxmin`) and copied to the sheet's tab **Portal_MaxMin**, both ways, by Code.gs 2027-01-01 or later. If a month is changed in both places, the portal's value stays. A wrong word or a missing row in the sheet is put right from the portal.
- Checks: the minimum against the maximum, the lightest day, the month's average, the voltage range and MW with MVAr against Amp with kV.

## 69. Assessment values and the SAP file

- An assessment is energy in MWh that a meter missed or counted wrongly. It has the register, the dates it is for, the MWh (minus takes energy off) and a reason of at most 40 characters, as SAP allows. It is entered in the collapsed section of the daily and the monthly page; both show the same entries.
- **Final MWh = reading difference + assessment.** The readings never change. Losses, loading, report cards, the monthly report, PDF and Excel use the final energy. Over several dates the MWh is shared equally, so the days add up to the month. A day without a reading passes its share to the next reading.
- Checks against the twin circuit, the other ICT and the bus balance compare the final energy. "Register runs backwards" still looks at the reading itself.
- In the monthly workbook the value stands in the Assessment column. The other tabs have no such column, so it is added inside their MU formula; all tabs then give the same final MU.
- Who may change it: as for readings (Operator this month and last month, Engineer and Admin any date, Viewer none). Each change is in the log.
- SAP file (monthly page): the energy audit sheet downloaded from SAP is matched by **Bay Name**, in any order, and by column headings, not positions. Only Import-Curr, Import-Assm, Export-Curr and Export-Assm are written (and the reason, when ticked). Everything else in the file is kept as it came. Takes .xlsx, text and CSV; an old .xls must be saved as .xlsx first.
- A file whose month is not the month shown is stopped. Pointed out: an unknown name, a bay twice in the file, a meter no longer in service, a missing bay, and a previous reading in SAP that differs from the portal's by 1 MWh or more.
- Kept in the shared database (`kea.assess`) and copied to the sheet's tab **Portal_Assessment**, both ways, by Code.gs 2027-01-02 or later. A row typed in the sheet without an Id is a new entry. If both sides changed an entry, the portal's stays. An entry is removed in the portal; a row deleted in the sheet comes back.
- The filled file is the uploaded file itself with only those cells changed: same name, sheets, columns, styles, formulas and order. A number that SAP gives as text is filled as text.
- Each filled copy is saved as a new version of its month, together with the file as SAP gave it, who saved it, when, and the assessments used. A copy that is the same as the last version is not saved twice. No version is ever replaced or removed; any can be downloaded again. They are kept in the shared database (`kea.sapfiles`), which refuses any change or removal.
