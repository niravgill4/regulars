# Web app (PWA)
Next.js. Pages are in `app/`, shared pieces in `components/`, and everything that is not UI in `lib/`.

- `lib/store.ts` saves on the phone and syncs. `lib/records.ts` holds its pure rules. `lib/db.ts` is the storage.
- `lib/auth.ts` is the sign-in client.
- `lib/summary.ts` has the weekly totals and the learning state, counted on the phone so it works offline. Basic, Ready and Stale come from `/model`.
- `components/scenario-provider.tsx` holds everything about what-ifs that comes from the server and follows runs from any screen. `use-builder.ts` and `use-scenario.ts` hold each screen's logic, so the look can change without touching it.
- `app/sw.js/route.ts` is the service worker. It stores the app, never the owner's data. Add new pages to its `PAGES` list.
- Colors, radii and motion come from `packages/design/tokens.ts`.
