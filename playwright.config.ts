import { defineConfig, devices } from '@playwright/test';
import { assertPortFree, E2E_PORT } from './scripts/e2ePort.ts';

const port = E2E_PORT;

// Fail fast on a busy port instead of testing whatever server holds it. Only the runner process
// checks: workers load this config again while the run's own server is up.
if (process.env.TEST_WORKER_INDEX === undefined) assertPortFree(port);

// SPEC 7.2: e2e tests run against the production build.
export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${String(port)}/kalendar-vystavok/`,
    trace: 'on-first-retry',
    // The service worker would serve cached builds across tests; only pwa.spec.ts allows it.
    serviceWorkers: 'block',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /performance\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    // SPEC 7.1 time budgets: run alone, after every other test has finished.
    {
      name: 'performance',
      testMatch: /performance\.spec\.ts/,
      dependencies: ['chromium'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    // Every run builds and serves the current code itself; never reuse a running server.
    command: `npm run build && npx vite preview --port ${String(port)} --strictPort`,
    url: `http://localhost:${String(port)}/kalendar-vystavok/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
