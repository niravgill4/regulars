import type { NextConfig } from 'next';

// The API answers on this computer only. The browser talks to the web app, which passes /api on,
// so the sign-in cookie belongs to one origin.
const api = process.env.API_ORIGIN ?? 'http://127.0.0.1:4000';

export default {
  distDir: process.env.DIST_DIR ?? '.next',
  transpilePackages: ['@regulars/contracts', '@regulars/design', '@regulars/importers'],
  env: { BUILD_ID: String(Date.now()) },
  devIndicators: false,
  poweredByHeader: false,
  // A sales file can be 15 million characters. Past 10 MB Next.js cuts a passed-on request short unless told otherwise,
  // and it gives the API 30 seconds. The size matches the API's own limit in apps/api/src/app.ts.
  experimental: { proxyClientMaxBodySize: '40mb', proxyTimeout: 180_000 },
  rewrites: async () => [{ source: '/api/:path*', destination: `${api}/api/:path*` }],
} satisfies NextConfig;
