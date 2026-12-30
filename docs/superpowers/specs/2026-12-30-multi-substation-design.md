# Many substations, uploads, line losses and divisions – design

Status: **replaced.** This work moved to a separate portal: repo `merastoragedata/Personal`, folder `substations/`, `docs/DESIGN.md`. This portal stays for Karjat only.

## 1. Purpose
Any substation can use this portal for its energy audit. The admin creates it, its own staff upload old data and enter new readings, and losses are seen for substations, connecting lines and divisions.

**Must not happen**
- Karjat's losses, reports or Google Sheet sync change in any way.
- A stored reading is overwritten without someone choosing it.
- A user sees a substation, page or report the admin has not allowed.
- A loss is shown as real when a reading behind it is missing.

**Not included:** Google Sheet sync for new substations (database and Excel only), and automatic meter reading.

## 2. Approaches considered
| | For | Against |
|---|---|---|
| **1. Extend this portal (chosen)** | One site and login; line losses and divisions work directly | Karjat must be re-tested at every step |
| 2. A copy per substation | Quick start | No shared line losses or divisions; every fix repeated |
| 3. New portal, Karjat moved later | Karjat untouched at first | Two portals to maintain; most screens built twice |

## 3. Substation setup (admin)
Steps, saved as a draft until **Activate**. The same information can be filled in an Excel sheet and uploaded.

1. **Substation:** name, short name, division, daily reading time, first date of data.
2. **Voltage levels:** any of 765, 400, 220, 132, 110, 100, 66, 33, 22, 11 kV.
3. **Bus arrangement for each level:**
   - one and a half breaker
   - two main and one transfer
   - two main
   - one main and one transfer
   - single bus
   - double bus, double breaker
   - ring (mesh)

   Sectionaliser: yes or no **for each bus**. The arrangement suggests its tie, coupler, transfer and sectionaliser bays; the admin can add or remove any.
4. **Bays:** number for each level, then for each bay: number, name, short name for phones, type (line, ICT, PTR, tie, coupler, TBC, sectionaliser, reactor or capacitor, station transformer, spare), date commissioned.
   - **Count in losses:** on for lines, ICTs and PTRs; off for tie, coupler, TBC and sectionaliser.
   - **Show average load:** can be on for any bay with a meter.
5. **ICTs and PTRs, asked separately:** number of each, MVA, voltages, HV bay, LV bay, and tertiary bay if loaded. Their bays are added to the right bus.
6. **Meters:** for each metered bay, unit (kWh or MWh), multiplying factor, number of digits, import and export direction. Meter changes are kept with the date, last old reading and first new reading.
7. **Parallel equipment:** lines, ICTs or PTRs that run in parallel, to compare their readings.
8. **Station supply:** import and export meters, and whether that energy is already measured by another bay.
9. **Limits:** loss % for the substation, each bus and each transformer; line ampere ratings.
10. **Review:** diagram, list of what is counted where, and what is missing.

A later change to the layout takes effect from a date, so older months keep their own layout **(my call)**.

## 4. Calculations
- **MWh** = (reading difference × multiplying factor), ÷ 1000 when the meter is in kWh. A register that passes its last digit is handled from the number of digits.
- **Substation loss** = import − export over all counted bays except transformers.
- **Bus loss, each level** = import − export over the counted bays of that level and the transformer bays on it.
- **ICT or PTR loss** = energy in − energy out over HV, LV and tertiary.
- **Bus arrangement does not change these formulas.** It decides which bays exist, the diagram and the checks.
- **Station supply** is shown on its own, and is not counted twice where another bay already measures it.
- A total is shown only when every counted meter has a reading; otherwise it names the missing one.

### Bay on TBC
Each bay has a usual setting, and it can be changed for one day:

| Setting | Counted | TBC meter used for |
|---|---|---|
| Own meter also measures | Own meter only | Check against the own meter |
| Own CT bypassed | Own meter + TBC meter for that day | The energy during the transfer |

- When the CT is bypassed the own meter stands still during the transfer, so adding both gives the whole day once.
- If the own meter moves by nearly the same amount as the TBC meter, the portal asks which setting is right. If the own meter stands still and TBC moves, it suggests "bypassed".
- If two bays used TBC on one day, or TBC also works as bus coupler, TBC readings at the start and end of the transfer are asked for **(my call)**.

### Checks
The present checks are kept: reading below the last one, sudden jump, parallel equipment, transformer HV against LV, and bus balance. They use the stored layout instead of Karjat's fixed list. MW and MVAr are taken as one value, the MVA, with 5 %.

## 5. Download and Upload page
The Downloads page is renamed **Download and Upload**, with two sections. Downloads stay as they are.

**Upload**
1. Choose the substation, period, and **meter readings** or **daily MWh**.
2. Download the empty Excel. It has one row for each date, an import and export column for each metered bay, a help sheet, and a hidden mark of the substation and layout.
3. Fill it and upload it. A preview shows new dates, the same as stored, different from stored, and errors with the cell address.
4. Different values are listed old and new. **Nothing is ticked at first.** Errors are never saved.
5. Save. Each upload is kept in a list with the user and time, and can be undone if nothing was changed after it **(my call)**.

- Columns are matched by bay and meter code, so moving a column does no harm.
- A sheet of another substation is refused.
- Blank cells mean "not entered" and never erase a stored value.
- If a date has both readings and daily MWh, readings are used **(my call)**.
- Other sheets by the same method: past maximum loading, interruptions, far-end line readings, and new substation setup.
- For Karjat, uploaded readings also go to its Google Sheet through the present sync.

## 6. Connecting lines (separate page)
- The admin creates a line with its name, voltage, length (optional), responsible division, and its ends. An end is a bay in the portal, or a named substation outside it.
- **T-off lines** have three or more ends.
- **Line loss** = energy sent into the line at all ends − energy taken from it at all ends. It stays right when the flow reverses. Loss % is on the energy sent in.
- Shown: MUs at each end, loss in MU and %, day and month trends, parallel circuits side by side.
- **Missing end:** no loss is shown, and the page names the end.
- **Different reading times:** marked approximate.
- **Small loss:** where it is within the meters' own error, it is not called abnormal.

**Far-end readings typed by the available substation:** optional, as import and export readings with multiplying factor or as MWh, by day or by month, for past and present months. A monthly value gives a monthly loss only; days are not guessed.

**When the other substation's own data arrives:** both are shown with the loss each gives, and the one that fits better is marked. The typed value stays in use until the user accepts the new one. The old value is kept in the history.

**Who sees it:** each substation sees only that line's MUs from the far end, nothing else. The loss counts under the responsible division. If that division or substation is not in the portal, the loss is shown to the available substation with the responsible division's name.

## 7. Divisions
- The admin creates divisions, places substations in them and appoints a division in-charge.
- The division page has total loss, substations and lines ranked by loss, connecting lines to other divisions, and substations with readings pending.
- The admin can also allow selected other divisions or substations.
- A division in-charge views only, and can send a correction request to the substation **(my call)**.

## 8. Users and access
| User | Can do |
|---|---|
| Admin | Everything: substations, divisions, lines, users, permissions, approvals |
| Division in-charge | View own division, and others if allowed |
| Substation editor (one) | Enter, upload and correct own substation's data |
| Substation viewer (one) | View what is allowed |

- **Sign-up:** a person registers with name, password, secret code, substation and role. The admin approves before it works. A place already filled is refused. Karjat's existing users stay as they are.
- **Who entered it:** the editor login may be shared by a shift, so the operator's name is asked on saving and remembered on that device **(my call)**.
- **Pages, reports and downloads:** the admin switches each on or off for a substation, division or single user.
- **The database checks every request** for user, substation and permission. Hiding a page is not the protection.
- **Forgotten password:** the secret code allows a new password. Five wrong tries lock it for 15 minutes. If the code is forgotten, the admin resets the password and the user sets a new code at next sign-in.
- **Admin passwords** cannot be reset with a secret code, only by another admin **(my call)**.
- **New users are separate from the EPM portal (my call).** Otherwise approving someone here would also let them into EPM. Existing users keep their shared login, and changing their password still changes it in both.

## 9. How it is built
- **Layout:** the fixed list in `channels.js` becomes a stored layout for each substation. The engine, entry, reports, diagram and downloads read from it. Karjat's layout is generated from today's list, with the same bay codes and column order.
- **Database:** new tables for substations, layouts, divisions, lines, far-end readings, uploads, access and portal users. Present tables get a substation column, with existing rows set to Karjat. Unique keys then include the substation. The Google Sheet sync functions work on Karjat only.
- **Functions:** every read and save takes the substation and checks access on the server. The tables themselves stay closed to the browser.
- **Reports:** Karjat keeps its exact format. Other substations use the same format with columns made from their layout.
- **Diagram:** drawn from the layout.

## 10. Order of work
Each step is released only after its tests pass.

1. **Stored layout, Karjat only.** Nothing new to see.
2. **Download and Upload** for Karjat.
3. **New substations:** setup, bays, TBC settings, reports.
4. **Users and access:** sign-up, secret code, permissions. **No other substation's user is approved before this step is live.**
5. **Connecting lines,** far-end readings and T-off.
6. **Divisions.**

**Test for every step:** all Karjat losses, checks, reports and downloads are calculated before and after on the same readings, and must be identical. Made-up substations are also tested: a 220/132/33 kV one with PTRs and TBC, a 400 kV one and a half breaker one, and a small single-bus one with a T-off line. The database is changed only after a rehearsal on a copy, with a backup taken first.

## 11. To confirm for Karjat
From its bay list: 400 kV looks like one and a half breaker, and 220 kV two main and one transfer. Still needed: sectionalisers, tie bays, multiplying factors, the usual TBC setting of each feeder, and the responsible division of each line. None of these holds up steps 1 and 2.
