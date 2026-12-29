# Hosting

Decided by the owner on 2026-12-29: a real web address, for the owner only, on Vercel's free plan with a free Neon Postgres database.

    browser -> Vercel service "web": Next.js (apps/web), with the API (apps/api) under /api -> Neon Postgres
                                                                                           -> Resend (sign-in email)
                                     `-> service "engine": the forecast engine (Python), private

`vercel.json` at the top of the repository describes the two services. Vercel Services is in beta.
The engine has no sign-in of its own. It has no public address: only `web` reaches it, through the binding that sets `ENGINE_URL`. Do not add a rewrite that points to it.

## Set up once, in Vercel
1. Import the GitHub repository. Leave **Root Directory** at the top of the repository, where `vercel.json` is. If Vercel asks for a framework preset, choose Services.
2. **Storage**: add Neon (free) and connect it to the project. This sets `DATABASE_URL` and `DATABASE_URL_UNPOOLED`.
3. **Settings, Environment Variables**:

| Name | Value |
|---|---|
| `OWNER_EMAILS` | The addresses that may sign in, separated by commas |
| `RESEND_API_KEY` | From resend.com. Without a verified domain, Resend delivers only to the address that owns the Resend account |
| `CARD_KEY` | A random secret of 32 characters or more, for scrambling card digits. Do not change it later, or old and new card codes stop matching |
| `EMAIL_FROM` | Optional. A sender on a domain verified in Resend |
| `APP_URL` | Optional. Only for your own domain; otherwise Vercel's production address is used |

4. Deploy. Every later push to `main` deploys again.

The build of `web` runs `npm run vercel-build` in `apps/web`, which brings the database up to date and then builds. Only production builds change the database. Preview builds have their own host name, so the API refuses them.

## What-if runs
A run fits the model first when there are new sales, then simulates in a second or two. Fitting took about 20 seconds for 150 logged stops and about a minute for 400 to 600 on one core of the build machine; Vercel's own speed is not measured. From 400 stops the model learns from the newest 400, so it doesn't keep growing with age. Three trucks or many places take longer: 1,500 stops over 8 places took about 2.5 minutes. A run starts when the request has been answered and the function stays up for it, up to the free plan's 300 seconds. If it is cut off, the next look at the scenario picks it up again after a minute. Without `LLM_API_KEY` and `LLM_MODEL_NAME`, the summary comes from a template.

## What protects it
- Only `OWNER_EMAILS` get a sign-in link. Anyone else gets the same answer and nothing is stored or sent.
- A web `APP_URL` without https, an owner list and an email key stops the API from starting, so sign-in links never reach the host's logs.
- The API answers only on its own host name.
- At most five links per address in 15 minutes. Someone who knows the owner's address could use those up.

- Pages refuse to be framed by another site, and the content type and referrer are locked down (`apps/web/next.config.ts`).

## After the first deployment
- Run a what-if and time it. It has to finish inside 300 seconds.
- Check that the `engine` service has no public address. Nothing in `vercel.json` routes to it.
- Optional: add a rate limit rule in the project's Firewall for `POST /api/auth/link`. The app's own limit is per email address, so someone who knows the address can use up its links and the email allowance.
- A sign-out ends that browser's session only. If a device is lost, delete the rows of the `sessions` table in Neon to sign out everywhere.

## Terms that limit use
- Vercel's free plan is for "personal or non-commercial use" (https://vercel.com/legal/terms, section 4). Running a business on it needs the paid plan.
- Section 3 of the same terms lets Vercel use content on free plans to train AI models. Look for the opt-out in the team settings.
- Open-Meteo's free weather service is for non-commercial use only.

## MiroFish licence (AGPL-3.0)
Recorded before the first deployment (build prompt, Part 0.2).
- The deployed app contains no MiroFish code. Nothing in `apps/` or `packages/` imports or copies it, and it is not run.
- `vendor/mirofish` is an unmodified, pinned submodule. The build machine may download it; it is not part of what is served.
- Only the owner can sign in.

Opening the app to other people, or using MiroFish in it, needs a new decision from the owner first. See `MIROFISH-CHANGES.md`.

## Running it on your own computer
The API starts the engine itself, so [uv](https://docs.astral.sh/uv/) is needed. `vercel.json` is not used.
No Postgres server is needed: the API uses PGlite, kept in `apps/api/data/postgres`. Only one process can use that folder at a time, so stop the API before `npm run seed`. Set `DATABASE_URL` to use a Postgres server, after running `npm run db:migrate -w @regulars/api` against it. A database made by the earlier SQLite version is not carried over.
