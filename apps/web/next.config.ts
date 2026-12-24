import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  output: 'standalone',
  // packages/types is source-only: Next compiles it instead of reading a dist build.
  // Import per-domain entries (`@ksiegowy/types/auth`), not the barrel: Turbopack does not
  // map the barrel's NodeNext `./x.js` specifiers to `./x.ts`.
  transpilePackages: ['@ksiegowy/types'],
  // Visual regression builds into its own directory so it never clobbers a running `next dev`.
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
};

export default nextConfig;
