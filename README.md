# Regulars

Test a change to a food truck's route, hours or prices on a model of its own regulars before making it.

Built so far: Phase 0 (setup), Phase 1 (data model, API, synthetic vendors), sign-in by email link, Phase 2 (design system, setup and logging screens that work offline), the forecast engine (Phases 3 and 4) and the what-if API (Phase 5). The what-if screens are not built yet.

## Run it
Needs Node 22 or newer, and [uv](https://docs.astral.sh/uv/) for the forecast engine (it fetches Python itself).

    git submodule update --init
    npm install
    npm test
    npm run seed     # gives the three synthetic vendors to demo@example.com (or SEED_EMAIL)
    npm run dev      # API on http://127.0.0.1:4000
    npm run dev:web  # in a second terminal: the app on http://localhost:3000

To sign in locally, ask for a link and open it from the API's console. See `docs/API.md`.

Result summaries come from a template. To have a language model write them, set `LLM_API_KEY` and `LLM_MODEL_NAME` (and `LLM_BASE_URL` for a provider other than OpenAI) before `npm run dev`.

To try the app with no signal, use the production build, because offline opening is off in development: `npm run build:web && npm run start:web`.

`npm run test:e2e` runs the browser tests. It needs Chromium once: `npx playwright install chromium`.

See `docs/` for the architecture, decisions, data model and API.
