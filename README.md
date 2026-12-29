# Regulars

Test a change to a food truck's route, hours or prices on a model of its own regulars before making it.

Built so far: Phase 0 (setup) and Phase 1 (data model, API, synthetic vendors). No screens or forecasts yet.

## Run it
Needs Node 22 or newer.

    git submodule update --init
    npm install
    npm test
    npm run seed     # loads the three synthetic vendors into a local database
    npm run dev      # API on http://127.0.0.1:4000

See `docs/` for the architecture, decisions, data model and API.
