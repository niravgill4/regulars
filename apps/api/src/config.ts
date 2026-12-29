import { fileURLToPath } from 'node:url';
import { signInRequest } from '@regulars/contracts';
import { openDatabase } from './db/client.ts';
import { localEmailSender, resendEmailSender } from './email/sender.ts';
import { openMeteo } from './weather/provider.ts';

export function appOrigin(value = 'http://localhost:3000') {
  const url = URL.parse(value);
  // Without this check "localhost:3000" reads as a scheme, and every sign-in link fails later.
  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') {
    throw new Error('APP_URL must be a web address like http://localhost:3000.');
  }
  return url.origin;
}

export const LOCAL_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

function ownerList(value = '') {
  const listed = value.split(',').map((s) => s.trim()).filter(Boolean);
  if (!listed.length) return null;
  return new Set(listed.map((address) => {
    const parsed = signInRequest.safeParse({ email: address });
    // The bad entry is not repeated: it may be a real address with a typo, and logs are kept.
    if (!parsed.success) throw new Error('OWNER_EMAILS must be email addresses, separated by commas.');
    return parsed.data.email;
  }));
}

/** Settings that differ between your own computer and the web. See docs/HOSTING.md. */
export function readSettings(env: Record<string, string | undefined>) {
  const appUrl = appOrigin(env.APP_URL);
  const allowedEmails = ownerList(env.OWNER_EMAILS);
  const apiKey = env.RESEND_API_KEY?.trim();
  const resend = apiKey ? { apiKey, from: env.EMAIL_FROM || 'Regulars <onboarding@resend.dev>' } : null;
  // An app on the web must not let just anyone sign in, or print sign-in links into the host's logs.
  if (!LOCAL_HOSTS.has(new URL(appUrl).hostname)) {
    if (!appUrl.startsWith('https:')) throw new Error('APP_URL must start with https on the web.');
    if (!allowedEmails) throw new Error('Set OWNER_EMAILS to the addresses that may sign in.');
    if (!resend) throw new Error('Set RESEND_API_KEY so sign-in links can be emailed.');
  }
  return { appUrl, allowedEmails, resend };
}

export function localDeps() {
  const { appUrl, allowedEmails, resend } = readSettings(process.env);
  const path = process.env.DATABASE_PATH ?? fileURLToPath(new URL('../data/regulars.db', import.meta.url));
  return {
    db: openDatabase(path),
    weather: process.env.WEATHER_PROVIDER === 'none' ? null : openMeteo(),
    now: () => new Date(),
    // With no key, nothing is sent: the link is saved and printed on this computer.
    email: resend ? resendEmailSender(resend) : localEmailSender(fileURLToPath(new URL('../data/outbox', import.meta.url))),
    appUrl,
    allowedEmails,
  };
}
