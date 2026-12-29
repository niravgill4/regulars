// What the environment says about where the app runs and who may use it. No files or database here,
// so both the local server and the web build can use it.
import { signInRequest } from '@regulars/contracts';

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
  const cardKey = env.CARD_KEY?.trim() || null;
  // An app on the web must not let just anyone sign in, or print sign-in links into the host's logs.
  if (!LOCAL_HOSTS.has(new URL(appUrl).hostname)) {
    if (!appUrl.startsWith('https:')) throw new Error('APP_URL must start with https on the web.');
    if (!allowedEmails) throw new Error('Set OWNER_EMAILS to the addresses that may sign in.');
    if (!resend) throw new Error('Set RESEND_API_KEY so sign-in links can be emailed.');
    if (!cardKey || cardKey.length < 32) throw new Error('Set CARD_KEY to a secret of 32 characters or more.');
  }
  return { appUrl, allowedEmails, resend, cardKey };
}
