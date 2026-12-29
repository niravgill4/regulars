import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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

/** Made once and kept beside the database. Losing it only stops new card codes matching old ones. */
export function cardKey(folder: string): string {
  const file = join(folder, 'card-key');
  mkdirSync(folder, { recursive: true });
  try {
    writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  const key = readFileSync(file, 'utf8').trim();
  if (key.length < 32) throw new Error(`The card key in ${file} is damaged. Delete it to make a new one.`);
  return key;
}

export function localDeps() {
  const path = process.env.DATABASE_PATH ?? fileURLToPath(new URL('../data/regulars.db', import.meta.url));
  return {
    db: openDatabase(path),
    cardKey: process.env.CARD_KEY ?? cardKey(dirname(path)),
    weather: process.env.WEATHER_PROVIDER === 'none' ? null : openMeteo(),
    now: () => new Date(),
    // The only sender so far. No email provider has been chosen.
    email: localEmailSender(fileURLToPath(new URL('../data/outbox', import.meta.url))),
    appUrl: appOrigin(process.env.APP_URL),
    engine: localEngine(),
    llm: llmFromEnv(process.env),
  };
}
