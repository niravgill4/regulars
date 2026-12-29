// The API as it runs on Vercel, inside the web app. See docs/HOSTING.md.
import { attachDatabasePool, waitUntil } from '@vercel/functions';
import { createApp } from './app.ts';
import { serverDatabase } from './db/client.ts';
import { resendEmailSender } from './email/sender.ts';
import { hostedEngine } from './engine/hosted.ts';
import { llmFromEnv } from './narrative/llm.ts';
import { readSettings } from './settings.ts';
import { openMeteo } from './weather/provider.ts';

export function hostedApp(env: Record<string, string | undefined> = process.env) {
  // Vercel names the live address, so APP_URL is only needed for a different one.
  const live = env.VERCEL_PROJECT_PRODUCTION_URL;
  const { appUrl, allowedEmails, resend, cardKey } = readSettings({ ...env, APP_URL: env.APP_URL || (live ? `https://${live}` : undefined) });
  // Never fall back to the local behaviour here, whatever APP_URL says.
  if (!allowedEmails || !resend || !cardKey) throw new Error('Set OWNER_EMAILS, RESEND_API_KEY and CARD_KEY.');
  if (!env.DATABASE_URL) throw new Error('Set DATABASE_URL to the Postgres database.');
  const { db, pool } = serverDatabase(env.DATABASE_URL);
  // Lets Vercel close idle connections before it pauses the function.
  attachDatabasePool(pool);
  return createApp({
    db, weather: env.WEATHER_PROVIDER === 'none' ? null : openMeteo(), now: () => new Date(),
    email: resendEmailSender(resend), appUrl, allowedEmails, cardKey, background: waitUntil,
    engine: hostedEngine(env.ENGINE_URL), llm: llmFromEnv(env),
  });
}
