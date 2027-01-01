import { defineConfig } from 'vitest/config';

// Importing the integration config keeps its guard: DATABASE_URL must name a "_test" database.
import integrationConfig from './vitest.integration.config.js';

export default defineConfig({
  test: {
    ...integrationConfig.test,
    include: ['src/**/*.live.test.ts'],
    testTimeout: 300_000
  }
});
