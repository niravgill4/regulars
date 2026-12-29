// The dependencies for running the API on your own computer. On the web, see hosted.ts.
import { fileURLToPath } from 'node:url';
import { serverDatabase } from './db/client.ts';
import { localDatabase } from './db/local.ts';
import { localEmailSender, resendEmailSender } from './email/sender.ts';
import { readSettings } from './settings.ts';
import { openMeteo } from './weather/provider.ts';

export { appOrigin, readSettings } from './settings.ts';

export async function localDeps() {
  const { appUrl, allowedEmails, resend } = readSettings(process.env);
  const url = process.env.DATABASE_URL;
  const path = process.env.DATABASE_PATH ?? fileURLToPath(new URL('../data/postgres', import.meta.url));
  return {
    db: url ? serverDatabase(url).db : await localDatabase(path),
    weather: process.env.WEATHER_PROVIDER === 'none' ? null : openMeteo(),
    now: () => new Date(),
    // With no key, nothing is sent: the link is saved and printed on this computer.
    email: resend ? resendEmailSender(resend) : localEmailSender(fileURLToPath(new URL('../data/outbox', import.meta.url))),
    appUrl,
    allowedEmails,
  };
}
