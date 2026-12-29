# Decisions

Date: 2026-12-29. "Default" means the owner had not answered when it was applied, so the Part 13 default is in use.

## Part 13 questions
| # | Question | In use | Status |
|---|---|---|---|
| 1 | Hosting and budget | Local only | Default |
| 2 | Beta owners' POS system | Not needed until Phase 6 | Open |
| 3 | Weather provider | Open-Meteo, no key | Default, see the limit below |
| 4 | LLM for narratives | The OpenAI-compatible settings MiroFish uses | Default |
| 5 | Hosted public version | None until the AGPL position is decided | Default |

## Phase 0 decisions
- **Database:** SQLite for local use, with Drizzle and SQL migrations. The schema file is SQLite-specific, so moving to Postgres means a second schema and migration set. Do that before any hosting.
- **API:** Hono on Node, in `apps/api`. Request and response shapes live in `packages/contracts`.
- **Auth:** email magic link, one owner per account. Built in the API, with no auth library: hashed one-time tokens and hashed session tokens in the database. Cookie sessions, 90 days. Endpoints are in `API.md`. The vendor check is in `requireVendor`.
- **Web app storage:** saves go to IndexedDB on the phone first, then to the API in order. What the owner sees is the last server copy with unsent changes on top (`apps/web/lib/records.ts`). A phone holds one account's data at a time, and nothing is sent while another account is signed in.
- **Address search:** OpenStreetMap's Nominatim, called from the browser only when the owner presses "Find it". Its public server is for light use only (https://operations.osmfoundation.org/policies/nominatim/). Choose a provider before many people use it.
- **Phones:** offline opening needs https or localhost, so a phone can't use the app fully until it is hosted.
- **Email:** no provider chosen. `EmailSender` (`apps/api/src/email/sender.ts`) is the one thing to replace; the local one sends nothing and saves messages to a folder.
- **Still local only:** the API listens on 127.0.0.1, refuses other host names and accepts only JSON writes.

## Before any hosting (sign-in)
- Choose an email provider, with a time limit on the send call. The local sender prints working sign-in links to the console.
- Limit link requests per caller, not only per address. A 429 also shows that an address asked for links recently.
- The weather cache is shared by all owners, so a fast answer can show that someone had a stop near there that day.
- Set `APP_URL` to the https address. The cookie is then marked Secure.
- Add account deletion. Deleting a vendor leaves the account's email address stored (Part 8, due in Phase 7).
- **Weather:** Open-Meteo. Coordinates are rounded to about 1 km before they are sent. **Its free service is for non-commercial use only** (https://open-meteo.com/en/terms, read 2026-12-29: under 10,000 calls a day, CC BY 4.0). Selling Regulars needs a paid plan or another provider, and the UI needs attribution.
- **Jobs:** a `jobs` table and one worker loop inside the API process (`apps/api/src/jobs/worker.ts`). The engine runs as a separate Python process per call. A job is claimed with a conditional update and kept alive with a heartbeat, so a second worker process would be safe. A hosted build can call `runNextJob` its own way and replace `localEngine`.
- **Summaries:** any OpenAI-compatible API, set with `LLM_API_KEY`, `LLM_MODEL_NAME` and `LLM_BASE_URL` (default `https://api.openai.com/v1`). Without a key, or when a summary uses a number that is not in the result, the template is used. The model gets the worded figures and location names, never stop rows or addresses.
- **Runs:** at most 20 an account in 24 hours (10.2).
- **MiroFish:** separate service, unmodified, pinned as a submodule. See `MIROFISH-CHANGES.md`.

## Decided by the owner, 2026-12-29
- **Sign-in:** build it now, alongside Phase 2.
- **Phase 5:** call the LLM directly for personas and summaries, not through MiroFish. MiroFish's HTTP API has no call that turns aggregated numbers into either. It stays a submodule but is not part of the running app, so no Zep key is needed. Row 4 above still applies: the same OpenAI-compatible settings.
- **Counting regulars:** one rough, wide figure marked as a guess, with no customer groups. Sales imports will also read hashed card digits, to measure repeat visits later (Phase 6).
