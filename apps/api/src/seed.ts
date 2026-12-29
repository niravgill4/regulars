// Loads the synthetic vendors in fixtures/ through the API. Safe to run again.
import { pathToFileURL } from 'node:url';
import { createApp } from './app.ts';
import { localDeps } from './config.ts';
import { loadFixtures } from './fixtures.ts';

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // Fixtures carry their own weather, so none is fetched.
  const results = await loadFixtures(createApp({ ...localDeps(), weather: null }));
  for (const r of results) console.log(`${r.slug}: ${r.created} added, ${r.unchanged} already there`);
}
