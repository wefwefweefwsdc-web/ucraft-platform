import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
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
