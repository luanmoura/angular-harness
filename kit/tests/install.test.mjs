// Instalador: idempotente, mostra antes de escrever e nunca sobrescreve o que é do projeto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { harnessConfig, readJsonc } from '../../scripts/lib/project.mjs';
import { REPO_ROOT, runNode, tempProject, writeFiles } from '../../tests/helpers.mjs';

const app = (t, overrides = {}) => {
  const dir = tempProject(t);
  cpSync(join(REPO_ROOT, 'fixtures/app'), dir, { recursive: true, filter: (src) => !/node_modules|dist|\.angular/.test(src) });
  writeFiles(dir, overrides);
  return dir;
};
const install = (dir, ...flags) => runNode('kit/install.mjs', [dir, ...flags]);
const json = (dir, file) => JSON.parse(readFileSync(join(dir, file), 'utf8'));

test('sem --apply só mostra o plano', (t) => {
  const dir = app(t);
  const before = readFileSync(join(dir, 'package.json'), 'utf8');
  const run = install(dir);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /eslint\.config\.mjs/);
  assert.equal(existsSync(join(dir, '.claude')), false);
  assert.equal(readFileSync(join(dir, 'package.json'), 'utf8'), before);
});

test('--apply instala o harness e não leva o que é só do kit', (t) => {
  const dir = app(t);
  const run = install(dir, '--apply');
  assert.equal(run.status, 0, run.stderr);
  for (const file of [
    'AGENTS.md', 'CLAUDE.md', '.mcp.json', '.claude/settings.json', '.claude/hooks/lib/policy.mjs', '.github/workflows/ci.yml',
    '.github/workflows/agent-task.yml', '.github/CODEOWNERS', '.husky/pre-commit', 'eslint.config.mjs', 'eslint/harness-rules.mjs',
    'stylelint.config.mjs', 'playwright.config.ts', 'vitest.domain.config.ts', 'stryker.config.json', '.lighthouserc.cjs',
    'style-dictionary.config.mjs', 'tokens/tokens.tokens.json', 'scripts/typecheck.mjs', 'tests/hooks/settings.test.mjs', 'e2e/a11y.spec.ts',
    'src/app/core/observability/telemetry-error.handler.ts', 'docs/adr/README.md', 'harness.config.json',
  ]) assert.ok(existsSync(join(dir, file)), file);
  for (const file of ['AGENTS.md', 'CLAUDE.md']) {
    assert.equal(readFileSync(join(dir, file), 'utf8'), readFileSync(join(REPO_ROOT, 'config/instructions', file), 'utf8'), file + ' do projeto, não o do kit');
  }
  for (const file of ['kit', 'fixtures', 'evals', 'config', '.claude/settings.local.json', '.github/workflows/kit.yml']) {
    assert.ok(!existsSync(join(dir, file)), file);
  }
});

test('mescla package.json, tsconfig, angular.json e .gitignore preservando o que existe', (t) => {
  const dir = app(t);
  install(dir, '--apply');

  const pkg = json(dir, 'package.json');
  assert.equal(pkg.name, 'harness-fixture');
  assert.equal(pkg.scripts.ng, 'ng');
  assert.equal(pkg.scripts.typecheck, 'node scripts/typecheck.mjs');
  assert.ok(pkg.devDependencies.eslint && pkg.devDependencies['@angular/cli']);
  assert.ok(pkg['lint-staged']);

  assert.match(readFileSync(join(dir, 'tsconfig.json'), 'utf8'), /To learn more about Angular/, 'comentários ficam');
  const ts = readJsonc(join(dir, 'tsconfig.json'));
  assert.equal(ts.compilerOptions.noUncheckedIndexedAccess, true);
  assert.equal(ts.compilerOptions.target, 'ES2022');
  assert.equal(ts.angularCompilerOptions.extendedDiagnostics.defaultCategory, 'error');
  assert.equal(ts.references.length, 2);

  const [budget] = json(dir, 'angular.json').projects['harness-fixture'].architect.build.configurations.production.budgets;
  assert.equal(budget.maximumError, '500kb');
  assert.match(readFileSync(join(dir, '.gitignore'), 'utf8'), /settings\.local\.json/);
});

test('arquivo do projeto que difere do kit é mantido e relatado', (t) => {
  const dir = app(t, { 'AGENTS.md': 'meu guia', 'eslint.config.js': 'export default [];' });
  const run = install(dir, '--apply');
  assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), 'meu guia');
  assert.ok(!existsSync(join(dir, 'eslint.config.mjs')), 'duas configs de ESLint competiriam');
  assert.match(run.stdout, /CONFLITO.*AGENTS\.md/);
  assert.match(run.stdout, /CONFLITO.*eslint\.config\.js/);
  assert.equal(run.status, 2);
});

test('script com o mesmo nome e conteúdo diferente é mantido e relatado', (t) => {
  const dir = app(t);
  const pkg = json(dir, 'package.json');
  pkg.scripts.verify = 'meu verify';
  writeFiles(dir, { 'package.json': pkg });
  const run = install(dir, '--apply');
  assert.equal(json(dir, 'package.json').scripts.verify, 'meu verify');
  assert.match(run.stdout, /CONFLITO.*verify/);
});

test('rodar de novo não muda nada', (t) => {
  const dir = app(t);
  install(dir, '--apply');
  const snapshot = ['package.json', 'tsconfig.json', 'angular.json', '.gitignore'].map((f) => readFileSync(join(dir, f), 'utf8'));
  const again = install(dir, '--apply');
  assert.equal(again.status, 0, again.stdout);
  assert.deepEqual(['package.json', 'tsconfig.json', 'angular.json', '.gitignore'].map((f) => readFileSync(join(dir, f), 'utf8')), snapshot);
  assert.match(again.stdout, /Nada a fazer/);
});

test('recusa alvo que não é um app Angular', (t) => {
  const run = install(tempProject(t, { 'package.json': '{}' }), '--apply');
  assert.equal(run.status, 1);
  assert.match(run.stderr, /angular\.json/);
});

test('harness.config.json instalado é igual aos padrões do código', (t) => {
  assert.deepEqual(json(REPO_ROOT, 'config/harness.config.json'), harnessConfig(tempProject(t)));
});

const production = (dir) => json(dir, 'angular.json').projects['harness-fixture'].architect.build.configurations.production;
/** O app de referência com os budgets de produção trocados. */
const appWithBudgets = (t, budgets) => {
  const dir = app(t);
  const workspace = json(dir, 'angular.json');
  workspace.projects['harness-fixture'].architect.build.configurations.production.budgets = budgets;
  writeFiles(dir, { 'angular.json': workspace });
  return dir;
};

test('budgets do projeto ficam, mas a diferença aparece como conflito até alguém aceitar', (t) => {
  const loose = [{ type: 'initial', maximumWarning: '2MB', maximumError: '5MB' }];
  const dir = appWithBudgets(t, loose);
  const run = install(dir, '--apply');
  assert.deepEqual(production(dir).budgets, loose);
  assert.match(run.stdout, /CONFLITO.*budgets de harness-fixture.*5MB/);
  assert.match(install(dir, '--apply').stdout, /CONFLITO.*budgets/, 'continua pendente');
  install(dir, '--apply', '--accept-conflicts');
  assert.doesNotMatch(install(dir).stdout, /CONFLITO/);
});

test('budgets ausentes ou no padrão do CLI recebem os do kit', async (t) => {
  for (const budgets of [undefined, [], [{ type: 'initial', maximumWarning: '500kB', maximumError: '1MB' }]]) {
    await t.test(JSON.stringify(budgets) ?? 'sem budgets', (t) => {
      const dir = appWithBudgets(t, budgets);
      const run = install(dir, '--apply');
      assert.equal(run.status, 0, run.stdout);
      assert.equal(production(dir).budgets[0].maximumError, '500kb');
    });
  }
});

test('avisa quando as features ficam em uma pasta que as regras de camadas não conhecem', (t) => {
  const pages = app(t, { 'src/app/pages/home/home.ts': 'export const home = 1;\n' });
  rmSync(join(pages, 'src/app/features'), { recursive: true });
  const run = install(pages, '--apply');
  assert.match(run.stdout, /NOTA.*src\/app\/features.*harness\.config\.json/);
  writeFiles(pages, { 'harness.config.json': { ...harnessConfig(pages), features: ['pages'] } });
  assert.doesNotMatch(install(pages).stdout, /NOTA.*features/);
  assert.doesNotMatch(install(app(t)).stdout, /NOTA.*features/);
});

test('.gitattributes: hook do Husky com CRLF não executa; as linhas do projeto ficam', (t) => {
  const dir = app(t, { '.gitattributes': '*.png binary\n' });
  install(dir, '--apply');
  const text = readFileSync(join(dir, '.gitattributes'), 'utf8');
  assert.match(text, /^\*\.png binary$/m);
  assert.match(text, /^\.husky\/\*\* text eol=lf$/m);
  install(dir, '--apply');
  assert.equal(readFileSync(join(dir, '.gitattributes'), 'utf8'), text);
});
