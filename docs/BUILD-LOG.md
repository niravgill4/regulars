# Build log

| Phase | Part | Model |
|---|---|---|
| 0 | Repo layout, MiroFish submodule and local run, decisions, architecture | Claude Sonnet 5.6, high effort |
| 0 | `docs/MIROFISH-CHANGES.md` | Claude Haiku 5.5 |
| 1 | Schema, migration, contracts, API, weather auto-fill, fixture loader, tests | Claude Sonnet 5.6, high effort |
| 1 | `fixtures/generate.py` and the fixture data | Claude Haiku 5.5, checked by Sonnet 5.6 |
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
- Not checked: sign-in through the web app (not built on this branch), and a real email provider (none chosen).
