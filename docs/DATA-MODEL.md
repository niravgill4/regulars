# Data model

Source of truth: `apps/api/src/db/schema.ts`. Money is integer cents. Dates are `YYYY-MM-DD` and times `HH:MM` in the vendor's timezone; each stop also stores the UTC offset.

| Table | Holds | API in Phase 1 |
|---|---|---|
| owners, sign_in_links, sessions | Accounts, privacy settings and sign-in. Tokens are stored as hashes | `/api/auth`, `/api/account` |
| vendors, trucks, locations, stops | The owner's records | Yes |
| visits | Optional card codes (see DECISIONS.md) | Written by imports, read and deleted at `/card-visits` |
| calibration_records, scenarios, results | Model output and what-ifs | `/model`, `/scenarios` |
| jobs | Background simulations and calibrations | Shown as `run` |
| run_log | Runs asked for, per account, for the daily limit | No |
| regulars | Nothing fills it: there are no customer groups | No |
| weather_cache | Hourly weather per rounded place and day | Internal |

Choices beyond the build prompt:
- `vendors.owner_id` ties a vendor to one account. It is empty only on rows made before sign-in, which nobody can see.
- `stops.vendor_id`, with composite keys, so a stop cannot use another vendor's truck or location.
- One stop per truck, location, date and start time.
- `locations.area_only` for owners who give a general area (Part 9.3). The API then keeps no address and rounds the
  point to 0.01 degrees.
- `results.input_snapshot`, `seed`, `draws`, `calibration_records.seed` and `calibration_records.history` (the stops the fit used) so runs can be repeated (10.3).
- A result takes the id of the job that made it, so a job run twice makes one result.
- `results.by_segment` stays empty.
- `regulars.segment` also allows `all_regulars`, for the single-group fit (5.5).
- `end_time` earlier than `start_time` means the stop ran past midnight.

## Notes for the engine phases
- There is no price history table, so price sensitivity cannot be learned from the data yet. Fixtures hold prices flat.
- Daily order totals alone may not separate group size from visit chance. Expect the "recover known parameters" test (10.4) to hold for predictions and some parameters, not all of them. Set tolerances with that in mind.
- `calibration_records.engine_output` holds what the engine returned, including the fitted parameter draws.
- What daily totals can and cannot identify is in `FORECAST.md`.
