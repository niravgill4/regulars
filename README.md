# Regulars

Test a change to a food truck's route, hours or prices on a model of its own regulars before making it.

Built so far: Phase 0 (setup), Phase 1 (data model, API, synthetic vendors) sign-in by email link, and Phase 2 (design system, setup and logging screens that work offline). No forecasts yet.

## Run it
Needs Node 22 or newer.

    git submodule update --init
    npm install
    npm test
    npm run seed     # gives the three synthetic vendors to demo@example.com (or SEED_EMAIL)
    npm run dev      # API on http://127.0.0.1:4000
    npm run dev:web  # in a second terminal: the app on http://localhost:3000

To sign in locally, ask for a link and open it from the API's console. See `docs/API.md`.

To try the app with no signal, use the production build, because offline opening is off in development: `npm run build:web && npm run start:web`.

`npm run test:e2e` runs the browser tests. It needs Chromium once: `npx playwright install chromium`.

See `docs/` for the architecture, decisions, data model and API.
