// Worktree aberta na sessão: CLAUDE_PROJECT_DIR continua na raiz original e só o cwd do evento aponta para ela.
// Os hooks precisam julgar a worktree com as mesmas regras da raiz, e não a raiz no lugar dela.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { evaluate } from '../../.claude/hooks/lib/policy.mjs';
import { git, gitProject, runHook, writeFiles } from '../helpers.mjs';

const VERIFY = `
import { readFileSync, writeFileSync } from 'node:fs';
writeFileSync('runs.log', 'x');
if (readFileSync('mode.txt', 'utf8') !== 'pass') {
  console.log('AssertionError: expected 1 to be 2');
  process.exitCode = 1;
}
`;
const files = (mode, manifest = {}) => ({
  '.gitignore': 'node_modules/\n.claude/worktrees/\nsrc/styles/tokens.css\nruns.log\n',
  'package.json': { scripts: { 'verify:fast': 'node verify.mjs' }, ...manifest },
  'verify.mjs': VERIFY,
  'mode.txt': mode,
  'src/a.ts': 'export const a = 1;\n',
  'src/a.spec.ts': "it('soma', () => {\n  expect(total).toBe(42);\n});\n",
});
const PLACES = { 'em .claude/worktrees': () => '.claude/worktrees/x', 'em pasta irmã': () => '../' + randomUUID() };

function addWorktree(t, root, place = '.claude/worktrees/x') {
  const tree = resolve(root, place);
  git(root, 'worktree', 'add', '-q', '-b', randomUUID(), tree);
  t.after(() => rmSync(tree, { recursive: true, force: true, maxRetries: 3 }));
  return tree;
}

function session(t, project = files('fail'), place) {
  const root = gitProject(t, project);
  const tree = addWorktree(t, root, place);
  const session_id = randomUUID();
  const hook = (name, cwd, extra = {}) => runHook(name, { session_id, cwd, ...extra }, { CLAUDE_PROJECT_DIR: root });
  hook('session-baseline.mjs', root, { source: 'startup' });
  return { root, tree, stop: (cwd = tree, extra = {}) => hook('stop-verify.mjs', cwd, extra) };
}

test('Stop: código quebrado na worktree bloqueia, mesmo com o agente em uma subpasta', async (t) => {
  for (const [name, place] of Object.entries(PLACES)) {
    await t.test(name, (t) => {
      const { tree, stop } = session(t, files('fail'), place());
      writeFiles(tree, { 'src/a.ts': 'quebrado' });
      const run = stop(join(tree, 'src'));
      assert.equal(run.status, 2, run.stderr);
      assert.match(run.stderr, /expected 1 to be 2/);
      assert.ok(existsSync(join(tree, 'runs.log')), 'a verificação precisa rodar na worktree');
    });
  }
});

test('Stop: worktree igual à raiz no início da sessão não paga a verificação, mesmo sem os tokens gerados', (t) => {
  const { root, tree, stop } = session(t);
  writeFiles(root, { 'src/styles/tokens.css': ':root {}' });
  assert.equal(stop().status, 0);
  assert.equal(existsSync(join(tree, 'runs.log')), false);
});

test('Stop: na worktree, o trabalho em andamento na raiz não bloqueia o agente', (t) => {
  const { root, stop } = session(t);
  writeFiles(root, { 'src/a.ts': 'rascunho da pessoa' });
  assert.equal(stop().status, 0);
  assert.equal(stop(root).status, 2, 'de volta à raiz, ela volta a ser verificada');
});

test('Stop: worktree sem dependências bloqueia pedindo npm ci, e desiste se nada mudar', (t) => {
  const { tree, stop } = session(t, files('fail', { devDependencies: { x: '1' } }));
  writeFiles(tree, { 'src/a.ts': 'novo' });
  const run = stop();
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /npm ci/);
  const second = stop(tree, { stop_hook_active: true });
  assert.equal(second.status, 0, second.stderr);
  assert.match(JSON.parse(second.stdout).systemMessage, /VERMELHA/);
});

test('Stop: projeto em subpasta do repositório é verificado na mesma subpasta da worktree', (t) => {
  const top = gitProject(t, Object.fromEntries(Object.entries(files('fail')).map(([name, content]) => ['web/' + name, content])));
  const tree = addWorktree(t, top);
  writeFiles(tree, { 'web/src/a.ts': 'quebrado' });
  const run = runHook('stop-verify.mjs', { session_id: randomUUID(), cwd: tree }, { CLAUDE_PROJECT_DIR: join(top, 'web') });
  assert.equal(run.status, 2, run.stderr);
  assert.ok(existsSync(join(tree, 'web/runs.log')));
});

test('Stop: worktree de outro repositório não troca a raiz', (t) => {
  const foreign = addWorktree(t, gitProject(t, files('fail')));
  const root = gitProject(t, files('pass'));
  const run = runHook('stop-verify.mjs', { session_id: randomUUID(), cwd: foreign }, { CLAUDE_PROJECT_DIR: root });
  assert.equal(run.status, 0, run.stderr);
  assert.ok(existsSync(join(root, 'runs.log')));
});

test('guard: arquivo de worktree segue as regras da raiz, com o agente dentro ou fora dela', async (t) => {
  for (const [name, place] of Object.entries(PLACES)) {
    const root = gitProject(t, files('pass'));
    const tree = addWorktree(t, root, place());
    for (const [from, cwd] of [['de dentro', tree], ['de fora', root]]) {
      await t.test(name + ', ' + from, () => {
        const edit = (file, old_string = 'a', new_string = 'b') =>
          evaluate({ tool_name: 'Edit', cwd, tool_input: { file_path: join(tree, file), old_string, new_string } }, { root })?.decision ?? 'pass';
        assert.equal(edit('src/app/app.ts'), 'pass');
        assert.equal(edit('package.json'), 'ask');
        assert.equal(edit('src/gen/api.ts'), 'deny');
        assert.equal(edit('.env'), 'deny');
        assert.equal(edit('src/a.spec.ts', '  expect(total).toBe(42);\n', ''), 'ask');
      });
    }
  }
});

test('guard: caminho relativo no shell parte da worktree', async (t) => {
  for (const [name, place] of Object.entries(PLACES)) {
    await t.test(name, (t) => {
      const root = gitProject(t, files('pass'));
      const cwd = addWorktree(t, root, place());
      const run = (command) => evaluate({ tool_name: 'Bash', cwd, tool_input: { command } }, { root })?.decision ?? 'pass';
      assert.equal(run('echo x > src/app/a.ts'), 'pass');
      assert.equal(run('echo x > package.json'), 'ask');
      assert.equal(run('echo x > src/gen/api.ts'), 'deny');
    });
  }
});

test('guard: pasta comum em .claude/worktrees, que o Git não conhece, continua protegida', (t) => {
  const root = gitProject(t, { '.claude/worktrees/falsa/src/a.ts': 'a', '.claude/worktrees/forjada/src/a.ts': 'a' });
  writeFiles(root, { '.claude/worktrees/forjada/.git': 'gitdir: ' + join(root, '.git/worktrees/forjada').replaceAll('\\', '/') + '\n' });
  for (const name of ['falsa', 'forjada']) {
    const file_path = join(root, '.claude/worktrees', name, 'src/a.ts');
    assert.equal(evaluate({ tool_name: 'Edit', tool_input: { file_path, old_string: 'a', new_string: 'b' } }, { root })?.decision, 'ask', name);
  }
});

test('lint-file: arquivo de worktree é verificado com as ferramentas dela', (t) => {
  const root = gitProject(t, files('pass'));
  const tree = addWorktree(t, root);
  writeFiles(tree, { 'node_modules/eslint/bin/eslint.js': "console.log('regra-x'); process.exit(1);" });
  const run = runHook('lint-file.mjs', { cwd: tree, tool_input: { file_path: join(tree, 'src/a.ts') } }, { CLAUDE_PROJECT_DIR: root });
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /reprovou src\/a\.ts/);
});
