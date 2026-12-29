import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { NextConfig } from 'next';

// The map draws in a worker that has to be a plain file at the app's own address.
const from = dirname(createRequire(import.meta.url).resolve('maplibre-gl/package.json')) + '/dist';
const to = join(import.meta.dirname, 'public/map');
mkdirSync(to, { recursive: true });
copyFileSync(join(from, 'maplibre-gl-worker.mjs'), join(to, 'maplibre-gl-worker.mjs'));

// The browser only ever talks to the web app's own address, so the sign-in cookie belongs to one origin.
// On your own computer /api is passed on to the API process. On Vercel app/api serves it.
const api = process.env.API_ORIGIN ?? 'http://127.0.0.1:4000';

// No other site may frame the app or take over its forms. Scripts and styles are left as Next serves them.
// The referrer stays the browser's usual one: OpenStreetMap's address search asks to be told which site is calling.
const security = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
];

export default {
  distDir: process.env.DIST_DIR ?? '.next',
  transpilePackages: ['@regulars/api', '@regulars/contracts', '@regulars/design', '@regulars/importers'],
  env: { BUILD_ID: String(Date.now()) },
  devIndicators: false,
  poweredByHeader: false,
  headers: async () => [{ source: '/:path*', headers: security }],
  // Locally a passed-on request is cut short past 10 MB and given 30 seconds. A sales file can need more of both.
  // The size matches the API's own limit in apps/api/src/app.ts.
  experimental: { proxyClientMaxBodySize: '40mb', proxyTimeout: 180_000 },
  rewrites: async () => (process.env.VERCEL ? [] : [{ source: '/api/:path*', destination: `${api}/api/:path*` }]),
} satisfies NextConfig;
