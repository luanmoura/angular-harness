// Lighthouse CI on the production build (run `npm run build:prod` first). Finds the output folder through angular.json.
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

function buildOutput() {
  const { projects } = JSON.parse(readFileSync('angular.json', 'utf8'));
  const [name, app] = Object.entries(projects).find(([, p]) => p.projectType === 'application') ?? [];
  if (!name) throw new Error('No project of type application in angular.json.');
  const configured = app.architect?.build?.options?.outputPath;
  const base = typeof configured === 'object' ? configured.base : (configured ?? join('dist', name));
  const browser = join(base, typeof configured === 'object' ? (configured.browser ?? 'browser') : 'browser');
  return existsSync(browser) ? browser : base;
}

module.exports = {
  ci: {
    collect: {
      staticDistDir: buildOutput(),
      isSinglePageApplication: true,
      url: ['http://localhost/'],
      numberOfRuns: 3,
      settings: { preset: 'desktop', chromeFlags: '--headless=new --no-sandbox' },
    },
    assert: {
      assertions: {
        'categories:performance': ['warn', { minScore: 0.9 }],
        'categories:accessibility': ['error', { minScore: 0.95 }],
        'largest-contentful-paint': ['error', { maxNumericValue: 2500 }],
        'cumulative-layout-shift': ['error', { maxNumericValue: 0.1 }],
        'total-blocking-time': ['error', { maxNumericValue: 200 }],
      },
    },
    // The report stays local and becomes a CI artifact. Never use temporary-public-storage: it publishes the app screen.
    upload: { target: 'filesystem', outputDir: 'reports/lighthouse' },
  },
};
