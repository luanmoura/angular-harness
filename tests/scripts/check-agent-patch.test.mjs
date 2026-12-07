// Fronteira entre o job do agente (sem escrita no GitHub) e o job que publica: só passa diff inofensivo de aplicação.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, gitProject, runNode, tempProject, writeFiles } from '../helpers.mjs';

const BASE = { 'src/app/a.ts': 'export const a = 1;\n', 'package.json': '{}\n', 'scripts/x.mjs': '// gate\n' };

/** Gera o patch em um clone (o "job do agente") e o valida em outro (o "job que publica"). */
function check(t, change, env = {}) {
  const agent = gitProject(t, BASE);
  change(agent);
  git(agent, 'add', '-A');
  const patch = join(tempProject(t), 'agent.patch');
  writeFileSync(patch, git(agent, 'diff', '--cached', '--binary', 'HEAD'));
  const publisher = gitProject(t, BASE);
  const run = runNode('scripts/check-agent-patch.mjs', [patch], { cwd: publisher, env: { ...process.env, ...env } });
  return { ...run, staged: git(publisher, 'diff', '--cached', '--name-only').trim() };
}

const files = (map) => (dir) => writeFiles(dir, map);

test('aceita mudança de aplicação e a deixa pronta para commit', (t) => {
  const run = check(t, files({ 'src/app/a.ts': 'export const a = 2;\n', 'src/app/a.spec.ts': "it('a', () => undefined);\n" }));
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.staged.split('\n'), ['src/app/a.spec.ts', 'src/app/a.ts']);
});

test('recusa caminhos que definem ou executam gates, e segredos', async (t) => {
  for (const file of ['package.json', 'package-lock.json', 'scripts/x.mjs', '.github/workflows/ci.yml', '.claude/settings.json', 'eslint.config.mjs', '.env', '.husky/pre-commit', '.gitattributes']) {
    await t.test(file, () => {
      const run = check(t, files({ [file]: 'mudou\n' }));
      assert.equal(run.status, 1);
      assert.ok(run.stderr.includes(file), run.stderr);
    });
  }
});

test('recusa tudo que não é código de aplicação, mesmo sem regra específica para o caminho', async (t) => {
  const outside = [
    '.vscode/tasks.json',
    'style-dictionary.config.mjs',
    '.gitmodules',
    'Makefile',
    'Dockerfile',
    'proxy.conf.json',
    'CLAUDE.local.md',
    '.claude/agent-memory/pr-reviewer/MEMORY.md',
    'docs/nota.md',
    'srcx/a.ts',
    'src/app/.vscode/tasks.json',
  ];
  for (const file of outside) {
    await t.test(file, () => {
      const run = check(t, files({ [file]: 'mudou\n' }));
      assert.equal(run.status, 1);
      assert.ok(run.stderr.includes(file), run.stderr);
    });
  }
});

test('aceita código nas demais raízes de um monorepo', (t) => {
  const run = check(t, files({ 'libs/ui/src/a.ts': 'a\n', 'projects/x/src/app/a.ts': 'a\n', 'apps/web/src/app/a.ts': 'a\n', 'e2e/a.spec.ts': 'a\n' }));
  assert.equal(run.status, 0, run.stderr);
});

test('mover um arquivo protegido para fora conta como mexer nele', (t) => {
  const run = check(t, (dir) => git(dir, 'mv', 'scripts/x.mjs', 'src/app/x.mjs'));
  assert.equal(run.status, 1);
  assert.match(run.stderr, /scripts\/x\.mjs/);
});

test('recusa symlink, submódulo e arquivo executável', async (t) => {
  // update-index cria a entrada sem depender de permissão de symlink no Windows.
  for (const mode of ['120000', '160000', '100755']) {
    await t.test(mode, () => {
      const agent = gitProject(t, BASE);
      const blob = mode === '160000' ? '1'.repeat(40) : git(agent, 'rev-parse', 'HEAD:src/app/a.ts').trim();
      git(agent, 'update-index', '--add', '--cacheinfo', mode + ',' + blob + ',src/app/link');
      const patch = join(tempProject(t), 'agent.patch');
      writeFileSync(patch, git(agent, 'diff', '--cached', '--binary', 'HEAD'));
      const run = runNode('scripts/check-agent-patch.mjs', [patch], { cwd: gitProject(t, BASE) });
      assert.equal(run.status, 1);
      assert.match(run.stderr, /src\/app\/link/);
    });
  }
});

test('recusa patch vazio e patch grande demais', (t) => {
  assert.match(check(t, () => {}).stderr, /vazio/);
  const big = check(t, files({ 'src/app/b.ts': 'x\n'.repeat(50) }), { MAX_PATCH_LINES: '40' });
  assert.equal(big.status, 1);
  assert.match(big.stderr, /50 linhas/);
});

test('recusa patch que não aplica', (t) => {
  const patch = join(tempProject(t), 'agent.patch');
  writeFileSync(patch, 'lixo\n');
  assert.equal(runNode('scripts/check-agent-patch.mjs', [patch], { cwd: gitProject(t, BASE) }).status, 1);
});
