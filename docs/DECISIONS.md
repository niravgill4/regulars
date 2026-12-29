# Decisions

Date: 2026-12-29. "Default" means the owner had not answered when it was applied, so the Part 13 default is in use.

## Part 13 questions
| # | Question | In use | Status |
|---|---|---|---|
| 1 | Hosting and budget | Vercel free plan and Neon free Postgres, owner only (`HOSTING.md`) | Decided 2026-12-29 |
| 2 | Beta owners' POS system | Not needed until Phase 6 | Open |
| 3 | Weather provider | Open-Meteo, no key | Default, see the limit below |
| 4 | LLM for narratives | The OpenAI-compatible settings MiroFish uses | Default |
| 5 | Hosted public version | None. The hosted app is for the owner only | Decided 2026-12-29 |

## Phase 0 decisions
- **Database:** Postgres, with Drizzle and SQL migrations: Neon on the web, PGlite (Postgres inside the process) on your own computer and in tests. It was SQLite until hosting was chosen.
- **API:** Hono on Node, in `apps/api`. Request and response shapes live in `packages/contracts`.
- **Auth:** email magic link, one owner per account. Built in the API, with no auth library: hashed one-time tokens and hashed session tokens in the database. Cookie sessions, 90 days. Endpoints are in `API.md`. The vendor check is in `requireVendor`.
- **Web app storage:** saves go to IndexedDB on the phone first, then to the API in order. What the owner sees is the last server copy with unsent changes on top (`apps/web/lib/records.ts`). A phone holds one account's data at a time, and nothing is sent while another account is signed in.
- **Address search:** OpenStreetMap's Nominatim, called from the browser only when the owner presses "Find it". Its public server is for light use only (https://operations.osmfoundation.org/policies/nominatim/). Choose a provider before many people use it.
- **Phones:** offline opening needs https or localhost, so a phone can't use the app fully until it is hosted.
- **Email:** Resend on the web (`HOSTING.md`). Without `RESEND_API_KEY` nothing is sent and messages are saved to a folder.
- **Who answers:** locally the API listens on 127.0.0.1. It refuses other host names apart from the app's own, and accepts only JSON writes.

## Phase 6 decisions
- **Imports run in the request.** Parsing and saving take seconds even for a large file. Weather is filled after the answer (on Vercel through `waitUntil`); if that is cut off, those stops stay without weather.
- **Large files are sent gzipped,** because Vercel Functions refuse bodies over 4.5 MB. The unpacked size is capped at 40 MB.
- **No import history table,** so no new migration. A stop made from a file gets an id worked out from the file's rows, which is what makes a second import add nothing.
- **A logged stop is never overwritten** by an import.
- **One stop per place and day** from a sales file. Two services at one place on one day are added together.
- **POS order:** generic CSV, then Square, Toast, Clover, SumUp, as the build prompt lists them. Which one the beta owners use is still open.
- **Before anyone but the owner can sign in:** limit how often one owner can import.

## Card codes from imports
Decided by the owner, 2026-12-29: "Rough count now, card data in Phase 6".
- Only when the owner ticks it, per import. Kept per card sale: local time, amount, and a code.
- The code is HMAC-SHA256 of vendor, card type and last 4 digits, with a secret kept outside the database (`CARD_KEY` on the web, `data/card-key` locally). Last-4 digits are only 10,000 values, so a plain salted hash in the same database could be reversed.
- No names, phones, emails or longer card numbers are stored.
- **The count is rough.** Different people can share a card type and last 4 digits, and one person with two cards counts twice.
- Deleting a stop, or the vendor, deletes its codes. Only the card figures of `FORECAST.md` read them.
- A code from a file with no card type starts with `last4:`, because more different cards share it. Codes kept before this was added are not marked and are taken to have a type.
- **A regular, from card codes,** is someone who came on 3 or more different days in 8 weeks. The rough guess counts everyone behind the orders, so the two are different figures and are reported side by side.
- **Card figures are worked out when asked for and never stored,** so deleting card visits removes them at once. They do not change the fit or any forecast.
- Which exports carry the digits: Square ("PAN Suffix") and SumUp are guessed from memory. Toast's order export has none.

## Still open for sign-in
- The weather cache is shared by all owners, so a fast answer can show that someone had a stop near there that day. Fix before anyone but the owner can sign in.
- Deleting the account also resets the daily run limit, so an owner could delete and sign in again to get more runs.
- **Weather:** Open-Meteo. Coordinates are rounded to about 1 km before they are sent. **Its free service is for non-commercial use only** (https://open-meteo.com/en/terms, read 2026-12-29: under 10,000 calls a day, CC BY 4.0). Selling Regulars needs a paid plan or another provider, and the UI needs attribution.
- **Jobs:** a `jobs` table and one worker loop inside the API process (`apps/api/src/jobs/worker.ts`). The engine runs as a separate Python process per call. A job is claimed with a row lock and kept alive with a heartbeat, so a second worker process is safe. On Vercel there is no loop: a queued run is started after the request is answered, and again when the scenario or model is asked about, and the engine is a private Python service (`HOSTING.md`).
- **Summaries:** any OpenAI-compatible API, set with `LLM_API_KEY`, `LLM_MODEL_NAME` and `LLM_BASE_URL` (default `https://api.openai.com/v1`). Without a key, or when a summary uses a number that is not in the result, the template is used. The model gets the worded figures and location names, never stop rows or addresses.
- **Runs:** at most 20 an account in 24 hours (10.2).
- **MiroFish:** separate service, unmodified, pinned as a submodule. See `MIROFISH-CHANGES.md`.

## Phase 7: export, delete and privacy
- **"Delete all data" removes the account too,** email address included. The same address can sign in again and starts empty.
- **Saved weather is cleared whole** on account deletion: its rows name no owner, only places and dates.
- **Export is one zip of CSV files,** built in the request and streamed, because Vercel caps a plain answer at 4.5 MB.
  The zip writer is our own (`lib/zip.ts`), so no new dependency. Model internals and sign-in secrets are left out, and the README in the zip says so.
- **Two privacy switches,** both on until turned off: weather lookups and language-model summaries. Card codes stay a choice made at each import.
- **A new table** must be added to the export (`lib/export.ts`) or to the list of left-out tables in `test/account.test.ts`, which also checks that deletion empties it.

## Decided by the owner, 2026-12-29
- **Sign-in:** build it now, alongside Phase 2.
- **Phase 5:** call the LLM directly for personas and summaries, not through MiroFish. MiroFish's HTTP API has no call that turns aggregated numbers into either. It stays a submodule but is not part of the running app, so no Zep key is needed. Row 4 above still applies: the same OpenAI-compatible settings.
- **Counting regulars:** one rough, wide figure marked as a guess, with no customer groups. Sales imports will also read hashed card digits, to measure repeat visits later (Phase 6).

## Desktop redesign, 2026-12-29
Decided by the owner: a desktop web app first, in the look shown on 2026-12-29 (map, planner, analytics, new logo).

Chosen while building it:
- **Map:** MapLibre GL with OpenFreeMap's vector tiles. No key and no account. The style is our own (`apps/web/components/map/style.ts`). The browser asks `tiles.openfreemap.org` for the area on screen, so that server can see roughly where the owner works. To change provider, change the tile address; any OpenMapTiles server fits. The first view of a city downloads about 6 MB of map; the browser keeps it.
- **Light only.** The approved look has no dark version, and a half-designed one is worse than none.
- **A plan is never overwritten once it has run.** Changing it makes a new plan and keeps the old result.
- **The model's test weeks** end on the weekday of the last logged stop, so they are not always Monday to Sunday. Analytics says so when they differ.
- **Web app and engine go out together.** The engine's new fields are read by the new screens.
