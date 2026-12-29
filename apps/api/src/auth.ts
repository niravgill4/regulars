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
export async function findOrCreateOwner(db: Db, email: string, now: Date): Promise<Owner> {
  await db.insert(owners).values({ id: randomUUID(), email, created_at: now.toISOString() }).onConflictDoNothing();
  const [row] = await db.select({ id: owners.id }).from(owners).where(eq(owners.email, email));
  return { id: row!.id, email };
}

/** Returns the token for the session cookie. */
export async function startSession(db: Db, ownerId: string, now: Date): Promise<string> {
  const token = newToken();
  await db.delete(sessions).where(lte(sessions.expires_at, now.toISOString()));
  await db.insert(sessions).values({
    token_hash: hashToken(token), owner_id: ownerId, created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + SESSION_DAYS * 86_400_000).toISOString(),
  });
  return token;
}

export async function sessionOwner(db: Db, token: string, now: Date): Promise<Owner | undefined> {
  const [owner] = await db.select({ id: owners.id, email: owners.email }).from(sessions)
    .innerJoin(owners, eq(owners.id, sessions.owner_id))
    .where(and(eq(sessions.token_hash, hashToken(token)), gt(sessions.expires_at, now.toISOString())));
  return owner;
}

export async function endSession(db: Db, token: string) {
  await db.delete(sessions).where(eq(sessions.token_hash, hashToken(token)));
}
