# Regulars

Test a change to a food truck's route, hours or prices on a model of its own regulars before making it.

Built so far: Phase 0 (setup), Phase 1 (data model, API, synthetic vendors) and sign-in by email link. No screens or forecasts yet.

## Run it
Needs Node 22 or newer.

    git submodule update --init
    npm install
    npm test
    npm run seed     # gives the three synthetic vendors to demo@example.com (or SEED_EMAIL)
    npm run dev      # API on http://127.0.0.1:4000

To sign in locally, ask for a link and open it from the API's console. See `docs/API.md`.

See `docs/` for the architecture, decisions, data model and API.
