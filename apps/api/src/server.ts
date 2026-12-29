import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { localDeps } from './config.ts';
import { startWorker } from './jobs/worker.ts';

const port = Number(process.env.PORT ?? 4000);
const deps = await localDeps();
serve({ fetch: createApp(deps).fetch, port, hostname: '127.0.0.1' }, () => {
  console.log(`Regulars API on http://127.0.0.1:${port}`);
  startWorker(deps);
});
