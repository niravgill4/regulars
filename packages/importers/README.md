# Importers

Reads POS exports and the owner's own log into stops. No database or network: the API
(`apps/api/src/routes/imports.ts`) does the matching and saving.

- `readExport` turns a CSV into sales (one row each) or logged stops, with every row it could not use.
- `groupStops` puts them at locations and makes one stop per place and day.
- `src/presets/` has one file per system. A preset only guesses columns; the owner can change every guess.

## Rules

- One stop per location and day. Two names in a file that point at the same location are added together.
- A sale before 4 a.m. belongs to the evening before.
- Orders are distinct order ids, or rows when there is no id. Refunds come off the day's sales.
- Sales are whatever the export's main sales column holds. Square and Toast leave out tax and tips.
  Clover and SumUp include tax.
- When no date in a file shows whether day or month comes first, the preview says so and asks.
- A day's identity comes from its rows, so sending the same file again adds nothing, even if the
  owner picks different places.

## How sure the column names are

| System | Source |
|---|---|
| Toast | Toast's published field list for OrderDetails.csv |
| Square, Clover, SumUp | **Written from memory. Not yet checked against a real export.** |

All the fixtures in `test/fixtures/` are invented. The first real file from a beta owner is the real test.
