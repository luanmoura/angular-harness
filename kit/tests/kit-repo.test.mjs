// The kit follows its own rules: it has its own instructions and verify, and the doctor tells kit content from what goes to projects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, notWorktree, runHook, runNode, tempProject, writeFiles } from '../../tests/helpers.mjs';

const INSTRUCTIONS = 'config/instructions/';
const read = (file, dir = REPO_ROOT) => readFileSync(join(dir, file), 'utf8');
const append = (file, text) => (dir) => writeFileSync(join(dir, file), read(file, dir) + text);

function doctor(t, mutate = () => {}) {
  const dir = tempProject(t);
  for (const item of ['.claude', '.mcp.json', 'AGENTS.md', 'CLAUDE.md', 'package.json', 'docs', 'scripts', 'tests', '.github', '.devcontainer', '.husky', '.gitignore', 'config', 'kit', 'evals']) {
    cpSync(join(REPO_ROOT, item), join(dir, item), { recursive: true, filter: notWorktree });
  }
  rmSync(join(dir, '.claude/settings.local.json'), { force: true });
  mutate(dir);
  return runNode('scripts/harness-doctor.mjs', ['--skip-tests'], { cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
}

test('the root has its own verify, without npm dependencies', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.private, true);
  assert.equal(pkg.dependencies ?? pkg.devDependencies, undefined);
  assert.match(pkg.scripts['verify:fast'], /tests\/\*\*.*kit\/tests/);
  assert.match(pkg.scripts.verify, /verify:fast.*harness-doctor/);
  assert.match(read('.github/workflows/kit.yml'), /run: npm run verify$/m, 'CI runs the same command');
});

test('the root instructions belong to the kit; the project ones live in config/', () => {
  assert.doesNotMatch(read('AGENTS.md'), /src\/app\/|ng serve|httpResource/);
  assert.match(read(INSTRUCTIONS + 'AGENTS.md'), /httpResource/);
  assert.match(read(INSTRUCTIONS + 'CLAUDE.md'), /^@AGENTS\.md/);
});

test('doctor in the kit: no FAIL and no demand for what only exists in an app', (t) => {
  const run = doctor(t);
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /\[PASS\] project .*kit/);
  assert.match(run.stdout, /\[PASS\] budget .*app/i, 'also measures the context the project receives');
  assert.doesNotMatch(run.stdout, /eslint|stylelint|ai-data-policy/);
});

test('doctor in the kit: each document is checked against the package.json of whoever reads it', async (t) => {
  const cases = {
    'project document with a script that only exists in the kit': [append(INSTRUCTIONS + 'AGENTS.md', '\n`npm run kit-only`\n'), /kit-only.*config\/instructions/],
    'kit instruction with a script that only exists in the project': [append('AGENTS.md', '\n`npm run typecheck`\n'), /typecheck.*AGENTS\.md/],
    'kit instruction with a missing path': [append('AGENTS.md', '\nSee `kit/does-not-exist.mjs`.\n'), /does-not-exist/],
    'project instruction with a missing path': [append(INSTRUCTIONS + 'CLAUDE.md', '\nSee `docs/does-not-exist.md`.\n'), /does-not-exist/],
  };
  for (const [name, [mutate, pattern]] of Object.entries(cases)) {
    await t.test(name, (t) => {
      const run = doctor(t, (dir) => {
        const pkg = JSON.parse(read('package.json', dir));
        pkg.scripts['kit-only'] = 'x';
        writeFiles(dir, { 'package.json': pkg });
        mutate(dir);
      });
      assert.equal(run.status, 1, run.stdout);
      assert.match(run.stdout.split('\n').filter((l) => l.startsWith('[FAIL]')).join('\n'), pattern);
    });
  }
});

test('Stop in the kit: a change to any kit code runs the verification', async (t) => {
  const changes = ['kit/install.mjs', 'kit/lib/x.mjs', 'config/eslint.config.mjs', 'evals/run.mjs', 'tests/x.test.mjs', 'fixtures/app/src/a.ts', '.claude/hooks/x.mjs', '.claude/settings.json', '.claude/rules/x.md', '.claude/agents/x.md', '.github/workflows/kit.yml'];
  for (const file of [...changes, 'docs/note.md', '.claude/settings.local.json']) {
    await t.test(file, (t) => {
      const dir = tempProject(t, {
        'kit/install.mjs': '',
        'package.json': { scripts: { 'verify:fast': 'node verify.mjs' } },
        'verify.mjs': "import { writeFileSync } from 'node:fs';\nwriteFileSync('ran.log', '');\n",
      });
      const event = { session_id: randomUUID(), cwd: dir };
      const env = { CLAUDE_PROJECT_DIR: dir };
      runHook('session-baseline.mjs', { ...event, source: 'startup' }, env);
      writeFiles(dir, { [file]: 'changed' });
      assert.equal(runHook('stop-verify.mjs', event, env).status, 0);
      assert.equal(existsSync(join(dir, 'ran.log')), changes.includes(file));
    });
  }
});
