
## 31. Older register (MWh Data)
The data service also reads the tab "MWh Data" (read only): column A dates from row 5, then the 48 registers and the MSEDCL meter in the form's column order. Every date that Form Responses 2 does not have is added (imported history from 2022 and readings typed there before the form began). These days are read only in the portal; correct them in MWh Data or its source. From the form's start that tab only mirrors the form, so nothing is counted twice. "Dates not entered" starts at the form's first date.

## 32. Original copy
A row of the "FR2 backup" copy is used only when it holds the same date as the live row in that place, so stray cells at the end of the copy never hide newer live rows.

## 33. Typing-error suggestions
A one-key slip is offered when it lies within 6 % of the day's MU of the best estimate and keeps the register between the day before and the day after.

Checked against the sheet's MUs tab (1-5 Aug 2025, 12-18 Dec 2026): substation loss and every bay MU agree exactly. The sheet counts a blank reading as 0 (e.g. TBC on 1-Aug-2025 gives -0.129 MU); the portal leaves blank readings out.
