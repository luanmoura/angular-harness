import { defineConfig, devices } from '@playwright/test';

const isCI = Boolean(process.env['CI']);
const externalUrl = process.env['BASE_URL'];
const localUrl = 'http://127.0.0.1:4200';

// Visual baselines must be generated in the SAME environment CI runs
// (e.g. the official Playwright container), never on each developer's own laptop.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  // A test that only passes on the second try is flaky and fails CI.
  failOnFlakyTests: isCI,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: externalUrl ?? localUrl,
    trace: 'on-first-retry',
  },
  expect: {
    toHaveScreenshot: { maxDiffPixels: 100, animations: 'disabled' },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Starts the app in production mode; with BASE_URL, tests an environment already deployed.
  webServer: externalUrl
    ? undefined
    : {
        command: 'npm run start -- --configuration production --host 127.0.0.1 --port 4200',
        url: localUrl,
        reuseExistingServer: !isCI,
        timeout: 180_000,
      },
});
