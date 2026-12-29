// PGlite is Postgres running inside this process, kept in a folder, or in memory for tests.
// Only one process can use a folder at a time.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { Db } from './client.ts';
import * as schema from './schema.ts';

export const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));

/** Opens the database, running any migrations that have not run yet. */
export async function localDatabase(path: string): Promise<Db> {
  if (path !== ':memory:') mkdirSync(path, { recursive: true });
  const db = drizzle(new PGlite(path === ':memory:' ? undefined : path), { schema });
  await migrate(db, { migrationsFolder });
  return db as unknown as Db;
}
