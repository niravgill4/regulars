// Brings the server database up to date. The web build runs this before it goes live.
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { migrationsFolder } from './local.ts';

// A preview build shares the live database, so only a live build may change it.
if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') {
  console.log('Preview build: the database is left as it is.');
} else {
  // Migrations need a direct connection; Neon gives one as DATABASE_URL_UNPOOLED.
  const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) throw new Error('Set DATABASE_URL to the Postgres database.');
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await migrate(drizzle(client), { migrationsFolder });
    console.log('Database is up to date.');
  } finally {
    await client.end();
  }
}
