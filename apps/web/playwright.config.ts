import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

// Its own ports, database and build folder, so a test run never touches local data.
const API = 4010, WEB = 3010;
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: '75%',
  reporter: 'list',
  use: { baseURL: `http://localhost:${WEB}`, locale: 'en-US', timezoneId: 'America/Chicago', trace: 'retain-on-failure' },
  projects: [
    { name: 'phone', use: { viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: [
    { command: 'npx tsx ../api/src/server.ts', url: `http://127.0.0.1:${API}/health`, env: { PORT: String(API), WEATHER_PROVIDER: 'none', APP_URL: `http://localhost:${WEB}`, DATABASE_PATH: join(tmpdir(), `regulars-e2e-${Date.now()}.db`) } },
    { command: `npx next build && npx next start -H 127.0.0.1 -p ${WEB}`, url: `http://localhost:${WEB}/welcome`, timeout: 180_000, env: { API_ORIGIN: `http://127.0.0.1:${API}`, DIST_DIR: '.next-e2e' } },
  ],
});
