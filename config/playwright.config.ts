import { defineConfig, devices } from '@playwright/test';

const isCI = Boolean(process.env['CI']);
const externalUrl = process.env['BASE_URL'];
const localUrl = 'http://127.0.0.1:4200';

// As baselines visuais devem ser geradas no MESMO ambiente que o CI executa
// (ex.: container oficial do Playwright), nunca no laptop individual de cada dev.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  // Um teste que só passa na segunda tentativa é instável e reprova o CI.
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
  // Sobe o app em modo de produção; com BASE_URL, testa um ambiente já publicado.
  webServer: externalUrl
    ? undefined
    : {
        command: 'npm run start -- --configuration production --host 127.0.0.1 --port 4200',
        url: localUrl,
        reuseExistingServer: !isCI,
        timeout: 180_000,
      },
});
