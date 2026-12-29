# Build log

| Phase | Part | Model |
|---|---|---|
| 0 | Repo layout, MiroFish submodule and local run, decisions, architecture | Claude Sonnet 5.6, high effort |
| 0 | `docs/MIROFISH-CHANGES.md` | Claude Haiku 5.5 |
| 1 | Schema, migration, contracts, API, weather auto-fill, fixture loader, tests | Claude Sonnet 5.6, high effort |
| 1 | `fixtures/generate.py` and the fixture data | Claude Haiku 5.5, checked by Sonnet 5.6 |
| 2 | Design tokens, web app, offline queue, welcome, setup, home, log and stops screens, browser tests | Claude Opus 5.6, medium effort |
| Sign-in | Email links, sessions, per-owner access, tests, docs | Claude Sonnet 5.6, high effort |
| 3, 4 | Forecast engine, calibration, backtest, tests, calibration storage | Claude Sonnet 5.6, high effort |
| 3, 4 | Independent code review | Claude Sonnet 5.6 (subagent) |
| 5 | Scenarios list, builder, results page, model status on Home, browser tests | Claude Opus 5.6, medium effort |
| 5 | Scenario mapping, scenario and model API, job queue, result storage, summaries, tests | Claude Sonnet 5.6, high effort |
| 5 | Number extraction for the summary check (`narrative/numbers.ts`) and its tests | Claude Haiku 5.5 |
| 5 | Independent code review | Claude Sonnet 5.6 (subagent) |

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

## Phase 6, imports, 2026-12-29
| Part | Model |
|---|---|
| Importer core, generic and own-log reading, import API, card codes, tests, docs | Claude Sonnet 5.6, high effort |
| Square, Toast, Clover and SumUp header presets, each with a synthetic export and test | Claude Haiku 5.5, one task each |
| Import screens and their browser tests | Claude Opus 5.6, medium effort |

- Each of the four synthetic POS exports, the three fixture vendors' logs and the template import once, then add nothing the second time.
- A 14 MB file previews in about 3 seconds locally. Next.js cut requests at 10 MB until `next.config.ts` raised it.
- **Not checked against a real export from any system.** Toast's headings come from Toast's published field list. Square, Clover and SumUp headings are from memory.
- Not checked: a real phone, Safari, a screen reader, upload time on a mobile connection.
- Known limits: two services at one place on one day become one stop. A Clover partial refund on a paid order is not subtracted.
- No independent code review yet.

## Phase 5 screens, 2026-12-29
- How they behave is kept apart from how they look, because a redesign of the whole app follows: `lib/scenarios.ts` (rules and words), `components/scenario-provider.tsx` (server data and following runs), `use-builder.ts` and `use-scenario.ts` (each screen's logic).
- The browser tests answer the what-if endpoints themselves (`e2e/what-if-server.ts`), so every state can be shown. They check the screens against the contract, not the simulation.
- Different from the brief on purpose:
  - One rough count of regulars marked as a guess, and no customer groups (the owner's decision).
  - "Regular visits" is "Weekly visits", because every order counts as one.
  - No "Save" on the results: a scenario is saved when it is run. "Compare" comes with Phase 7.
  - Home no longer has a "Regular visits" row. It would repeat the orders row. The count of regulars and the model's record are beside it.
  - No phone notification. Any open screen says when a run is ready, also after a reload.
- Scenarios need a connection. They are not stored on the phone.
- Also run by hand against the real API and engine: a move plus a price change on the brewery fixture (built, run and read), the learning state on the route fixture, and a refused move on the office fixture.
- Known limit: a stop can't be moved to a place the truck already goes to on some of those weekdays. On the office fixture, where two places share the week, that rules out every move.

## Phase 5 backend, 2026-12-29
- `test-first-implementation` used.
- A what-if on the brewery fixture, over the running API: about 20 seconds the first time (fitting the model) and about 1 second to simulate. Under the 60 second target.
- A review found 12 defects, among them a change made while a run was starting being run under the old description, and summaries with some currencies passing with a flipped sign. All fixed, each with a test.
- Not checked: a real language model (no key). The endpoint call is tested against a stand-in, so summaries have only been seen from the template.
- Different from the brief on purpose:
  - No customer groups. The owner chose one rough figure for how many regulars there are (2026-12-29).
  - No persona descriptions, for the same reason.
  - `change_menu` and per-item prices are refused: the records hold no menu.
  - A moved stop never draws less at a place the truck already serves than that place draws now.
- Left for later: the scenario builder and results screens (their own thread), comparing scenarios (Phase 7), notifications (V2).

## Hosting, 2026-12-29
| Part | Model |
|---|---|
| Postgres, sign-in for the owner only, Vercel setup, and bringing the what-if work over | Claude Sonnet 5.6, high effort |

- Checked against a local Postgres server with a production build and the engine as a web service: six identical creates made one scenario, six runs sent together made one run, four model refreshes made one job, and the run finished and gave a result.
- Not checked: Vercel itself (including how it builds the two services), Neon, Resend, a real language model.
- One import screen test failed once in a full browser run and passed when run again.
- No independent code review yet.

## Regulars from card visits, 2026-12-29
| Part | Model |
|---|---|
| Card estimate in the engine, API field, tests, docs | Claude Sonnet 5.6, high effort |
| The import screen's sentence about what card visits are for | Claude Haiku 5.5 |

- `test-first-implementation` used.
- Checked on made-up towns only. No real card export and no real owner data.
- No screen shows the new figures yet: they wait for the redesign (`API.md`, "Regulars from card codes").

## Desktop redesign, 2026-12-29
| Part | Model |
|---|---|
| Design, map, planner, analytics, every other screen, browser tests | Claude Opus 5.6, medium effort |
| Weekly figures, distributions and per-day results from the engine and API | Claude Sonnet 5.6 (subagent) |

- The owner approved the look. It replaces the colors, type and layout of Part 7. The words, ranges and accessibility rules of the brief stay.
- The first screen is now the map. Stops became Sales, and what-ifs became the Planner. The old addresses are gone.
- The card estimate from PR 8 is shown in Analytics, beside the rough guess.
- Checked by eye against the live OpenFreeMap server, on the Map and the Planner. It showed that building heights come only with zoom 14 tiles, so the buildings now load those (`sharpenBuildings` in `style.ts`). Automated tests use made-up tiles.
- Not checked: a real phone, Safari or Firefox. Browser tests run in Chromium at phone and desktop sizes.
- Left out: a dark version, and copying a plan (changing a finished plan already makes a new one).
- Results stored before this change have no likelihood curve until they are run again. The model refits once by itself.

## Phase 7 screens: comparing plans, 2026-12-29
| Part | Model |
|---|---|
| Compare page, editing the truck, tests | Claude Opus 5.6, medium effort |

- The curves of every plan stand on one scale of weekly sales, with today's week drawn through them.
- The sentence at the top only calls a plan ahead when the low end of its change is above the high end of every other plan. The API has no paired figure between two plans, so an overlap is reported as open.
- Each run also simulates today's week. When those differ between plans, the page says so and offers to run them all again.
- Settings could not change the truck's name, timezone or currency before. It can now, and it takes the most orders an hour.
- Checked by eye with three plans run on the real engine over the brewery fixture, and by browser tests at 320, 375 and 1280 px with axe.
- Not checked: Safari, Firefox, a real phone, a screen reader.

## Export, delete and privacy (Phase 7, API half), 2026-12-29
| Part | Model |
|---|---|
| Account export, deletion, privacy settings, tests, `PRIVACY.md` | Claude Sonnet 5.6, high effort |

- Tests written first. Deletion was only ever run on made-up data in an in-memory database.
- Reviewed by a second Claude agent, which found four defects; they are fixed, each with a test.
- The screens for these come in their own change.
- Not checked: a download or a deletion on the hosted app, which is not deployed yet.

## Phase 7 screens: export, delete and privacy, 2026-12-29
| Part | Model |
|---|---|
| Settings screens and their tests | Claude Opus 5.6, medium effort |

- Deleting lists what will go, with counts, and offers a copy first. The device is only cleared once the server has said yes.
- Card visits moved from Data to Privacy.
- Browser tests cover every state with a stand-in for the account endpoints, at 320, 375 and 1280 px with axe. One more downloads, switches and deletes through the real API.
