import { defineConfig } from 'vitest/config';

// Integration suites run against a real PostgreSQL. Fail fast instead of silently skipping,
// and refuse any database that is not clearly a test database.
const databaseUrl = process.env.HOUSEHOLD_INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'HOUSEHOLD_INTEGRATION_DATABASE_URL is required for household integration tests, for example postgresql://ksiegowy:devpassword@localhost:5432/ksiegowy_household_test (see README "Integration tests").'
  );
}
if (!new URL(databaseUrl).pathname.endsWith('_test')) {
  throw new Error('HOUSEHOLD_INTEGRATION_DATABASE_URL must point to a database whose name ends with "_test"; refusing to run integration tests against it.');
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
