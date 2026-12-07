// Lighthouse CI sobre o build de produção (rode `npm run build:prod` antes). Descobre a pasta de saída pelo angular.json.
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

function buildOutput() {
  const { projects } = JSON.parse(readFileSync('angular.json', 'utf8'));
  const [name, app] = Object.entries(projects).find(([, p]) => p.projectType === 'application') ?? [];
  if (!name) throw new Error('Nenhum projeto do tipo application em angular.json.');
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
    // Relatório fica local e vira artefato do CI. Nunca use temporary-public-storage: ele publica a tela do app.
    upload: { target: 'filesystem', outputDir: 'reports/lighthouse' },
  },
};
