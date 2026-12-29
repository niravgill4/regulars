# Web app (PWA)
Next.js. Pages are in `app/`, shared pieces in `components/`, and everything that is not UI in `lib/`.

- `lib/store.ts` saves on the phone and syncs. `lib/records.ts` holds its pure rules. `lib/db.ts` is the storage.
- `lib/auth.ts` is the sign-in client.
- `lib/summary.ts` has the weekly totals and the learning state. The Basic, Ready and Stale labels should come from the calibration record once the engine is connected.
- `app/sw.js/route.ts` is the service worker. It stores the app, never the owner's data. Add new pages to its `PAGES` list.
- Colors, radii and motion come from `packages/design/tokens.ts`.
