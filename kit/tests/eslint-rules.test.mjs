// The harness/boundaries rule called directly, without ESLint installed. The proof with real ESLint is in kit/e2e/gates.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import plugin from '../../config/eslint/harness-rules.mjs';

const ROOT = resolve('/repo');
const PATHS = {
  '@app/*': ['./src/app/*'],
  '@features/*': ['src/app/features/*'],
  '@invoices': ['src/app/features/invoices/index.ts'],
  '@ui/*': ['libs/ui/src/*'],
};

/** Messages the rule gives for `file` importing `source`. */
function lint(file, source, { options = { paths: PATHS, pathsBasePath: ROOT }, root = ROOT, features } = {}) {
  const found = [];
  const visitor = plugin.rules.boundaries.create({
    filename: resolve(root, file),
    cwd: root,
    options: features ? [{ features }] : [],
    sourceCode: { parserServices: options ? { program: { getCompilerOptions: () => options } } : {} },
    report: ({ data }) => found.push(data.reason),
  });
  visitor.ImportDeclaration?.({ source: { value: source } });
  return found;
}
const INVOICES = 'src/app/features/invoices/';

test('blocks the same import by relative path and by tsconfig alias', async (t) => {
  const cases = {
    'ui/ imports the API': [INVOICES + 'ui/table.ts', /ui\/ only imports types/, ['../data-access/invoices.api', '@app/features/invoices/data-access/invoices.api', '@features/invoices/data-access/invoices.api']],
    'another feature': ['src/app/features/orders/page.ts', /another feature's internal files/, ['../invoices/invoice-list', '@features/invoices/invoice-list', '@invoices']],
    'core depends on a feature': ['src/app/core/x.ts', /cannot depend on features/, ['../features/invoices/invoice-list', '@app/features/invoices/invoice-list']],
    legacy: [INVOICES + 'page.ts', /legacy-adapter/, ['../../legacy/old', '@app/legacy/old']],
    'impure domain': ['src/app/core/domain/money.ts', /pure TypeScript/, ['../http', '@app/core/http', '@angular/core']],
  };
  for (const [name, [file, message, sources]] of Object.entries(cases)) {
    for (const source of sources) await t.test(name + ': ' + source, () => assert.match(lint(file, source).join(), message));
  }
});

test('accepts the correct imports by alias', async (t) => {
  for (const [file, source] of [
    [INVOICES + 'ui/table.ts', '@features/invoices/data-access/invoice.model'],
    ['src/app/features/orders/page.ts', '@features/invoices/public-api'],
    [INVOICES + 'old.legacy-adapter.ts', '@app/legacy/old'],
    [INVOICES + 'ui/table.ts', '@ui/button'],
    [INVOICES + 'page.ts', '@angular/core'],
  ]) await t.test(source, () => assert.deepEqual(lint(file, source), []));
});

test('resolves an import from baseUrl', () => {
  const options = { baseUrl: resolve(ROOT, 'src') };
  assert.match(lint('src/app/core/x.ts', 'app/features/invoices/invoice-list', { options }).join(), /cannot depend/);
});

test('applies in projects/ and apps/, and in a folder whose path already contains /src/app/', async (t) => {
  for (const base of ['projects/admin/', 'apps/web/']) {
    await t.test(base, () => assert.match(lint(base + INVOICES + 'ui/table.ts', '../data-access/invoices.api').join(), /ui\/ only imports/));
  }
  await t.test('/src/app as the container root', () => {
    const root = resolve('/src/app');
    assert.match(lint(INVOICES + 'ui/table.ts', '../data-access/invoices.api', { root }).join(), /ui\/ only imports/);
  });
});

test('without type information, still applies to relative paths', () => {
  assert.match(lint('src/app/core/x.ts', '../features/a/a', { options: null }).join(), /cannot depend/);
});

test('the features folder is the one the project declares', async (t) => {
  const features = ['pages'];
  await t.test('blocks in pages/', () => {
    assert.match(lint('src/app/pages/orders/page.ts', '../invoices/invoice-list', { features }).join(), /another feature's internal files/);
    assert.match(lint('src/app/core/x.ts', '../pages/a/a', { features }).join(), /cannot depend on pages/);
  });
  await t.test('without a declaration, pages/ is not a feature', () => {
    assert.deepEqual(lint('src/app/pages/orders/page.ts', '../invoices/invoice-list'), []);
  });
  await t.test('two features folders do not mix either', () => {
    assert.match(lint('src/app/pages/orders/page.ts', '../../features/orders/x', { features: ['pages', 'features'] }).join(), /another feature's internal files/);
  });
});

test('loose files at the root of the features folder form a single set', async (t) => {
  await t.test('they import each other', () => {
    assert.deepEqual(lint('src/app/features/entities.ts', './entity-config'), []);
    assert.deepEqual(lint('src/app/features/finance.ts', '@app/features/charges'), []);
  });
  await t.test('but do not reach inside a feature folder', () => {
    assert.match(lint('src/app/features/finance.ts', './invoices/ui/table').join(), /another feature's internal files/);
    assert.deepEqual(lint('src/app/features/finance.ts', './invoices/public-api'), []);
  });
  await t.test('and core/ still does not depend on them', () => {
    assert.match(lint('src/app/core/x.ts', '../features/charges').join(), /cannot depend on features/);
  });
});
