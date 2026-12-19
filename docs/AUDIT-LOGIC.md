# Energy audit logic — 400 kV R.S. Karjat

This file records every rule the portal uses. Keep it up to date when a rule changes.
The code is in `assets/js/engine.js` (rules), `assets/js/channels.js` (meters and balances)
and `assets/js/entry.js` (what the operator sees while typing).

No value is ever changed automatically. Every check and suggestion only advises; the operator chooses.

---

## 1. Readings

- One row per day in the Google Form responses. Each row holds 48 cumulative meter registers
  (import and export for each bay, MWh) and the MSEDCL station-supply meter (kWh) — 49 values, columns D..AZ.
- If a date has more than one row, **the first row counts**. A typing error is corrected in the single
  cell of that first row in `Form Responses 2`. The row is never deleted. `MWh Data` holds formulas and is not edited.
- Interruptions are recorded per bay. The default is "No interruption".

## 2. Energy for a day

- Energy of a register = today's reading − previous entered day's reading (MWh).
- **Meter rollover:** if the difference is negative, the previous reading is above 3,500,000 and today's is below
  1,500,000, the meter has rolled over: add **4,294,969**.
- If days are missing, the energy covers the whole gap; average MW = MWh ÷ (24 × days in the gap).

## 3. Balances and loss

| Balance | Import side | Export side |
|---|---|---|
| Substation (SS) | 400 kV lines 404, 407, 410, 413 and 220 kV feeders 205, 206, 209, 210, 211, 212 — import | the same bays — export |
| 400 kV bus (B4) | 400 kV lines import + ICT-1/2 HV import | 400 kV lines export + ICT-1/2 HV export |
| 220 kV bus (B2) | 220 kV feeders import + ICT-1/2 LV import | 220 kV feeders export + ICT-1/2 LV export |
| ICTs together | HV export (H1E, H2E) + LV export | HV import + LV import |

- Loss % = (Import − Export) ÷ Import × 100. For ICTs: (HV-side energy in − LV-side energy out) ÷ energy in.
- **Each ICT's own loss:** HV = H*n*E − H*n*I, LV = L*n*I − L*n*E, loss = (HV − LV) ÷ HV × 100.
- The bus coupler and spare bays are not in any balance.

### Loss bands

| Substation loss | Meaning |
|---|---|
| under ±1 % | normal — ignored, no correction is looked for |
| 1 % to 2 % | watch (amber) |
| over ±2 % or not computable | correct (red); the settlement plan works on these days |

- Normal (average) losses: SS **0.31 %**. 400 kV bus and 220 kV bus: the median of good days
  (SS loss under 1 %), falling back to 0.055 % and 0.061 %.

## 4. Learned behaviour ("norms")

Taken from the last 120 entered days:
- typical MWh per day for each register (median);
- the steady ratio between parallel elements (median of days where both carry more than 500 MWh; ratio kept between 0.6 and 1.6; needs more than 15 days);
- the normal sharing between ICT-1 and ICT-2 on the HV side and on the LV side (median of good days, kept between 0.3 and 0.7, default 0.5);
- the 7-day average loading: the last seven days whose SS loss was under 2 %.

## 5. Checks on one reading

In this order:
1. **Blank** (amber) — not entered (spare bays are not flagged).
2. **Below last reading** (red) — the register would run backwards (after the rollover rule).
3. **Above next day's reading** (red) — the next day would run backwards.
4. **Idle register moved** (red) — it normally moves less than 50 MWh/day but moved more than 50.
5. **Far above normal** (red) — more than 3 × normal and more than normal + 15,000 MWh.
6. **Stuck** (amber) — normally moves more than 500 MWh/day, moved less than 5, and no interruption is recorded.
7. **Parallel elements** (amber each; two or more disagreeing → red), in this order:
   1. **Own ICT, other side** — HV export against LV import of the same ICT, using the learned ratio.
      Tolerance: 300 MWh or 5 %, whichever is larger.
   2. **Other ICT, same side** — HV to HV, LV to LV, using the normal sharing.
      Tolerance: 500 MWh or 8 %. **Not done if either ICT has an outage.**
   3. **Twin circuit** — Girawali 1/2, Lonikand 1/2, Jeur 1/2 and the ICT pair, using the learned ratio.
      Tolerance: 300 MWh or 5 %. **Not done if either circuit has an outage.**
   - A comparison is skipped if the reading's own bay has an outage, if no steady ratio has been learned,
     or if the parallel element carried less than 300 MWh.
   - The entry page shows every parallel element's MU for that date with a "Use" button, even when it is not usable, with the reason.

A suspicious value can still be saved with a reason; an engineer reviews it.

## 6. Suggested values (estimates)

Listed best evidence first (lower rank = stronger). **Same-day evidence comes first; neighbouring days are the last resort.**

| Rank | Source |
|---|---|
| 0 | **Typing error** — a variant of the typed number (one digit wrong, extra digit, digit missing, two digits swapped, decimal point shifted) that matches the best estimate within 2 % (at least 30 MWh). Marked "exact". |
| 1 | Idle register: same as previous reading |
| 2 | Same day, same ICT: other side × learned ratio |
| 2.2 | Same day, other ICT, same side × normal sharing — only when both ICTs are in service |
| 2.5 | Bus balance: what the 400 kV lines (or 220 kV feeders) leave for the ICTs at the bus's normal loss, split by ICT share (100 % to one ICT if the other is out) |
| 2.7 | Seen from the other bus: the other side of the same ICT × ICT ratio |
| 3 | Same day, twin circuit × learned ratio — only when both are in service |
| 3.5 | Two-day total (to the next day) split like the parallel element |
| 4 | Same-day balance (SS, B4 or B2) at its normal loss |
| 5 | Outage recorded: normal flow for the hours in service |
| 6 | Two-day total split like the substation loading |
| 9 | Neighbouring days (last resort) |

- If only one reading looks faulty, it is rebuilt from the normal daily loss (rank 4) or a parallel element.
- Fixes are looked for only where loss is above 2 %.

## 7. Live impact while typing

As a value is typed (140 ms pause), the entry page recomputes, for that day and the next day:
SS, 400 kV bus, 220 kV bus, ICT and each ICT's own loss, and shows the change as chips beside the field.
The next day changes too because each reading is the start of the next day's energy.

## 8. Settlement plan (`#/settle`)

Finds the smallest set of changes that settles all losses, considering every factor above.

1. Walk the dates in order. A day is "off" when SS, B4, B2 or ICT loss is beyond ±2 % or cannot be computed.
2. Cost of a day = Σ |loss − normal loss| over SS, B4, B2 and ICT (each capped at 50), for that day **plus the next day**
   (a reading changes both).
3. Try the suggestions (rank below 9) for the flagged readings; if none are flagged, try every reading.
   Keep the best change only if it cuts the cost by at least 0.3. Prefer an exact typing correction if its cost is within 0.5 of the best.
4. Repeat up to 4 changes per day. Carry the chosen changes forward to the following days.
5. Each day shows: before → after for the day and the next day, each change (reading, column, now, proposed, why)
   and "Open in editor", which applies nothing until the operator confirms in the review dialog.

## 9. MSEDCL station supply (kWh)

- Its own meter, not part of any balance.
- Checks: below the last reading (red); far above normal — more than 4 × normal and more than normal + 600 kWh (red).
- Suggestions: typing variants close to previous + normal use, then previous + normal kWh/day × days.

## 10. Month-end and monthly audit

- A month runs from the reading of the **last day of the previous month** to the reading of the **last day of the month**.
  Both must be entered.
- Month energy per register = end − start (with the rollover rule). Balances and losses as in section 3.
- The energy audit until October was correct; earlier formulas and values are kept as they were.

## 11. Capacities (report data bars)

| Element | Rating | MW used (PF 0.98) |
|---|---|---|
| ICT-1, ICT-2 | 501 MVA | 491.0 MW |
| Girawali 1/2, Lonikand 1/2 (400 kV) | 1600 A | √3 × 400 kV × 1600 A × 0.98 = 1086.3 MW |
| All 220 kV lines | 737 A | √3 × 220 kV × 737 A × 0.98 = 275.2 MW |

- On the main sheet a bar's full length is capacity × 24 h × days in the month (MU). On the overview it is MW.
- ICT loading % = ICT MW ÷ (501 × 0.98).

## 12. Access

- The admin controls logins. Anyone may enter or edit the current and the previous month; the admin can edit any date.
- Entry is typed only.

## 13. Settings (Admin → Settings)

| Setting | Default |
|---|---|
| Rollover constant | 4,294,969 |
| Normal SS loss | 0.31 % |
| Normal 400 kV / 220 kV bus loss (fallback) | 0.055 % / 0.061 % |
| Ignore below | 1 % |
| Alert above | 2 % |
| ICT rating | 501 MVA |
| Power factor | 0.98 |
| Line rating, 400 kV Girawali / Lonikand | 1600 A |
| Line rating, 220 kV lines | 737 A |

## 14. Maximum loading (`#/maxload`)

- The register is the MSETCL "Max Loading Info of ICTs and Lines" workbook: for each ICT and line and each month, the highest amps with the MW, MVAr, kV, date and time. The admin imports the workbook (all months are replaced), or anyone with engineer access enters a month by hand. The portal keeps it in the `Portal_MaxLoading` tab.
- A month's peak is the row with the highest amps, as in the MSETCL all-time sheet. A financial year runs April to March.
- Loading on the rating: an ICT on MVA = √(MW² + MVAr²) against 501 MVA; a line on amps against 1600 A (400 kV) or 737 A (220 kV).
- Average from the energy audit: the element's energy in both directions over the month's audit days ÷ their hours (a line can reverse). As % of rating: ICT MW ÷ (0.98 × 501); line MW → A = MW × 1000 ÷ (√3 × kV × 0.98), then against its rating.
- Load factor = month average MW ÷ month maximum MW.
- Checks, for each element and month:
  - not entered, though the energy audit has more than 20 days of the month (warn);
  - amps, kV and MVA disagree by more than 8 % (1.732 × kV × A against MW and MVAr): a typing error (warn);
  - the date is not in the month (warn);
  - loading above 100 % (bad) or above 80 % (warn);
  - the energy audit's average is above the maximum MW (bad: one of the two is wrong);
  - load factor under 25 % with more than 20 audit days (warn: a spike or a typing error);
  - the register's own average differs from the audit's by more than max(5 MW, 5 %) (warn);
  - the twin circuit's peak differs by more than 20 % (info).
- No value is changed automatically; the checks only point at what to look at.

## 15. Energy flow, day and month

- A day: each register's energy ÷ 24 h × the reading gap.
- A month: the sum of each register's energy over the month's audit days ÷ the sum of their hours. Balances and losses are the month totals.
- On the Energy flow page the daily graph (last 60 days) and the monthly graph (all months) open the tapped day or month in the diagram. The loading table and the yearly trend (12 months of average and maximum loading on the rating) follow the period shown.

## 16. Reports and downloads

- Monthly audit tabs: spare bays and meter information can be hidden; the choice is kept in the browser and applies to the screen, the PDF and the Excel file. Energy readings carry no thousands separators.
- Feeder, bus and ICT monthly report: one element, or several together (all ICTs; all 400 kV side = 400 kV bus and lines; all 220 kV side = 220 kV bus and feeders; all elements). Several together start with a summary page, then each element's pages one after another; the Excel file has a summary sheet and two sheets per element. An ICT or a line gets a fourth page: loading on the rating, the month's maximum, and 12 months of both.
- Energy flow and loading: the day's flow, the month's average flow, the loading table (day, month average, month maximum, load factor, all-time maximum) and a 12-month trend for every ICT and line.

## 17. Graphs, names and tables

- **Curves, not bars.** Time series (daily, monthly, yearly) are drawn as smooth curves with a dot at each value, on screen and in the PDFs. A dot takes the colour of its meaning (amber above 80 % of rating; green, grey or red for loss). Comparisons between elements stay as horizontal bars.
- **Values on the graph.** Each point carries its value when every label fits beside its neighbours; otherwise none are written and the tooltip gives them. Where two curves meet, the upper value goes above and the lower below.
- **Average / Maximum switch.** One preference for the whole portal (kept in the browser). It hides or shows the average loading (from the energy audit) and the maximum loading (from the register) on the Energy flow page (table columns and trend), the report card, the Maximum loading pages, and in the downloads: the flow and loading report, the element report's loading page, the Maximum loading report, and their Excel files. At least one stays on; the load factor needs both.
- **Full bay names** everywhere, e.g. "400 kV Girawali–Karjat Ckt-1", "220 kV Karjat–Bhose (Belwandi)", "501 MVA 400/220 kV ICT-1". In the flow diagrams a name that does not fit goes on two lines. Excel sheet names are cut to 31 characters without the characters Excel forbids.
- **Tables** have a line between columns. Inside a scrolling table, numbers and headings do not wrap; text wraps only when a table has no room otherwise.

## 18. Original data and changes kept in the browser

- **Original data (on by default).** The portal asks the data service for the readings as they were before the portal's corrections. The service reads every row that the untouched copy of `Form Responses 2` holds (Script property `ORIGINAL_SHEET`, or the first tab named "FR2 backup …") and takes newer days from the live tab. The copy is only read.
- **Keep changes in this browser (on by default).** Saves, interruptions, flags, settings, the outage plan and maximum loading are kept on this device and laid over the sheet's data each time it loads; the Google Sheet is not written. User accounts cannot be changed in this mode. The top bar shows "Original data · this device (n)", n being the changes kept here.
- Admin → "What the portal shows and where changes go" turns either off, or discards the changes on this device. Turning off "keep in this browser" asks first, and the kept changes are not sent to the sheet.

## 19. Overview page: monthly and daily

- The overview opens on the **month** (the latest month with readings). A bar at the top switches between **Monthly** and **Daily**, steps to the earlier or later month/day (‹ ›), and jumps back to the latest.
- The period shows only as its name ("December 2026", "17-Dec-2026 · Thursday"). Tapping **change** opens the picker: in daily mode two calendar months (‹ › go to older months); in monthly mode a year of months, each coloured by its substation loss (‹ › go to other years).
- **Monthly view**: month losses (substation, buses, ICT) with 12-month sparklines, the month's balance, the assistant's notes for the month (loss against usual and the month before, days over 2 %, missing days, highest maximum and busiest average element, maximum-loading checks), the days of the month coloured by loss (tap to open the day), the energy flow averaged over the month, a 12-month trend (tap a month), the loading table of ICTs and lines (average from the energy audit, maximum from the register, load factor, all-time maximum, with the Average / Maximum switch), bay loading against the month before, ICT average and maximum loading, and the twin circuits.
- **Daily view** as before, with "<month> so far" beside the day's notes and the month's maximum on each ICT.
- On phones the bottom bar is Home, Enter, Reports, Downloads, More; Energy flow is under More.

## 20. Graph axis in thirds

- Every portal graph and sparkline starts its axis at zero and cuts it in thirds of the normal value (the median size of the values shown): ⅓, ⅔, the normal value, then a third more, and so on, ending one third above the highest value (at least ⅓ above normal). A steady reading draws as a steady line near the normal mark; a change shows by how many thirds it moves. Below zero the same thirds run downwards. Far outliers are clipped and marked with an arrow.
- "Zoom" on each graph switches to the old fitted axis for close inspection; the choice is kept in the browser. Downloaded PDFs already start at zero.

## 21. The "usual" loss

- The usual loss of the substation, each bus and the ICTs is the **all-time average**, energy-weighted: all loss MU ÷ all energy in, over every entered day whose balance is believable (loss under 5 % either way). ICT: HV energy in against LV energy out. It is worked out again whenever readings change, and is used wherever "usual" appears (loss meter, KPI tiles, trend reference lines, checks, suggested corrections, report tables).
- The Admin settings for average loss are used only before there are any readings.

## 22. Maximum loading checks

- Loading is written as **Amp / MW / % of rating** (e.g. `611A / 393 MW / 81%`). ICTs: % on MVA (from MW and MVAr) against 501 MVA; 400 kV lines on amps against 1600 A; 220 kV lines against 737 A.
- Voltage outside 340–450 kV (400 kV) or 180–250 kV (220 kV) is a typing error; the likely value is suggested (e.g. 994 → 394).
- Amp is checked against MW, MVAr and kV: expected A = √(MW² + MVAr²) × 1000 ÷ (√3 × kV). Over 10 % apart: look at it; over 25 %: correct it.
- Parallel twins (ICT-1/ICT-2, Girawali, Lonikand, Jeur) share load almost equally; ICTs more than 5 % apart, lines more than 15 %, are flagged. On the register the ICTs stay within about 2 %.
- N-1: the sum of a pair's maxima on one element's rating. It is an upper bound unless both maxima are at the same date and hour.
- Nothing is changed automatically; checks only point.
- The Demo's register is synthetic. An imported workbook in the Demo stays in that browser only (localStorage).

## 23. Reports, downloads and print

- Reports has three sections, linked at the top of each: Report cards, Monthly energy audit, Maximum loading.
- Report cards plot load only (no loss line); the loss stays in the meter, the KPI and the daily table. Below the chosen element, every other element follows, closed; it opens on a tap (or "Open all").
- A maximum is written Amp / MW / % loading.
- Downloads: Daily, element monthly, energy flow, and Maximum loading. The PDF is a picture of each preview page at A4, so it matches the screen exactly. The Excel file is built from the same pages: one sheet per page, same headings, figures, tables, fills and merged headers, and each graph placed as the same picture.
- Print (report card): the page as shown, including opened elements, as an A4 portrait PDF, cut between blocks, never through a card or a row. It opens in a new tab to print, or is saved when the browser blocks the tab.

## 24. Page exports and the main sheet

- Every report page (report cards, one card, maximum loading month / all-time / one element) has **PDF** and **Excel** buttons next to the month picker. The PDF is the page drawn as shown, A4 portrait, cut between blocks. The Excel file is one sheet: the page title, its tables as real cells (numbers stay numbers) and its cards and graphs as pictures, in the page's order. Buttons, tabs and month pickers are left out of both.
- The monthly audit keeps its own buttons: Excel (the workbook with live formulas), PDF of all tabs, and PDF of this tab. Downloads keep PDF and Excel for each report.
- Spare bays and the meter-info column are hidden by default in the monthly audit, on screen and in its exports; the toggles bring them back.
- Main sheet: a dark outer frame, ruled section bands (400 kV bays, ICT HV side, 220 kV bays) and soft alternate shading of bay rows; import and export regions keep their outlines, and the other inner lines stay dotted.

## 25. Values on graphs, Monthly Overview, fonts and tables

- **Values: Yes / No** in the header of every page (and Downloads) writes the value at each point of every graph, on screen and in the PDF / Excel files, or none. Text stays level: where points are close, values take turns above and below the line.
- Monthly Overview tab: Oswald throughout; the daily-load bars and the section bars carry their values. The substation-loss line in "Daily average load" starts hidden; **Substation loss line** brings it back (the title follows).
- Text in the pages is at least 15 px (graph axes 12.5 px), the size of the monthly audit page.
- Portal tables: a frame, a solid line under the header, after the name column and where the kind of row changes (substation, buses, ICTs, 400 kV, 220 kV, group and total rows); dotted lines within a kind.
- Sign-in: the Apps Script link is read from Supabase (table `kea_config`), so people sign in with name and PIN; Remember me keeps them signed in for 30 days.

## 26. Readability and layout pass

- Loading fills (ICT gauges, line bars, report-card bars) shade green → yellow → red with the fill; the colour at the bar's end matches its percentage.
- Secondary (muted) text is darker and shown in italic, never in a light weight.
- The maximum row in each element table is highlighted across the full row.
- The maximum loading page uses the same text size as the monthly audit page or larger (17–18 px); side cards are compact.
- Report cards: each section is one ruled list, one row per element (average MW, loading bar, loss/flow, energy in/out, last-60-day trend).
- Enter readings: each group is one panel; each bay is one row with its Import and Export fields side by side. Flags, IDs and the save flow are unchanged.

## 27. Severity colours

Issues and their severity use green → yellow → orange everywhere: green within the band, yellow for watch (for loss 1–2 %, loading 60–80 %), orange for out of band or overloaded. Loading bars and ICT gauges shade continuously from green through yellow to orange. Downloads use the same scale.

## 28. Reports hub and Maximum loading (analyst view)

**Reports hub** (`assets/js/rhub.js`, opened from Report cards):
- A hero sentence written from the month's figures: energy in and out, the substation loss and its band, the average load against the month before, the element worked hardest on average and the one with the highest maximum.
- Energy in and out are compared with the month before **per day entered**, so a part month does not look like a fall.
- Four insight cards: highest loss (buses and ICTs), most loaded on average, highest maximum (from the maximum loading register), and biggest change. The biggest change uses each bay's **median** daily MW, so one odd day does not decide it.
- Loss health: each balance on a 0–3 % scale with the green / yellow / orange bands and a tick for the month before; below it, the substation loss for the last 12 months.
- Loading league: every element ranked by its average on rating, with a mark at its maximum.
- Energy mix: the share of each incoming and outgoing circuit, and the ICT-1 / ICT-2 split.
- The element tiles follow, with filter chips by group.

**Maximum loading, Month view**:
- A hero sentence and five figures: highest loading, ICT N-1, elements above 80 %, average load factor, checks. The ring shows the ICT N-1 loading (both ICT maxima on one ICT).
- "If one of a pair trips": the sum of both maxima on one circuit's rating, for each parallel pair, on a 0–150 % scale with a line at 100 %. It is an upper bound when the two maxima are at different times.
- "Biggest moves": the five largest changes in loading against the month before, in % points.
- "Headroom of every ICT and line": ranked by the month's maximum, on a 0–120 % scale with bands under 60, 60–80 and over 80 %. The dot is the energy audit average on the same scale (load factor × maximum loading), the thin tick the month before, the diamond the all-time maximum.
- The 12-month heat map, the details table and the checks are unchanged. Nothing is changed automatically.

## 29. Phones and tablets

Every page is planned for phones first (up to 860 px wide), with extra rules for small phones (up to 400 px) and phones held sideways. The rules are at the end of `assets/css/v3.css` under "Mobile plan".
- **Touch:** every button, link, tab and field is at least 44 px tall. Fields use 16 px text, so the phone does not zoom in when you type.
- **Text:** nothing on screen is under 15 px. Document previews keep their paper size.
- **Header:** the title takes the first line. Ask and Values sit at the top right; the page's own actions wrap below.
- **Sections:** the Reports areas (Report cards, Monthly audit, Maximum loading) and the Maximum loading tabs are one row of pills that scrolls sideways.
- **Tables and diagrams:** a wide table scrolls sideways with a shadow at the edge that has more, and its first column stays in view.
- **Enter readings:** the import and export of a bay sit side by side; a reading with a message takes the full width.
- **Interruptions and Outage planning:** the bay name gets its own line, or stays in view while the days scroll.
- **Graphs:** values on a narrow graph are spaced so they do not overlap; the others are in the tooltip.
- **Previews (Downloads, Maximum loading report):** the page is shrunk to fit. "Show at full size to read" shows it at A4 size to scroll, and one more tap fits it again.
- **Tablets (761–1180 px):** the hub figures sit two by two, and the Maximum loading panels stack.

## 30. Dates not entered
The count starts where the readings become daily. Opening readings at the start of the sheet that are more than 15 days apart (month-end readings such as 31-Jul and 31-Aug before daily entry began on 1-Sep) do not make the days between them "not entered". After that, every calendar day up to yesterday without a row in Form Responses 2 is listed.
