# Features

## In this version

**Overview**
- Red alert for every date not entered. It cannot be hidden; each date links to its entry page.
- Substation, 400 kV bus and 220 kV bus loss, each with a 30-day trend.
- Average loading in MW against the 7-day average.
- ICT-1 and ICT-2 loading as % of 501 MVA.
- Audit assistant: plain-language findings for the day.
- Loss calendar.
- Bay loading table, and a twin-circuit share check for Girawali, Lonikand, ICT and Jeur.
- Upcoming planned outages.

**Enter / edit readings**
- A date that already exists opens with its saved values. You edit them in place; the first row in the form is the one updated.
- Checks on each reading:
  - below the previous reading
  - above the next day's reading
  - idle register moved
  - far above normal
  - stuck
  - twin or same-ICT disagreement, raised from a note to a check when two partners agree
- One-click suggestions. Each shows the loss of its bus and the bay's loading on that day and the next before you apply it. A suggestion that would make a register run backwards is never offered.
- Exact digits first when a suggestion matches a typing slip.
- Per-field revert and re-apply; Use all suggestions, Revert all, Re-apply all.
- Undo / redo (Ctrl+Z, Ctrl+Y). Save with Ctrl+S.
- Live impact panel for the day and the next day: losses, ICT loss, average loading, ICT loading.
- Interruptions per bay. The default is *No interruption*; an outage changes what the checks expect.
- A reading that still looks wrong can be saved with a reason. It goes to Review.
- Operators edit last month and this month. The Editor (engineer) and Admin can edit any date.
- The Editor or Admin chooses which pages viewers see (menu: Viewer pages).

**Other pages**
- **Review:** accept or reject flagged readings; days outside ±1.5 % with the assistant's explanation.
- **Monthly report:** SS & BUS LOSS summary, energy by bay, daily losses. Export to Excel, CSV and PDF (print).
- **Interruptions register:** shows each bay's MW that day against its 7-day average.
- **Outage planning:** request, approve or reject, mark completed.
- **Admin:** users and roles, PIN reset, audit settings, data service URL, change log.
- **Ask (Ctrl+K):** type a date ("10 Dec"), a bay ("Jeur") or "worst days".
- Calm light theme, dark theme, subtle motion that respects *reduce motion*, works on a phone.

## Suggested next

1. **Morning reminder.** At 09:30, if yesterday is not entered, email or WhatsApp the shift in charge.
2. **Daily summary at 10:00.** Losses, loading, missing dates and open flags, by email from Apps Script.
3. **Month sign-off.** Engineer checks, Admin locks the month. A locked month can only be reopened by Admin, with a reason.
4. **Meter master.** Meter serial, CT/PT ratio, multiplying factor, calibration due date, with an alert before calibration falls due.
5. **Meter replacement wizard.** Old meter's final reading and new meter's opening reading on one date, so the audit does not jump.
6. **Outage report.** Availability % per bay per month from the interruptions register, with trippings by relay and repeat trippings.
7. **Outage calendar with conflict check.** Warn when both circuits of a twin pair, or both ICTs, are planned out together.
8. **Panel photo.** Attach a photo of the meter display to a disputed reading (stored in Drive).
9. **Offline entry.** Install the portal on a phone and enter readings without signal; it syncs when back online.
10. **Statutory formats.** Export in the formats SLDC or the circle office asks for.
11. **Load-flow sanity view.** One-line diagram coloured by each bay's MW against its 7-day average.
12. **Learned normal bands.** Per bay and season, so festival and monsoon loading do not raise false alarms.

- **Values to check** (Review page, and a notice on the overview): one query for each reading, maximum or minimum that does not fit, wherever it was entered: the range it must lie in, the likely value, circuits and ICTs that do not agree, and amps against MW, MVAr and kV. Nothing is changed by itself; the admin can mark a value as right, and it is asked again only if the value changes (`assets/js/queries.js`).
