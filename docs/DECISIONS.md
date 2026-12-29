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
- **Auth:** email magic link, as the build prompt says. **Not built.** Phases 0 to 8 never assign it, so it needs an owner before Phase 2's sign-in screen works. Until then the API listens on 127.0.0.1 only, refuses other host names and accepts only JSON writes. Vendor checks have one place to go: `requireVendor`.
- **Weather:** Open-Meteo. Coordinates are rounded to about 1 km before they are sent. **Its free service is for non-commercial use only** (https://open-meteo.com/en/terms, read 2026-12-29: under 10,000 calls a day, CC BY 4.0). Selling Regulars needs a paid plan or another provider, and the UI needs attribution.
- **Jobs:** not needed yet. Plan for Phase 5: a jobs table in the database and one local worker process.
- **MiroFish:** separate service, unmodified, pinned as a submodule. See `MIROFISH-CHANGES.md`.

## Open for the owner
- MiroFish's HTTP API has no call that turns aggregated numbers into a persona or summary. Its profiles come from a Zep knowledge graph built from documents, and its reports belong to a simulation run, which we will not do. Suggestion for Phase 5: call the LLM directly and leave MiroFish out of the running app. That also removes the Zep key and most of the AGPL question.
