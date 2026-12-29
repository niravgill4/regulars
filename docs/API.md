# API

JSON over http://127.0.0.1:4000. Types: `packages/contracts/src/index.ts`.

| Method and path | Does |
|---|---|
| GET, POST `/api/vendors` | List, create |
| GET, PATCH, DELETE `/api/vendors/:vendorId` | Delete removes everything under the vendor |
| GET, POST `…/:vendorId/trucks`, `…/locations`, `…/stops` | List, create |
| GET, PATCH, DELETE `…/trucks/:id`, `…/locations/:id`, `…/stops/:id` | One record |
| GET `/health` | Is it up |

Stop list filters: `location_id`, `truck_id`, `from`, `to`, `limit` (default 200), `offset`. Newest first.

## Rules the web app can rely on
- The client picks every `id` (a UUID). Sending the same create again returns 200 and changes nothing, so an offline queue can resend. The same id with other content is 409 `id_conflict`.
- A second stop for the same truck, location, date and start is 409 `duplicate_stop`, with `existing_id`.
- Undo a delete by sending the original create again.
- A truck or location with stops cannot be deleted (409 `in_use`). PATCH `active: false` to archive it.
- Errors are `{ "error": { "code", "message", "fields"? } }`. `message` and `fields` are written to be shown to the owner.
- Stop times default to the location's typical hours.
- Weather fills from the service hours when the location has coordinates. It stays empty if the service is slow or down, and is not retried until the stop's date, place or times change. Weather the owner sends is kept and marked `manual`.
