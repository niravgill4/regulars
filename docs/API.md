# API

JSON over http://127.0.0.1:4000 locally, and under `/api` at the web app's own address when hosted (`HOSTING.md`). Types: `packages/contracts/src/index.ts`.

Every `/api` route needs a signed-in owner, apart from the three marked open below. Without a session the answer is 401 `unauthorized`.

## Sign-in

| Method and path | Send | Success | Errors |
|---|---|---|---|
| POST `/api/auth/link` (open) | `{ "email" }` | 202 `{ "sent": true }`, the same for new and known addresses | 400 `invalid_request` (`fields.email`), 429 `too_many_requests`, 503 `email_failed` |
| POST `/api/auth/verify` (open) | `{ "token" }` | 200 `{ "owner": { "id", "email" } }` and the session cookie | 400 `invalid_link` (expired, used or unknown) |
| GET `/api/auth/session` | | 200 `{ "owner": { "id", "email" } }` | 401 |
| POST `/api/auth/sign-out` (open) | `{}` | 204, this device is signed out | |

- The emailed link is `APP_URL/sign-in/verify#token=…` (`APP_URL` defaults to `http://localhost:3000`).
- A link works once and lasts 15 minutes. Using one cancels the others sent to that address. At most 5 are sent to one address in 15 minutes.
- The account is made the first time a link is used. One email address is one account.
- The session is a cookie (`regulars_session`, HttpOnly, SameSite=Lax) that lasts 90 days.

### What the web app has to do
- Call the API from the app's own origin, with `/api/*` rewritten to `http://127.0.0.1:4000`. Then the browser stores and sends the cookie by itself.
- Serve `/sign-in/verify`. Read the token from the part after `#`, and POST it when the owner presses a "Sign in" button. Do not POST on page load: mail scanners open links, and someone could send a link that signs a person into the wrong account.
- On 401 from any call, show sign-in and keep the offline queue. Store the owner `id` with each queued item, and resend it only when that same owner is signed in. Otherwise one person's records could be created in another's account on a shared phone.

### Sign-in on your computer
No email is sent. The API prints each message, with its link, in its console and saves it in `apps/api/data/outbox/`.

## Records

An owner sees only their own vendors and what is under them. Another owner's vendor answers 404 `not_found`, the same as one that does not exist.

| Method and path | Does |
|---|---|
| GET, POST `/api/vendors` | List, create |
| GET, PATCH, DELETE `/api/vendors/:vendorId` | Delete removes everything under the vendor |
| GET, POST `…/:vendorId/trucks`, `…/locations`, `…/stops` | List, create |
| GET, PATCH, DELETE `…/trucks/:id`, `…/locations/:id`, `…/stops/:id` | One record |
| GET `/health` | Is it up (no session needed) |

A location with `area_only` true keeps no `address`, and `lat` and `lng` are rounded to 0.01 degrees, on create and on
change. The reply shows what was kept.

Deleting a vendor that is not yours answers 204 and deletes nothing.

Stop list filters: `location_id`, `truck_id`, `from`, `to`, `limit` (default 200), `offset`. Newest first.

## What-ifs and the model (Phase 5)

Types: `packages/contracts/src/scenarios.ts`. All paths below start with `/api/vendors/:vendorId`.

| Method and path | Send | Success | Does |
|---|---|---|---|
| GET `/model` | | 200 `ModelStatus` | What the model knows now, and regulars measured from card codes. Starts nothing |
| POST `/model/refresh` | `{ "id" }` | 202 `Run`, or 200 when already up to date | Calibrate on the current stops, in the background |
| GET `/schedule` | | 200 `Schedule` | The weekly pattern forecasts carry forward. The builder starts from this |
| POST `/scenarios/preview` | `{ "changes" }` | 200 `ScenarioPreview` | Checks the changes and puts them in plain words. Saves nothing |
| GET `/scenarios` | | 200 `ScenarioList` | Newest first |
| POST `/scenarios` | `{ "id", "name", "changes" }` | 201 `Scenario` | Save a draft |
| GET `/scenarios/:id` | | 200 `Scenario` | **Poll this while a run is going** |
| PATCH `/scenarios/:id` | `{ "name"?, "changes"? }` | 200 `Scenario` | New changes make it a draft again and drop the old result |
| DELETE `/scenarios/:id` | | 204 | Also removes its results and runs |
| POST `/scenarios/:id/duplicate` | `{ "id", "name"? }` | 201 `Scenario` | A draft copy |
| POST `/scenarios/:id/run` | `{ "id" }` | 202 `Run` | Queue a simulation |
| GET `/scenarios/:id/result` | | 200 `Result` | The latest result. 404 before the first run finishes |

`ModelStatus.run` reports a failed fit only until the stops change. Then there is something new to try, so call refresh.
One run works at a time for each business, so a second one waits as `queued`.

### Changes

`changes` holds 1 to 40 of these. `weekday` is `Mon` to `Sun`. Times are `HH:MM`.

| `type` | Fields |
|---|---|
| `move_stop` | `from_location`, `to_location`, `weekday` |
| `add_stop` | `location_id`, `weekday`, `start`, `end` |
| `drop_stop` | `location_id`, `weekday` |
| `change_hours` | `location_id`, `weekday`, `start`, `end` |
| `change_prices` | `percent` (10 is 10% up), at most one |
| `skip_weather_days` | `threshold_mm`, at most one |

The stop changes also take an optional `truck_id`, only needed with more than one truck.
`change_menu` and per-item prices from 3.1 are refused: the records hold no menu, so nothing could be forecast.

A change that does not fit the current schedule (dropping a stop that isn't there, two stops at once) is
400 `invalid_request` with `fields["changes.0"]`, numbered by position.

### Running

1. `POST …/run` with a new UUID. Sending the same id again returns the same run, so it is safe to resend.
   While a run is queued or running, another call returns that run.
2. Poll `GET /scenarios/:id` every second or two. Show `run.message` as the status line. The owner can leave
   the page: the run carries on. There are no push notifications.
3. `status: "done"`: fetch `/result`. `status: "failed"`: show `run.error.message` and offer to run again,
   with a new id.

| Error | When |
|---|---|
| 409 `not_enough_data` | Still learning. `error.missing` has the weeks and stops needed |
| 409 `busy` | PATCH of `changes` while it is running |
| 429 `daily_limit` | 20 runs per account in 24 hours |
| 409 `id_conflict` | An `id` already used for something else |
| 503 `engine_unavailable` | The forecast engine could not be started |

### Showing results

- Ranges are `{ p10, p50, p90 }`. Show the range, with `p50` as "most likely". Never show `p50` alone.
- `null` means not available (no order counts, or only one location). It does not mean zero.
- `delta` is what changes against today's schedule, per average week. Money is cents.
- There are no customer groups. `regulars_estimate` is one rough figure and must be labelled a guess.
- When `card_regulars` is `ok`, show it in place of that guess. See "Regulars from card codes".
- Show `calibration`, `confidence.reasons`, `assumptions` and `disclaimer` on every result.
- `stale_message`, when set, is the banner of 6.3.

### Chart figures

All money is cents. They come from the same simulations as the ranges. Both fields can be `null`: show no chart, not zeros.

**`ModelStatus.weekly_sales`** (type `WeeklySales`): `{ past, next }`, each week as `{ week, p10, p50, p90 }`; `week` is a Monday, `YYYY-MM-DD`.

- `past` adds `actual_cents`. These are the backtest weeks behind `mape_revenue` and `coverage_p10_p90`: counting `actual_cents` from `p10` to `p90` gives `coverage_p10_p90` × the number of weeks.
- A past week is 7 days ending on the weekday of the last stop fitted, named by the Monday inside it. It runs Monday to Sunday only when that stop was on a Sunday.
- There are `holdout_weeks` of them, less any week where a stop has no sales figure (those are not scored either). Empty without a backtest.
- Past ranges are as scored, never widened. So with `ranges_widened` they are narrower than `next` and the forecasts.
- `next` is the 12 calendar weeks, Monday to Sunday, from the first Monday that is today or later, if the current schedule carries on. Widened like the forecasts. Fewer than 12 only if nothing has been logged for about a year.
- `null`: no calibration, no sales figures, or a calibration made before this field was added. Such a calibration reads as `up_to_date: false`, so the next refresh replaces it.

**`Result.better_share`**: share (0 to 1) of paired simulations where average weekly sales with the change beat today's schedule. Ties count half. It uses the same differences as `delta.revenue_cents`, widened the same way.

**`Result.weekly_distribution`**: `{ bin_cents, start_cents, baseline, scenario }`. A histogram of one typical week's sales over every simulation and week, the same draws as `weekly.revenue_cents`. Bin `i` runs from `start_cents + i × bin_cents` up to the next. 24 to 40 bins of a round width, the same for both; each array is a share that sums to 1 within rounding.

Both `Result` fields are `null` without sales figures, and on results made before they were added (run the scenario again to get them).

### Regulars from card codes

`ModelStatus.card_regulars` (type `CardRegulars`). It covers the 8 weeks from `from` to `to`, ending at the latest stop.

- `null`: no card visits are kept. Show `regulars_estimate` as before.
- `{ "status": "not_enough", "reason" }`: codes are kept but can't support a figure. `reason` is written for the owner. Keep showing `regulars_estimate`.
- `{ "status": "ok", … }`: the fields below. Ranges are `{ p10, p50, p90 }`.

| Field | What it is |
|---|---|
| `all_customers` | Regulars among all customers. Wide, because people who pay another way can't be seen. `null` when under 1 in 5 sales carries a code |
| `paying_by_card` | Regulars among people whose card has a code. The better measured figure |
| `repeat_visit_share` | Share of card visits (0 to 1) by someone who had already come in these weeks |
| `visits_per_4_weeks` | How often each card-paying regular comes. `null` when there are very few |
| `change` | Card-paying regulars against the 8 weeks before (`-0.1` is 10% fewer). `null` without 16 weeks of codes |
| `card_share` | Share of orders carrying a code (0 to 1). `null` without order counts |
| `stops`, `stops_with_cards`, `card_sales` | What the figures rest on |
| `assumptions` | Show these with the figures |

A regular here came on 3 or more different days in the 8 weeks. `regulars_estimate` counts everyone behind the orders, so don't compare the two or show one as a change from the other. If `all_customers` is `null`, label `paying_by_card` as card payers only.

## The account: stored data, export, delete, privacy (Phase 7)

Types: `packages/contracts/src/account.ts`. These act on the signed-in account, which is every business (vendor) it has.
The signed-in email address is also at GET `/api/auth/session`.

| Method and path | Send | Success | Does |
|---|---|---|---|
| GET `/api/account/data` | | 200 `AccountData` | Counts of what is stored, for the delete confirmation |
| GET `/api/account/export` | | 200 `application/zip` | Downloads everything as CSV files |
| POST `/api/account/delete` | `{ "confirm": true }` | 204 | Deletes everything, the account included, and signs out every device |
| GET `/api/account/privacy` | | 200 `PrivacySettings` | |
| PATCH `/api/account/privacy` | `{ "weather_lookup"?, "ai_summaries"? }` | 200 `PrivacySettings` | Both are on until turned off |

### Export
One zip, `regulars-export-YYYY-MM-DD.zip` (the name is in `Content-Disposition`), with a `README.txt` that says what
each file holds. `stops.csv` uses the column names of the importer's own-log sheet, so it can be imported again.
A link (`<a href="/api/account/export" download>`) is enough while signed in. Signed out, the answer is the usual
401 as JSON. Changes still waiting on a device are not in it.

### Delete
Without `"confirm": true` the answer is 400 `invalid_request` (`fields.confirm`) and nothing is deleted.
The answer clears the session cookie. The web app must then clear what it keeps on the device, unsent changes
included, and show the welcome page. Database backups can hold the data for a while after: say it is gone from
backups within 30 days (`PRIVACY.md`). The same address can sign in again and starts empty.

### Privacy settings
- `weather_lookup` off: new and changed stops are not sent to the weather service. Weather typed in still saves.
- `ai_summaries` off: results get the template summary. `ai_summaries_configured` is false when there is no
  language model anyway.
- Card codes stay a choice made at each import (`save_cards`), and are shown and deleted at `/card-visits`.

## Rules the web app can rely on
- The client picks every `id` (a UUID). Sending the same create again returns 200 and changes nothing, so an offline queue can resend. The same id with other content, or from another owner, is 409 `id_conflict`.
- A second stop for the same truck, location, date and start is 409 `duplicate_stop`, with `existing_id`.
- Undo a delete by sending the original create again.
- A truck or location with stops cannot be deleted (409 `in_use`). PATCH `active: false` to archive it.
- Errors are `{ "error": { "code", "message", "fields"? } }`. `message` and `fields` are written to be shown to the owner.
- Stop times default to the location's typical hours.
- Weather fills from the service hours when the location has coordinates. It stays empty if the service is slow or down, and is not retried until the stop's date, place or times change. Weather the owner sends is kept and marked `manual`.

## Imports

Both take the same body and need the vendor to be the owner's.

| Method and path | Does |
|---|---|
| POST `/api/vendors/:vendorId/imports/preview` | Reads the file and says what would happen. Stores nothing |
| POST `/api/vendors/:vendorId/imports/commit` | The same, then stores the new stops. Adds `created` |

Body: `content` (the file as text, up to 15 million characters), and optionally `format`, `kind`,
`columns`, `date_order`, `truck_id`, `places`, `days`. Types: `ImportRequest`, `ImportPreview`.

- Call preview again each time the owner changes a choice. Commit plans from scratch the same way.
- `days` and `places` with no choice are left out of the commit and counted in `stops.needs_location`.
- `missing` not empty: nothing can be imported until those columns are chosen. Commit answers 400 `fields.columns`.
- With more than one active truck, `truck_id` is required (400 `fields.truck_id`).
- A file that is not a usable CSV is 400 `fields.content`.
- A stop already logged for that truck, place and day is never changed. Other totals count as `different`.
- Weather for new stops is filled after the answer is sent. It stays empty if the service fails.

### Card codes

Off unless a commit sends `save_cards: true`. `preview.cards` says how many card sales a commit would keep.

| Method and path | Does |
|---|---|
| GET `/api/vendors/:vendorId/card-visits` | What is kept (`CardData`): counts, date range and the five newest rows |
| DELETE `/api/vendors/:vendorId/card-visits` | Deletes all of it. Stops stay |

Importing the same file again with `save_cards: true` adds the codes for stops already logged.
