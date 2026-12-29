// Postgres everywhere: a server on the web (Neon), PGlite on your own computer (local.ts).
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import * as schema from './schema.ts';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
/** Inside a transaction. Use it for every query there: PGlite has one connection and would wait on itself. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** A server's tables are made by `db:migrate`, not here: many copies of the app start at once. */
export function serverDatabase(url: string) {
  const pool = new Pool({ connectionString: url, max: 5, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 10_000 });
  // Without a listener, a connection the server drops while idle stops the process.
  pool.on('error', (error) => console.warn('Database connection lost:', error.name));
  return { db: drizzle(pool, { schema }) as Db, pool };
}
