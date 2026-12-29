import type { NextConfig } from 'next';

// The API answers on this computer only. The browser talks to the web app, which passes /api on,
// so the sign-in cookie belongs to one origin.
const api = process.env.API_ORIGIN ?? 'http://127.0.0.1:4000';

export default {
  distDir: process.env.DIST_DIR ?? '.next',
  transpilePackages: ['@regulars/contracts', '@regulars/design'],
  env: { BUILD_ID: String(Date.now()) },
  devIndicators: false,
  poweredByHeader: false,
  rewrites: async () => [{ source: '/api/:path*', destination: `${api}/api/:path*` }],
} satisfies NextConfig;
