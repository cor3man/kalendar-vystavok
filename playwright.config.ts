import { defineConfig, devices } from '@playwright/test';
import { assertPortFree, E2E_EMULATOR_PORT, E2E_PORT } from './scripts/e2ePort.ts';

// Fail fast on a busy port instead of testing whatever server holds it. Only the runner process
// checks: workers load this config again while the run's own servers are up.
if (process.env.TEST_WORKER_INDEX === undefined) {
  assertPortFree(E2E_PORT);
  assertPortFree(E2E_EMULATOR_PORT);
}

const urlOf = (port: number) => `http://localhost:${String(port)}/kalendar-vystavok/`;

// SPEC 7.2: e2e tests run against the production build; the v2.0 storage, login and offline flows
// against a second build in `emulator` mode, inside `firebase emulators:exec` (npm run test:e2e).
export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: urlOf(E2E_PORT),
    trace: 'on-first-retry',
    // The service worker would serve cached builds across tests; only the specs that test
    // offline start-up allow it.
    serviceWorkers: 'block',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: [/performance\.spec\.ts/, /[\\/]emulator[\\/]/],
      use: { ...devices['Desktop Chrome'] },
    },
    // SPEC 7.1 time budgets: run alone, after every other test has finished.
    {
      name: 'performance',
      testMatch: /performance\.spec\.ts/,
      dependencies: ['chromium'],
      use: { ...devices['Desktop Chrome'] },
    },
    // The emulator specs share one database: one at a time.
    {
      name: 'emulator',
      testDir: 'tests/e2e/emulator',
      workers: 1,
      use: { ...devices['Desktop Chrome'], baseURL: urlOf(E2E_EMULATOR_PORT) },
    },
  ],
  // Every run builds and serves the current code itself; never reuse a running server.
  webServer: [
    {
      command: `npm run build && npx vite preview --port ${String(E2E_PORT)} --strictPort`,
      url: urlOf(E2E_PORT),
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: `npm run build:emulator && npx vite preview --outDir dist-emulator --port ${String(E2E_EMULATOR_PORT)} --strictPort`,
      url: urlOf(E2E_EMULATOR_PORT),
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
