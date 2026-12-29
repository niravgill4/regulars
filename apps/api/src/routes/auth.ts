// Sign-in by emailed link. See docs/API.md.
import { and, count, eq, gt, lte } from 'drizzle-orm';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { signInRequest, verifyRequest } from '@regulars/contracts';
import { endSession, findOrCreateOwner, hashToken, newToken, SESSION_DAYS, startSession } from '../auth.ts';
import { signInLinks } from '../db/schema.ts';
import { HttpError, parse } from '../lib/errors.ts';
import { body, mayEnter, SESSION_COOKIE, type AppDeps } from './context.ts';

const LINK_MINUTES = 15;
// Stops one address being flooded. Limits per caller are the host's firewall's job.
const LINKS_PER_WINDOW = 5;

export function authRoutes(deps: AppDeps) {
  const { db, now, email: sender, appUrl } = deps;
  const cookie = { path: '/', httpOnly: true, sameSite: 'Lax', secure: appUrl.startsWith('https:') } as const;

  return new Hono()
    .use('*', async (c, next) => {
      c.header('Cache-Control', 'no-store');
      await next();
    })
    .post('/link', async (c) => {
      const { email } = parse(signInRequest, await body(c));
      // The same answer as for the owner, with nothing stored or sent.
      if (!mayEnter(deps, email)) return c.json({ sent: true }, 202);
      const time = now();
      const stamp = time.toISOString();
      // Expired links are dropped, so what is left is what was sent within the window.
      db.delete(signInLinks).where(lte(signInLinks.expires_at, stamp)).run();
      const sent = db.select({ n: count() }).from(signInLinks).where(eq(signInLinks.email, email)).get()!.n;
      if (sent >= LINKS_PER_WINDOW) {
        throw new HttpError(429, 'too_many_requests', 'We have sent several links already. Check your email, or try again in a few minutes.');
      }
      const token = newToken();
      const token_hash = hashToken(token);
      db.insert(signInLinks).values({
        token_hash, email, created_at: stamp, expires_at: new Date(time.getTime() + LINK_MINUTES * 60_000).toISOString(),
      }).run();
      // The token sits after the #, so it is never sent to a server or written to a request log.
      const link = new URL(`/sign-in/verify#token=${token}`, appUrl).href;
      try {
        await sender.send({
          to: email,
          subject: 'Your Regulars sign-in link',
          text: `Open this link to sign in to Regulars:\n\n${link}\n\nIt works once and expires in ${LINK_MINUTES} minutes. If you did not ask for it, ignore this email.`,
        });
      } catch (error) {
        db.delete(signInLinks).where(eq(signInLinks.token_hash, token_hash)).run();
        console.error('Sign-in email failed:', (error as Error).name);
        throw new HttpError(503, 'email_failed', 'We could not send the email. Please try again.');
      }
      // The same answer whether or not the address has an account.
      return c.json({ sent: true }, 202);
    })
    .post('/verify', async (c) => {
      const { token } = parse(verifyRequest, await body(c));
      const time = now();
      // Deleting and reading in one statement is what makes a link work only once.
      const link = db.delete(signInLinks)
        .where(and(eq(signInLinks.token_hash, hashToken(token)), gt(signInLinks.expires_at, time.toISOString())))
        .returning().get();
      if (!link || !mayEnter(deps, link.email)) throw new HttpError(400, 'invalid_link', 'That sign-in link has expired or was already used. Ask for a new one.');
      db.delete(signInLinks).where(eq(signInLinks.email, link.email)).run();
      const owner = findOrCreateOwner(db, link.email, time);
      setCookie(c, SESSION_COOKIE, startSession(db, owner.id, time), { ...cookie, maxAge: SESSION_DAYS * 86_400 });
      return c.json({ owner });
    })
    .get('/session', (c) => c.json({ owner: c.get('owner') }))
    .post('/sign-out', (c) => {
      const token = getCookie(c, SESSION_COOKIE);
      if (token) endSession(db, token);
      deleteCookie(c, SESSION_COOKIE, cookie);
      return c.body(null, 204);
    });
}
