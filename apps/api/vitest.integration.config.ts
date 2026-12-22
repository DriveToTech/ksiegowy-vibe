import { defineConfig } from 'vitest/config';

// Integration suites run against a real PostgreSQL. Fail fast instead of silently skipping.
if (!process.env.DATABASE_URL) {
  throw new Error(
    'DATABASE_URL is required for API integration tests, for example postgresql://postgres:postgres@localhost:55439/ksiegowy_test (see README "Integration tests").'
  );
}

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.integration.test.ts'],
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 60_000,
    hookTimeout: 60_000
  }
});
