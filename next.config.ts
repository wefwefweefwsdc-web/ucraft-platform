import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/**
 * While UCraft Grant Fest is the programme being promoted, the bare domain and
 * each locale root open it instead of the camp's landing page — the address on
 * the posters is just `ucraft.uz`. Temporary (307) on purpose: a 308 would be
 * cached by browsers and keep sending people to Grant Fest after it ends.
 *
 * Config redirects run before the middleware, so `/` never reaches next-intl's
 * own `/` → `/en`. Every other camp page (/apply, /offer, /privacy, …) stays
 * where it was. Set this to false to give the locale roots back to the camp.
 */
const GRANT_FEST_IS_HOME = true;

const nextConfig: NextConfig = {
  async redirects() {
    if (!GRANT_FEST_IS_HOME) return [];
    return [
      { source: '/', destination: '/en/grantfest', permanent: false },
      { source: '/:locale(en|uz|ru)', destination: '/:locale/grantfest', permanent: false },
    ];
  },
  reactStrictMode: true,
  /**
   * Ship a self-contained server instead of building on the VPS.
   *
   * The box this deploys to is a 1 vCPU / 957 MB machine that already runs
   * 1600.uz, four Docker containers and six bots, with ~200 MB of RAM actually
   * free and the disk at 95%. `next build` peaks around 1.5–2 GB — running it
   * there would thrash swap on the single core and take the live services down
   * with it, and `npm ci` alone would not fit on the remaining disk.
   *
   * Standalone traces only the files the server actually imports and emits its
   * own minimal node_modules, so the deploy becomes: build here, copy ~100 MB,
   * `node server.js`. Nothing is compiled on the server.
   */
  output: 'standalone',
  // Pin the trace root to this project. Without it Next walks up and finds the
  // stray lockfile in the user's home directory, and the deployed bundle traces
  // the wrong tree.
  outputFileTracingRoot: process.cwd(),
  images: {
    // All imagery is local and pre-optimised by scripts/optimize-images.mjs.
    formats: ['image/avif', 'image/webp'],
  },
  eslint: { ignoreDuringBuilds: true },
};

export default withNextIntl(nextConfig);
