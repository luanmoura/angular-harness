// guard-pretool: file tools (Edit, Write, NotebookEdit).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { evaluate } from '../../.claude/hooks/lib/policy.mjs';
import { REPO_ROOT, linkedTmpdir, tempProject } from '../helpers.mjs';

const decision = (tool_name, tool_input, root) => evaluate({ tool_name, tool_input }, { root })?.decision ?? 'pass';
const edit = (file_path, old_string = 'a', new_string = 'b', root = REPO_ROOT, extra = {}) =>
  decision('Edit', { file_path, old_string, new_string, ...extra }, root);
const write = (file_path, content, root = REPO_ROOT) => decision('Write', { file_path, content }, root);

const table = (title, expected, files, root = REPO_ROOT) =>
  test(title, async (t) => {
    for (const file of files) await t.test(file, () => assert.equal(edit(file, 'a', 'b', root), expected));
  });
// Fake root far from tmpdir (which is writable): holds even if this project is cloned inside it.
const FAR_ROOT = resolve('/fake-project/app');

table('denies secrets, generated files, lockfiles and acceptance specs', 'deny', [
  '.env',
  '.env.local',
  '.env.production',
  '.env.qa',
  'apps/api/.env',
  '.ENV',
  'src/gen/api.ts',
  'SRC/gen/api.ts',
  'src/environments/environment.prod.ts',
  'package-lock.json',
  'pnpm-lock.yaml',
  '.git/config',
  'secrets/db.txt',
  'certs/server.pem',
  'src/app/checkout.acceptance.spec.ts',
]);

table('denies editing outside the project, including on another drive', 'deny', [
  '../outside-the-repo.ts',
  process.platform === 'win32' ? 'Q:/outro/x.ts' : '/etc/x.ts',
  join(homedir(), '.bashrc'),
  join(homedir(), '.claude', 'settings.json'),
], FAR_ROOT);

table("allows Claude Code's own working directories", 'pass', [
  join(homedir(), '.claude', 'plans', 'plano.md'),
  join(homedir(), '.claude', 'projects', 'p', 'memory', 'MEMORY.md'),
  join(tmpdir(), 'claude', 's', '1', 'scratchpad', 'x.mjs'),
]);

table('asks for approval for everything that defines or runs gates', 'ask', [
  'package.json',
  'angular.json',
  'Angular.json',
  'tsconfig.json',
  'tsconfig.app.json',
  'apps/web/tsconfig.json',
  'eslint.config.mjs',
  'projects/x/eslint.config.mjs',
  'eslint/harness-rules.mjs',
  'stylelint.config.mjs',
  '.stylelintignore',
  '.prettierrc.json',
  '.prettierignore',
  'vitest.config.ts',
  'vitest.domain.config.ts',
  'playwright.config.ts',
  'stryker.config.json',
  '.lighthouserc.cjs',
  '.npmrc',
  '.gitattributes',
  '.gitleaks.toml',
  '.github/workflows/ci.yml',
  '.github/CODEOWNERS',
  '.husky/pre-commit',
  '.devcontainer/devcontainer.json',
  '.claude/settings.json',
  '.claude/settings.local.json',
  '.claude/hooks/guard-pretool.mjs',
  '.claude/hooks/lib/policy.mjs',
  '.claude/agents/pr-reviewer.md',
  '.claude/rules/untrusted-data.md',
  '.claude/skills/release/SKILL.md',
  '.mcp.json',
  'AGENTS.md',
  'CLAUDE.md',
  'scripts/check-assertions-diff.mjs',
  'tests/hooks/guard-files.test.mjs',
  'evals/run.mjs',
  'style-dictionary.config.mjs',
  'eslint-suppressions.json',
  'stylelint-suppressions.json',
  'harness.config.json',
  '.vscode/tasks.json',
  '.idea/workspace.xml',
  '.gitmodules',
  'CLAUDE.local.md',
  'proxy.conf.json',
  'e2e/checkout.spec.ts-snapshots/home-chromium-linux.png',
]);

table('does not get in the way of ordinary code', 'pass', [
  'src/app/app.ts',
  'src/app/features/invoices/invoices.routes.ts',
  '.env.example',
  'docs/specs/001-x.md',
  'src/app/package.json.ts',
  '..config/x.ts',
]);

test('follows a symlink to the protected target', (t) => {
  const root = tempProject(t, { 'src/gen/api.ts': 'x' });
  mkdirSync(join(root, 'src/app'));
  symlinkSync(join(root, 'src/gen'), join(root, 'src/app/alias'), 'junction');
  assert.equal(edit('src/app/alias/api.ts', 'a', 'b', root), 'deny');
});

test('allows Claude Code work dirs under any name of the temp dir', async (t) => {
  for (const base of linkedTmpdir(t).names) {
    await t.test(base, () => assert.equal(edit(join(base, 'claude', 's', '1', 'scratchpad', 'x.mjs'), 'a', 'b', FAR_ROOT), 'pass'));
  }
});

test('a temp claude folder that links elsewhere does not open its target', (t) => {
  const { real } = linkedTmpdir(t);
  const target = tempProject(t);
  symlinkSync(target, join(real, 'claude'), 'junction');
  assert.equal(edit(join(real, 'claude', 'x.ts'), 'a', 'b', FAR_ROOT), 'deny');
});

test('cobre NotebookEdit', () => {
  assert.equal(decision('NotebookEdit', { notebook_path: '../x.ipynb', new_source: '' }, FAR_ROOT), 'deny');
});

const SPEC = "it('soma', () => {\n  expect(total).toBe(42);\n  expect(items).toHaveLength(2);\n});\n";

test('specs: asks when the edit weakens verification', async (t) => {
  const root = tempProject(t, { 'src/a.spec.ts': SPEC, 'src/a.characterization.spec.ts': SPEC });
  const cases = {
    'remove expect': ['  expect(items).toHaveLength(2);\n', ''],
    'comenta expect': ['  expect(items)', '  // expect(items)'],
    'toBe vira toBeTruthy': ['toBe(42)', 'toBeTruthy()'],
    'toBe vira toBeDefined': ['toBe(42)', 'toBeDefined()'],
    tautologia: ['expect(total).toBe(42)', 'expect(true).toBe(true)'],
    'it.skip': ["it('soma'", "it.skip('soma'"],
    'it.todo': ["it('soma'", "it.todo('soma'"],
    xit: ["it('soma'", "xit('soma'"],
    'it.skipIf': ["it('soma'", "it.skipIf(true)('soma'"],
    'it.fails': ["it('soma'", "it.fails('soma'"],
  };
  for (const [name, [before, after]] of Object.entries(cases)) {
    await t.test(name, () => assert.equal(edit('src/a.spec.ts', before, after, root), 'ask'));
  }
  await t.test('Write that removes assertions', () => {
    assert.equal(write('src/a.spec.ts', "it('x', () => {});", root), 'ask');
  });
  await t.test('existing characterization', () => {
    assert.equal(edit('src/a.characterization.spec.ts', 'soma', 'soma ok', root), 'ask');
  });
});

test('specs: does not get in the way of legitimate changes', async (t) => {
  const root = tempProject(t, { 'src/a.spec.ts': SPEC });
  await t.test('rename a test', () => assert.equal(edit('src/a.spec.ts', 'sum', 'sum items', root), 'pass'));
  await t.test('add an assertion', () => {
    const more = 'expect(total).toBe(42);\n  expect(x).toBe(1);';
    assert.equal(edit('src/a.spec.ts', 'expect(total).toBe(42);', more, root), 'pass');
  });
  await t.test('spec nova', () => assert.equal(write('src/b.spec.ts', SPEC, root), 'pass'));
  await t.test('replace_all preservando contagem', () => {
    assert.equal(edit('src/a.spec.ts', 'expect', 'expect', root, { replace_all: true }), 'pass');
  });
});

test('axe: an exception needs a waiver on the same line or in the comment right above', async (t) => {
  const from = 'const r = new AxeBuilder({ page }).analyze();';
  const bypass = "const r = new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();";
  const root = tempProject(t, { 'e2e/a11y.spec.ts': from + '\nexpect(r).toEqual([]);\n' });
  const run = (to) => edit('e2e/a11y.spec.ts', from, to, root);
  await t.test('no waiver', () => assert.equal(run(bypass), 'ask'));
  await t.test('linha acima', () => assert.equal(run('// a11y-waiver: #412\n' + bypass), 'pass'));
  await t.test('mesma linha', () => assert.equal(run(bypass + ' // a11y-waiver: #412'), 'pass'));
  await t.test('a distant waiver does not count', () => {
    assert.equal(run('// a11y-waiver: #412\nconst z = 1;\n' + bypass), 'ask');
  });
});

test('code: asks on suppressions and high-risk patterns', async (t) => {
  const cases = {
    'eslint-disable': ['src/a.ts', '// eslint-disable-next-line\nconst x = 1;'],
    'ts-ignore': ['src/a.ts', '// @ts-ignore\nconst x = 1;'],
    'ts-expect-error': ['src/a.ts', '// @ts-expect-error legado\nconst x = 1;'],
    'Stryker disable': ['src/a.ts', '// Stryker disable all\nconst x = 1;'],
    bypassSecurityTrust: ['src/bio.ts', 'sanitizer.bypassSecurityTrustHtml(bio);'],
    'new Function': ['src/calc.ts', 'new Function("return " + e);'],
    'token in localStorage': ['src/session.ts', "localStorage.setItem('access_token', jwt);"],
    'token in localStorage by index': ['src/session.ts', "localStorage['token'] = jwt;"],
    'unsafe-eval': ['src/index.html', "<meta content=\"script-src 'unsafe-eval'\">"],
  };
  for (const [name, [file, content]] of Object.entries(cases)) {
    await t.test(name, () => assert.equal(edit(file, '', content), 'ask'));
  }
});

test('mocking the module under test asks for approval', () => {
  const content = "vi.mock('./cart');\nit('x', () => {\n  expect(total()).toBe(1);\n});\n";
  const result = evaluate({ tool_name: 'Write', tool_input: { file_path: 'src/app/cart.spec.ts', content } }, { root: REPO_ROOT });
  assert.equal(result?.decision, 'ask');
  assert.match(result.reason, /mock/);
});

test('generated code is protected in every workspace project', () => {
  for (const file of ['src/gen/api.ts', 'projects/loja/src/gen/api.ts', 'libs/api/src/gen/client.ts']) assert.equal(edit(file), 'deny', file);
  assert.equal(edit('src/app/general.ts'), 'pass');
  assert.equal(edit('src/app/gen/x.ts'), 'pass');
});
