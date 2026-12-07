// O kit segue as próprias regras: tem instruções e verify dele, e o doctor distingue o que é do kit do que vai para os projetos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, runHook, runNode, tempProject, writeFiles } from '../../tests/helpers.mjs';

const INSTRUCTIONS = 'config/instructions/';
const read = (file, dir = REPO_ROOT) => readFileSync(join(dir, file), 'utf8');
const append = (file, text) => (dir) => writeFileSync(join(dir, file), read(file, dir) + text);

function doctor(t, mutate = () => {}) {
  const dir = tempProject(t);
  for (const item of ['.claude', '.mcp.json', 'AGENTS.md', 'CLAUDE.md', 'package.json', 'docs', 'scripts', 'tests', '.github', '.devcontainer', '.husky', '.gitignore', 'config', 'kit', 'evals']) {
    cpSync(join(REPO_ROOT, item), join(dir, item), { recursive: true });
  }
  rmSync(join(dir, '.claude/settings.local.json'), { force: true });
  mutate(dir);
  return runNode('scripts/harness-doctor.mjs', ['--skip-tests'], { cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
}

test('a raiz tem verify próprio, sem dependências npm', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.private, true);
  assert.equal(pkg.dependencies ?? pkg.devDependencies, undefined);
  assert.match(pkg.scripts['verify:fast'], /tests\/\*\*.*kit\/tests/);
  assert.match(pkg.scripts.verify, /verify:fast.*harness-doctor/);
  assert.match(read('.github/workflows/kit.yml'), /run: npm run verify$/m, 'o CI roda o mesmo comando');
});

test('as instruções da raiz são do kit; as do projeto ficam em config/', () => {
  assert.doesNotMatch(read('AGENTS.md'), /src\/app\/|ng serve|httpResource/);
  assert.match(read(INSTRUCTIONS + 'AGENTS.md'), /httpResource/);
  assert.match(read(INSTRUCTIONS + 'CLAUDE.md'), /^@AGENTS\.md/);
});

test('doctor no kit: sem FAIL e sem cobrar o que só existe em um app', (t) => {
  const run = doctor(t);
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /\[PASS\] projeto .*kit/);
  assert.match(run.stdout, /\[PASS\] orçamento .*app/i, 'mede também o contexto que o projeto recebe');
  assert.doesNotMatch(run.stdout, /eslint|stylelint|ai-data-policy/);
});

test('doctor no kit: cada documento é conferido contra o package.json de quem o lê', async (t) => {
  const cases = {
    'documento do projeto com script que só existe no kit': [append(INSTRUCTIONS + 'AGENTS.md', '\n`npm run so-do-kit`\n'), /so-do-kit.*config\/instructions/],
    'instrução do kit com script que só existe no projeto': [append('AGENTS.md', '\n`npm run typecheck`\n'), /typecheck.*AGENTS\.md/],
    'instrução do kit com caminho inexistente': [append('AGENTS.md', '\nVeja `kit/nao-existe.mjs`.\n'), /nao-existe/],
    'instrução do projeto com caminho inexistente': [append(INSTRUCTIONS + 'CLAUDE.md', '\nVeja `docs/nao-existe.md`.\n'), /nao-existe/],
  };
  for (const [name, [mutate, pattern]] of Object.entries(cases)) {
    await t.test(name, (t) => {
      const run = doctor(t, (dir) => {
        const pkg = JSON.parse(read('package.json', dir));
        pkg.scripts['so-do-kit'] = 'x';
        writeFiles(dir, { 'package.json': pkg });
        mutate(dir);
      });
      assert.equal(run.status, 1, run.stdout);
      assert.match(run.stdout.split('\n').filter((l) => l.startsWith('[FAIL]')).join('\n'), pattern);
    });
  }
});

test('Stop no kit: mudança em qualquer código do kit roda a verificação', async (t) => {
  const changes = ['kit/install.mjs', 'kit/lib/x.mjs', 'config/eslint.config.mjs', 'evals/run.mjs', 'tests/x.test.mjs', 'fixtures/app/src/a.ts', '.claude/hooks/x.mjs', '.claude/settings.json', '.claude/rules/x.md', '.claude/agents/x.md', '.github/workflows/kit.yml'];
  for (const file of [...changes, 'docs/nota.md', '.claude/settings.local.json']) {
    await t.test(file, (t) => {
      const dir = tempProject(t, {
        'kit/install.mjs': '',
        'package.json': { scripts: { 'verify:fast': 'node verify.mjs' } },
        'verify.mjs': "import { writeFileSync } from 'node:fs';\nwriteFileSync('ran.log', '');\n",
      });
      const event = { session_id: randomUUID(), cwd: dir };
      const env = { CLAUDE_PROJECT_DIR: dir };
      runHook('session-baseline.mjs', { ...event, source: 'startup' }, env);
      writeFiles(dir, { [file]: 'mudou' });
      assert.equal(runHook('stop-verify.mjs', event, env).status, 0);
      assert.equal(existsSync(join(dir, 'ran.log')), changes.includes(file));
    });
  }
});
