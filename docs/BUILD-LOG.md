# Build log

| Phase | Part | Model |
|---|---|---|
| 0 | Repo layout, MiroFish submodule and local run, decisions, architecture | Claude Sonnet 5.6, high effort |
| 0 | `docs/MIROFISH-CHANGES.md` | Claude Haiku 5.5 |
| 1 | Schema, migration, contracts, API, weather auto-fill, fixture loader, tests | Claude Sonnet 5.6, high effort |
| 1 | `fixtures/generate.py` and the fixture data | Claude Haiku 5.5, checked by Sonnet 5.6 |
| 3, 4 | Forecast engine, calibration, backtest, tests, calibration storage | Claude Sonnet 5.6, high effort |
| 3, 4 | Independent code review | Claude Sonnet 5.6 (subagent) |

## Phase 0 and 1, finished 2026-12-29
- 38 tests pass and the type check is clean (Linux, Node 22). `generate.py --check` passes on Python 3.11, 3.12 and 3.13.
- Seeding twice adds nothing the second time.
- Skills: `test-first-implementation` used. `api-and-data-contracts` is not installed, so the contract follows the build prompt. `security-and-release` is not installed either and is only due before a deployment.
- Not checked: a live Open-Meteo call (blocked by the build machine's network), a real LLM or Zep call (no keys), Windows.
- `npm audit` reports a moderate issue in an old `esbuild` inside the dev tool `drizzle-kit`. Nothing shipped is affected.
- No independent code review yet.

## Still to assign
- Sign-in by email link. No phase in the build prompt covers it, and Phase 2's first screen needs it.

## Phase 3 and 4, finished 2026-12-29
- Engine: 83 tests pass and 1 is an expected failure (exact segment parameters, see `FORECAST.md`). App: 38 tests pass, type check clean.
- Skills: `test-first-implementation` used.
- A review found 10 defects, mostly in history shapes the fixtures lack. All fixed, each with a test.
- A 12-week forecast of 500 draws takes well under a second. Calibrating one vendor takes about 20 seconds.
- Not checked: any real vendor data, interval coverage across many synthetic histories, two trucks.

Backtest, seed 7, last 8 weeks held out:

| Fixture | State | Revenue error | Weeks inside range | Error for stops that ran |
|---|---|---|---|---|
| office-lunch | basic | 56% | 5 of 8 | 7% |
| brewery-event | ready | 13% | 7 of 8 | 4% |
| route-rotating | learning (2 weeks and 6 stops short) | none | none | none |
