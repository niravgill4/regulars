import { fileURLToPath } from 'node:url';
import { openDatabase } from './db/client.ts';
import { localEmailSender } from './email/sender.ts';
import { localEngine } from './engine/run.ts';
import { llmFromEnv } from './narrative/llm.ts';
import { openMeteo } from './weather/provider.ts';

export function appOrigin(value = 'http://localhost:3000') {
  const url = URL.parse(value);
  // Without this check "localhost:3000" reads as a scheme, and every sign-in link fails later.
  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') {
    throw new Error('APP_URL must be a web address like http://localhost:3000.');
  }
  return url.origin;
}

export function localDeps() {
  const path = process.env.DATABASE_PATH ?? fileURLToPath(new URL('../data/regulars.db', import.meta.url));
  return {
    db: openDatabase(path),
    weather: process.env.WEATHER_PROVIDER === 'none' ? null : openMeteo(),
    now: () => new Date(),
    // The only sender so far. No email provider has been chosen.
    email: localEmailSender(fileURLToPath(new URL('../data/outbox', import.meta.url))),
    appUrl: appOrigin(process.env.APP_URL),
    engine: localEngine(),
    llm: llmFromEnv(process.env),
  };
}
