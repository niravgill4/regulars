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

Deleting a vendor that is not yours answers 204 and deletes nothing.

Stop list filters: `location_id`, `truck_id`, `from`, `to`, `limit` (default 200), `offset`. Newest first.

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
