<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/logo-dark.svg">
    <img src="apps/web/public/logo.svg" alt="Regulars logo" width="72" height="72">
  </picture>
</p>

<h1 align="center">Regulars</h1>

<p align="center">
  A planning tool for food truck owners. Test a change to your route, hours or prices<br>
  on a model built from your own sales, before you make it.
</p>

> **Status: ongoing project.** Regulars is in active development and is not online yet. You can run it on your own computer today.

![The map screen: sales at each location across a city, with the week so far](docs/images/map.webp)

*All screenshots show made-up sample data.*

## Why

Moving a stop or raising prices is a gamble for a food truck: the only way to find out is to try it and risk a bad week. Regulars uses the stops you have already worked to estimate what a change is likely to do, and shows the answer as a range with its confidence, not as a single promise.

## What it does

- **Log stops** by hand, including with no signal, or **import till exports** (presets for Square, Toast, Clover and SumUp, or any CSV).
- **See what works** by location, day and weather, on a map and in analytics.
- **Plan a week**: move or add a stop, change hours or prices, or skip rainy days, then run a forecast.
- **Compare plans** side by side against the week you run now.
- **Own your data**: download all of it or delete your account at any time.

| Planner | Analytics |
| --- | --- |
| ![Planning a week and seeing the forecast change in sales](docs/images/planner.webp) | ![Weekly sales, the forecast range and results by location and day](docs/images/analytics.webp) |

## How the forecasts work

A statistical model written in Python is fitted to the truck's own history. It accounts for location, weekday, time of day, price, rain, events and repeat custom, and reports ranges. Every number comes from that model. A language model is optional and only words the written summary. The method and its limits are described in [`docs/FORECAST.md`](docs/FORECAST.md).

## Built with

| Part | Technology |
| --- | --- |
| Web app | Next.js, React, TypeScript, MapLibre GL |
| API | Node.js, Hono, Drizzle ORM |
| Database | Postgres (PGlite on your own computer) |
| Forecast engine | Python, NumPy, SciPy |

## Run it locally

You need Node 22 or newer, and [uv](https://docs.astral.sh/uv/) for the forecast engine (it fetches Python itself).

```sh
git submodule update --init
npm install
npm test
npm run seed     # loads three made-up food trucks for demo@example.com (or SEED_EMAIL)
npm run dev      # API on http://127.0.0.1:4000
npm run dev:web  # in a second terminal: the app on http://localhost:3000
```

To sign in locally, ask for a link and open it from the API's console.

- **Written summaries** come from a template. To have a language model write them, set `LLM_API_KEY` and `LLM_MODEL_NAME` (and `LLM_BASE_URL` for a provider other than OpenAI) before `npm run dev`.
- **Offline use** is off in development. To try it, run `npm run build:web && npm run start:web`.
- **Browser tests** run with `npm run test:e2e`. They need Chromium once: `npx playwright install chromium`.

## Still to do

- Put a hosted version online ([`docs/HOSTING.md`](docs/HOSTING.md) covers the setup).
- Try the import presets against real till exports.
- Test on real phones, Safari and screen readers.

## Documentation

[Architecture](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Data model](docs/DATA-MODEL.md) · [Forecasting](docs/FORECAST.md) · [Privacy](docs/PRIVACY.md) · [Decisions](docs/DECISIONS.md) · [Build log](docs/BUILD-LOG.md)

## Credits and license

Maps use data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, served by [OpenFreeMap](https://openfreemap.org); the welcome picture also uses [Overture Maps](https://overturemaps.org). Weather comes from [Open-Meteo](https://open-meteo.com). The `vendor/mirofish` submodule points to a separate AGPL-3.0 project that Regulars does not run or ship.

No license has been chosen for Regulars yet.
