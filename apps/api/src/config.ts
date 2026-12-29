import { fileURLToPath } from 'node:url';
import { openDatabase } from './db/client.ts';
import { openMeteo } from './weather/provider.ts';

export function localDeps() {
  const path = process.env.DATABASE_PATH ?? fileURLToPath(new URL('../data/regulars.db', import.meta.url));
  return {
    db: openDatabase(path),
    weather: process.env.WEATHER_PROVIDER === 'none' ? null : openMeteo(),
    now: () => new Date(),
  };
}
