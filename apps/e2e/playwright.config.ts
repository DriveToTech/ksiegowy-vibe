import { defineConfig, devices } from '@playwright/test';

const isCI = !!process.env.CI;
const useStatementImportApi = process.env.STATEMENT_IMPORT_E2E === 'true';
const isVisualRegression = process.env.VISUAL_REGRESSION === 'true';
const e2eAppPort = 3200;
const e2eApiPort = 3199;
const projects = [
  {
    name: 'chromium',
    use: { ...devices['Desktop Chrome'] },
  },
  ...(isVisualRegression
    ? [
        {
          name: 'chromium-linux',
          testMatch: /(dashboard|invoices-visual|advisor-visual)\.spec\.ts/,
          use: { ...devices['Desktop Chrome'] },
        },
      ]
    : []),
];

export default defineConfig({
  testDir: './tests',
  // The real API of the statement import run has no violation list.
  globalTeardown: useStatementImportApi ? undefined : './response-contract-teardown.ts',
  snapshotPathTemplate: '{testDir}/{testFileDir}/{testFileName}-snapshots/{arg}-{projectName}{ext}',
  // The mock API keeps mutable fixture maps in one process. A single worker keeps
  // mutation tests isolated without multiplying the browser project matrix.
  fullyParallel: false,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: Number(process.env.E2E_WORKERS ?? 1),
  reporter: isCI ? [['html', { open: 'never' }], ['github']] : [['html', { open: 'on-failure' }]],
  expect: { toHaveScreenshot: { stylePath: './tests/fixtures/visual-stability.css' } },
  use: {
    baseURL: `http://localhost:${e2eAppPort}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects,
  webServer: [
    {
      command: useStatementImportApi
        ? 'pnpm --filter @ksiegowy/api exec tsx tests/statement-import-server.ts'
        // The mock loads the schemas from the built package, so build it first to never check against stale ones.
        : 'pnpm --filter @ksiegowy/types build && node mock-api/server.js',
      url: `http://localhost:${e2eApiPort}/health`,
      reuseExistingServer: false,
      env: useStatementImportApi ? {
        NODE_ENV: 'test',
        JWT_SECRET: 'statement-import-browser-signing-secret',
        JWT_REFRESH_SECRET: 'statement-import-browser-refresh-secret',
        CORS_ORIGIN: `http://localhost:${e2eAppPort}`,
      } : { MOCK_API_PORT: String(e2eApiPort) },
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      // A production build, compiled with the mock API URL for browser-side NEXT_PUBLIC_* values. Do not switch
      // to `next dev`: its on-demand compilation eats the test budget on first visits, and its hot updates can
      // force a full page reload that silently drops an in-flight client navigation.
      command: `pnpm --filter @ksiegowy/web exec next build --webpack && pnpm --filter @ksiegowy/web exec next start -p ${e2eAppPort}`,
      url: `http://localhost:${e2eAppPort}`,
      reuseExistingServer: false,
      // Server startup includes the build.
      timeout: 300_000,
      env: {
        NEXT_DIST_DIR: isVisualRegression ? '.next-visual' : '.next',
        // Equals the API's CORS_ORIGIN: the web server sends it as Origin on its own calls to the API.
        APP_URL: `http://localhost:${e2eAppPort}`,
        API_URL: `http://localhost:${e2eApiPort}`,
        NEXT_PUBLIC_API_URL: `http://localhost:${e2eApiPort}`,
      },
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
