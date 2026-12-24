import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const sharedTypesSource = fileURLToPath(new URL('../../packages/types/src/', import.meta.url));

export default defineConfig({
  resolve: {
    // Mirrors the tsconfig path: packages/types is consumed from source, never from dist.
    alias: [{ find: /^@ksiegowy\/types\/(.+)$/, replacement: `${sharedTypesSource}$1.ts` }]
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts']
  }
});
