import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  reactStrictMode: true,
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
