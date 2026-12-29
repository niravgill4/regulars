# Architecture

    web app (Phase 2) -> API (apps/api) -> Postgres (Neon on the web, PGlite locally; see HOSTING.md)
                              |-> job worker -> forecast engine (Python, packages/forecast, JSON in and out)
                              |             `-> language model, for summaries only (optional)
                              |-> Open-Meteo (weather)
    MiroFish (vendor/mirofish): separate service, personas and summaries only, never numbers. Not wired in.

## Layout
- `apps/api` product API and database migrations
- `apps/web` PWA (Phase 2)
- `packages/contracts` shared request and response types
- `packages/forecast`, `packages/importers`, `packages/design` (later phases)
- `fixtures` synthetic vendors, `python3 fixtures/generate.py --check` verifies them

## Running MiroFish
Needs Node 18+, Python 3.11 or 3.12, `uv`, and an LLM key plus a Zep Cloud key.

    cd vendor/mirofish
    cp .env.example .env        # set LLM_API_KEY, LLM_BASE_URL, LLM_MODEL_NAME, ZEP_API_KEY; delete the LLM_BOOST_* lines
    cd backend && uv sync --frozen
    FLASK_HOST=127.0.0.1 uv run python run.py     # http://127.0.0.1:5001/health

What was checked on 2026-12-29 (Linux, Python 3.12):
- With placeholder keys the backend starts and `/health` answers. No LLM or Zep call was made.
- Without both keys it exits and names the missing ones.
- The Python environment takes about 7 GB of disk.
- It listens on all network interfaces unless `FLASK_HOST` is set, and allows any web origin.
- It only works with Zep Cloud. A self-hosted Zep address is rejected.
- Not checked: Windows, macOS, and the frontend on port 3000.
