// Regra harness/boundaries chamada direto, sem ESLint instalado. A prova com o ESLint real está em kit/e2e/gates.test.mjs.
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

/** Mensagens que a regra dá para `file` importando `source`. */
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

test('barra o mesmo import por caminho relativo e por alias do tsconfig', async (t) => {
  const cases = {
    'ui/ importa a API': [INVOICES + 'ui/table.ts', /ui\/ só importa tipos/, ['../data-access/invoices.api', '@app/features/invoices/data-access/invoices.api', '@features/invoices/data-access/invoices.api']],
    'outra feature': ['src/app/features/orders/page.ts', /arquivos internos de outra/, ['../invoices/invoice-list', '@features/invoices/invoice-list', '@invoices']],
    'core depende de feature': ['src/app/core/x.ts', /não pode depender de features/, ['../features/invoices/invoice-list', '@app/features/invoices/invoice-list']],
    legado: [INVOICES + 'page.ts', /legacy-adapter/, ['../../legacy/old', '@app/legacy/old']],
    'domínio impuro': ['src/app/core/domain/money.ts', /TypeScript puro/, ['../http', '@app/core/http', '@angular/core']],
  };
  for (const [name, [file, message, sources]] of Object.entries(cases)) {
    for (const source of sources) await t.test(name + ': ' + source, () => assert.match(lint(file, source).join(), message));
  }
});

test('aceita os imports corretos por alias', async (t) => {
  for (const [file, source] of [
    [INVOICES + 'ui/table.ts', '@features/invoices/data-access/invoice.model'],
    ['src/app/features/orders/page.ts', '@features/invoices/public-api'],
    [INVOICES + 'old.legacy-adapter.ts', '@app/legacy/old'],
    [INVOICES + 'ui/table.ts', '@ui/button'],
    [INVOICES + 'page.ts', '@angular/core'],
  ]) await t.test(source, () => assert.deepEqual(lint(file, source), []));
});

test('resolve import a partir de baseUrl', () => {
  const options = { baseUrl: resolve(ROOT, 'src') };
  assert.match(lint('src/app/core/x.ts', 'app/features/invoices/invoice-list', { options }).join(), /não pode depender/);
});

test('vale em projects/ e apps/, e em pasta cujo caminho já contém /src/app/', async (t) => {
  for (const base of ['projects/admin/', 'apps/web/']) {
    await t.test(base, () => assert.match(lint(base + INVOICES + 'ui/table.ts', '../data-access/invoices.api').join(), /ui\/ só importa/));
  }
  await t.test('/src/app como raiz do container', () => {
    const root = resolve('/src/app');
    assert.match(lint(INVOICES + 'ui/table.ts', '../data-access/invoices.api', { root }).join(), /ui\/ só importa/);
  });
});

test('sem informação de tipos, continua valendo para caminhos relativos', () => {
  assert.match(lint('src/app/core/x.ts', '../features/a/a', { options: null }).join(), /não pode depender/);
});

test('a pasta de features é a que o projeto declara', async (t) => {
  const features = ['pages'];
  await t.test('barra em pages/', () => {
    assert.match(lint('src/app/pages/orders/page.ts', '../invoices/invoice-list', { features }).join(), /arquivos internos de outra/);
    assert.match(lint('src/app/core/x.ts', '../pages/a/a', { features }).join(), /não pode depender de pages/);
  });
  await t.test('sem declarar, pages/ não é feature', () => {
    assert.deepEqual(lint('src/app/pages/orders/page.ts', '../invoices/invoice-list'), []);
  });
  await t.test('duas pastas de features também não se misturam', () => {
    assert.match(lint('src/app/pages/orders/page.ts', '../../features/orders/x', { features: ['pages', 'features'] }).join(), /arquivos internos de outra/);
  });
});

test('arquivos soltos na raiz da pasta de features formam um conjunto só', async (t) => {
  await t.test('importam uns aos outros', () => {
    assert.deepEqual(lint('src/app/features/entities.ts', './entity-config'), []);
    assert.deepEqual(lint('src/app/features/finance.ts', '@app/features/charges'), []);
  });
  await t.test('mas não entram no interior de uma feature em pasta', () => {
    assert.match(lint('src/app/features/finance.ts', './invoices/ui/table').join(), /arquivos internos de outra/);
    assert.deepEqual(lint('src/app/features/finance.ts', './invoices/public-api'), []);
  });
  await t.test('e core/ continua sem depender deles', () => {
    assert.match(lint('src/app/core/x.ts', '../features/charges').join(), /não pode depender de features/);
  });
});
