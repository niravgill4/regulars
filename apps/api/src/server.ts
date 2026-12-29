import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { localDeps } from './config.ts';

const port = Number(process.env.PORT ?? 4000);
serve({ fetch: createApp(await localDeps()).fetch, port, hostname: '127.0.0.1' }, () =>
  console.log(`Regulars API on http://127.0.0.1:${port}`),
);
