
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
- **Sheet → Supabase.** A new Google Form response is copied at once (form trigger `onFormIn`). A hand edit in Form Responses 2 is copied at once (edit trigger `onSheetEdit`). Every hour a full pass (`syncHourly`) checks the whole sheet again.
- **Supabase → sheet (backup).** Every portal save is put in an outbox. The data service writes it to the sheet within a minute (`syncTick`), and also 0.4 s after each save. A correction still goes into the first row for that date in Form Responses 2, and a new date is appended. Log, flags, interruptions, settings, plan and maximum loading are written to their Portal_ tabs.
- While a save is waiting in the outbox, a sheet copy of the same row does not overwrite it.
- The sheet link to Supabase uses a key that only the data service holds (Script property SYNC_KEY, made automatically; Supabase keeps only its SHA-256).
- If Supabase cannot be reached at sign-in, the portal falls back to the data service, as before.

## 43. Settlement plan: accept from the list
Each day with proposed changes has **Accept changes**. It lists every reading, its value now and the new value, and saves only after **Save these readings** is pressed. The save goes to the first row for that date, like a save from the editor, and the log records "Settlement plan: <reason>". Days should be accepted oldest first, because later days are worked out with the earlier changes in place. Viewers, and users outside their editing window, see only Open in editor.

## 44. Loading speed
All page modules are fetched in parallel (modulepreload in index.html) instead of one after another, and the web font no longer holds up the first paint. Sign-in with the master database is one request, and the last data on this device is shown while the fresh copy loads.

## 45. Maximum loading in the master database, both ways
- The workbook *Max Loading Info of ICTs and Lines* (Script property MAX_FILE_ID) is read by the data service into Supabase (table kea.maxsheet). The reader follows the same rules as the portal's .xlsx reader; on the real workbook both give the same 532 monthly rows, value for value.
- **Workbook → Supabase.** If the workbook is a Google Sheet, a hand edit in an element tab goes to Supabase at once (trigger onMaxEdit). Either way, every hour the file is read again when it has changed.
- **Portal → workbook.** A month entered on the portal is saved in Supabase (kea.maxload), copied to the Portal_MaxLoading tab, and written into the element's tab of the workbook, in that month's row. An empty month row is filled in place; a new month gets a new row in date order, with the formatting and formulas of the row next to it. Only Month, Amp, MW, Date, Time, C MVAr, C Voltage and Average are written, and never into a cell that holds a formula. A blank portal field leaves the workbook's value as it is.
- While a portal month is waiting to be written, a read of the workbook does not overwrite it in Supabase.
- **An .xlsx cannot be written by Apps Script.** It is read through a temporary Google Sheet copy, deleted at once. Admin → *Make it a Google Sheet* makes a Google Sheet copy beside the .xlsx and links the copy; the .xlsx is left unchanged as the archive. Enter later months in the Google Sheet or on the portal.
- Where the workbook and a portal entry differ for the same month, the workbook is shown and the page says so (section 39).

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

## 58. Max loading sheet: the Google Sheet in the portal, both ways

- Page **Max loading sheet** (`#/maxsheet/<tab>`, also the "Google Sheet" tab on Maximum loading) shows the linked workbook tab by tab, as the sheet draws it: values as shown, fill and text colours, bold/italic, font sizes, alignment, wrapping, borders, merged cells, column widths, row heights and hidden rows/columns.
- Code.gs `maxGrid` reads one tab (up to 700 rows, 30 columns) through the Sheets API, which gives the exact formatting with borders. If that API is off, it falls back to Apps Script (everything except borders) and says so under the grid.
- **Edit:** tap a cell, change it in the bar at the top, press Save (Enter). Code.gs `maxCell` writes only the value, so the cell keeps its number format, colours, fonts and borders. Formula cells are refused (change the cells they use). If the cell was changed in the sheet since the page read it, nothing is written and the page shows the new value. Dates may be typed as 20-Dec-2026, 20-12-2026 or 2026-12-20; months as Dec-2026.
- Admin (or Engineer) edits; other accounts see the sheet read only. Each edit is logged (action `maxsheet`).
- **Sheet → portal:** a hand edit in the sheet goes to Supabase by the onMaxEdit trigger, and this page looks for sheet changes every 30 s. **Portal → sheet:** the edit is in the sheet at once; its tab is then sent to Supabase and the maximum loading pages reload, so formulas in the sheet (percent loading, averages) and the portal agree.
- Needs Code.gs `2026-12-23a` and the workbook as a Google Sheet (makeMaxGoogleSheet).
