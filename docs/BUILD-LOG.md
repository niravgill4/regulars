# Build log

| Phase | Part | Model |
|---|---|---|
| 0 | Repo layout, MiroFish submodule and local run, decisions, architecture | Claude Sonnet 5.6, high effort |
| 0 | `docs/MIROFISH-CHANGES.md` | Claude Haiku 5.5 |
| 1 | Schema, migration, contracts, API, weather auto-fill, fixture loader, tests | Claude Sonnet 5.6, high effort |
| 1 | `fixtures/generate.py` and the fixture data | Claude Haiku 5.5, checked by Sonnet 5.6 |
| 2 | Design tokens, web app, offline queue, welcome, setup, home, log and stops screens, browser tests | Claude Opus 5.6, medium effort |
| Sign-in | Email links, sessions, per-owner access, tests, docs | Claude Sonnet 5.6, high effort |

## Phase 0 and 1, finished 2026-12-29
- 38 tests pass and the type check is clean (Linux, Node 22). `generate.py --check` passes on Python 3.11, 3.12 and 3.13.
- Seeding twice adds nothing the second time.
- Skills: `test-first-implementation` used. `api-and-data-contracts` is not installed, so the contract follows the build prompt. `security-and-release` is not installed either and is only due before a deployment.
- Not checked: a live Open-Meteo call (blocked by the build machine's network), a real LLM or Zep call (no keys), Windows.
- `npm audit` reports a moderate issue in an old `esbuild` inside the dev tool `drizzle-kit`. Nothing shipped is affected.
- No independent code review yet.

## Sign-in, 2026-12-29
- `test-first-implementation` used. The sign-in tests failed before the code was written.
- Not checked: a real email provider (none chosen). Sign-in through the web app is covered by Phase 2's browser tests.

## Phase 2, 2026-12-29
- Checklist 7.7: tokens match 7.2, with additions listed in `packages/design/README.md`. Browser tests check every screen at 320, 375 and 1280 px, light and dark, for axe violations, sideways overflow and touch targets under 44 px. No charts yet.
- `design-taste-frontend`, `impeccable` and `anti-ui-slop` are not installed. `frontend-design` was used, and the screens were checked by eye against 7.3.
- Not checked: a real phone, Safari, a screen reader, live OpenStreetMap search (blocked by the build machine's network).
- Different from the brief on purpose:
  - The save message is "Saved." It does not claim the regulars estimate changed, because there is none yet.
  - "This week" is compared with the same days of last week, not the full week.
  - "Drop a pin" is "Use where I am now". A map to drag a pin on needs a map tile provider.
  - Scenarios shows only the learning state. Settings has locations and sign out. Phases 5 and 7 finish them.
- Left for later: event flags and notes have no field in the log form (7.4 does not list them), but the model uses event flags. Weather amounts of rain cannot be typed in.
