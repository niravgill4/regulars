// Owners, sign-in tokens and sessions. Only hashes of tokens are stored.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, eq, gt, lte } from 'drizzle-orm';
import type { Owner } from '@regulars/contracts';
import type { Db } from './db/client.ts';
import { owners, sessions } from './db/schema.ts';

export const SESSION_DAYS = 90;

export const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** `email` must already be trimmed and lower case. */
export function findOrCreateOwner(db: Db, email: string, now: Date): Owner {
  db.insert(owners).values({ id: randomUUID(), email, created_at: now.toISOString() }).onConflictDoNothing().run();
  const { id } = db.select({ id: owners.id }).from(owners).where(eq(owners.email, email)).get()!;
  return { id, email };
}

/** Returns the token for the session cookie. */
export function startSession(db: Db, ownerId: string, now: Date): string {
  const token = newToken();
  db.delete(sessions).where(lte(sessions.expires_at, now.toISOString())).run();
  db.insert(sessions).values({
    token_hash: hashToken(token), owner_id: ownerId, created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + SESSION_DAYS * 86_400_000).toISOString(),
  }).run();
  return token;
}

export function sessionOwner(db: Db, token: string, now: Date): Owner | undefined {
  return db.select({ id: owners.id, email: owners.email }).from(sessions)
    .innerJoin(owners, eq(owners.id, sessions.owner_id))
    .where(and(eq(sessions.token_hash, hashToken(token)), gt(sessions.expires_at, now.toISOString())))
    .get();
}

export function endSession(db: Db, token: string) {
  db.delete(sessions).where(eq(sessions.token_hash, hashToken(token))).run();
}
