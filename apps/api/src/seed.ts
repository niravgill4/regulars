// Loads the synthetic vendors in fixtures/ through the API. Safe to run again.
// They go to SEED_EMAIL (default demo@example.com); sign in with that address to see them.
import { inArray } from 'drizzle-orm';
import { pathToFileURL } from 'node:url';
import { signInRequest } from '@regulars/contracts';
import { createApp } from './app.ts';
import { endSession, findOrCreateOwner, startSession } from './auth.ts';
import { localDeps } from './config.ts';
import { vendors } from './db/schema.ts';
import { FIXTURES, loadFixtures, readFixture } from './fixtures.ts';
import { SESSION_COOKIE, type AppDeps } from './routes/context.ts';

export async function seed(deps: AppDeps, address: string) {
  const { email } = signInRequest.parse({ email: address });
  const { db, now } = deps;
  const owner = await findOrCreateOwner(db, email, now());
  // The synthetic vendors move to whoever seeds last. No real record has these ids.
  await db.update(vendors).set({ owner_id: owner.id })
    .where(inArray(vendors.id, FIXTURES.map((slug) => readFixture(slug).vendor.id as string)));
  const token = await startSession(db, owner.id, now());
  try {
    return { results: await loadFixtures(createApp(deps), { cookie: `${SESSION_COOKIE}=${token}` }) };
  } finally {
    await endSession(db, token);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // Fixtures carry their own weather, so none is fetched.
  const { results } = await seed({ ...(await localDeps()), weather: null }, process.env.SEED_EMAIL ?? 'demo@example.com');
  for (const r of results) console.log(`${r.slug}: ${r.created} added, ${r.unchanged} already there`);
  // The address is not printed: console output is not for personal data.
  console.log('Sign in with the SEED_EMAIL address (demo@example.com if unset) to see them.');
}
