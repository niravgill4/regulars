# Web app (PWA)
Next.js. Pages are in `app/`, shared pieces in `components/`, and everything that is not UI in `lib/`.

- `lib/store.ts` saves on the device and syncs. `lib/records.ts` holds its pure rules. `lib/db.ts` is the storage.
- `app/import/` reads a sales file: choose it, check it, add it. `lib/import-file.ts` opens the file and works out its encoding.
  `lib/import-send.ts` sends unsent records first, then the file. The open file is kept in memory only, so a reload drops it.
  The preview and the commit send the whole file each time. `next.config.ts` raises Next.js's 10 MB limit for that.
- `lib/auth.ts` is the sign-in client.
- `lib/summary.ts` has the weekly totals and the learning state, counted on the device so it works offline. Basic, Ready and Stale come from `/model`.
- `components/map/` is the home screen: the MapLibre map, its style, the columns and truck (`shapes.ts`), the timeline and the two panels. `e2e/town.ts` serves made-up tiles to the tests.
- `components/planner/` is the week board, its map and the results. The rules are in `use-planner.ts` and `lib/scenarios.ts`. `/planner?try=<location id>` opens it with that location to place.
- `components/compare/` puts up to three saved plans beside today's week, at `/planner/compare?with=<ids>`. The rules are in `lib/compare.ts` and `use-compare.ts`; `rows.tsx` makes the rows once, and the table and the phone's blocks both draw them.
- `components/account-data.tsx` is the part of Settings that needs the server: downloading everything, the privacy switches and deleting the account. `e2e/account-server.ts` stands in for its endpoints.
- `components/analytics/` has the weekly chart and the patterns below it.
- `components/scenario-provider.tsx` holds everything about plans that comes from the server (the API calls them scenarios) and follows runs from any screen.
- `app/sw.js/route.ts` is the service worker. It stores the app, never the owner's data. Add new pages to its `PAGES` list.
- Colors, radii and motion come from `packages/design/tokens.ts`.
- The rail and side panels start at 820px (`md`). Below that the same pages stack, with the menu at the bottom.
