// The dependencies for running the API on your own computer. On the web, see hosted.ts.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serverDatabase } from './db/client.ts';
import { localDatabase } from './db/local.ts';
import { localEmailSender, resendEmailSender } from './email/sender.ts';
import { localEngine } from './engine/run.ts';
import { llmFromEnv } from './narrative/llm.ts';
import { readSettings } from './settings.ts';
import { openMeteo } from './weather/provider.ts';

export { appOrigin, readSettings } from './settings.ts';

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

export async function localDeps() {
  const { appUrl, allowedEmails, resend, cardKey: fixedKey } = readSettings(process.env);
  const url = process.env.DATABASE_URL;
  const path = process.env.DATABASE_PATH ?? fileURLToPath(new URL('../data/postgres', import.meta.url));
  return {
    db: url ? serverDatabase(url).db : await localDatabase(path),
    cardKey: fixedKey ?? cardKey(dirname(path)),
    weather: process.env.WEATHER_PROVIDER === 'none' ? null : openMeteo(),
    now: () => new Date(),
    // With no key, nothing is sent: the link is saved and printed on this computer.
    email: resend ? resendEmailSender(resend) : localEmailSender(fileURLToPath(new URL('../data/outbox', import.meta.url))),
    appUrl,
    allowedEmails,
    engine: localEngine(),
    llm: llmFromEnv(process.env),
  };
}
