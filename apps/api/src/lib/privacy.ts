// What may leave the app for an account. Read at the moment of sending, so a change takes effect at once.
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { owners } from '../db/schema.ts';

/** Everything is off for an account that is gone, so work still running for it sends nothing. */
export async function privacyOf(db: Db, ownerId: string | null) {
  const [row] = ownerId === null ? [] : await db.select({ weather_lookup: owners.weather_lookup, ai_summaries: owners.ai_summaries })
    .from(owners).where(eq(owners.id, ownerId));
  return row ?? { weather_lookup: false, ai_summaries: false };
}
