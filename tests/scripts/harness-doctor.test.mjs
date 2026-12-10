// The doctor must turn red when a control is turned off, not only when a file goes missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sandboxHides } from '../../scripts/lib/project.mjs';
import { REPO_ROOT, notWorktree, runNode, tempProject, writeFiles } from '../helpers.mjs';

// --skip-tests avoids recursion: the doctor runs this suite.
function doctor(t, mutate = () => {}, flags = ['--skip-tests'], env = {}) {
  const dir = tempProject(t);
  const items = ['.claude', '.mcp.json', 'AGENTS.md', 'CLAUDE.md', 'docs', 'scripts', 'tests', '.github', '.devcontainer', '.husky', '.gitignore', 'config'];
  for (const item of items) {
    // config/ exists only in the kit; in an app, the workflows are already in .github/.
    if (item !== 'config' || existsSync(join(REPO_ROOT, item))) cpSync(join(REPO_ROOT, item), join(dir, item), { recursive: true, filter: notWorktree });
  }
  rmSync(join(dir, '.claude/settings.local.json'), { force: true });
  mutate(dir);
  return runNode('scripts/harness-doctor.mjs', flags, { cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...env } });
}

const editSettings = (change) => (dir) => {
  const file = join(dir, '.claude/settings.json');
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  change(settings);
  writeFileSync(file, JSON.stringify(settings));
};
const append = (file, text) => (dir) => writeFileSync(join(dir, file), readFileSync(join(dir, file), 'utf8') + text);

test('an intact kit has no FAIL', (t) => {
  const run = doctor(t);
  assert.equal(run.status, 0, run.stdout);
});

test('each control turned off becomes a FAIL', async (t) => {
  const cases = {
    'hooks removed from settings': [editSettings((s) => delete s.hooks), /hooks/],
    'guard without PowerShell': [editSettings((s) => (s.hooks.PreToolUse[0].matcher = 'Edit|Write|Bash')), /PowerShell/],
    'guard without MCP': [editSettings((s) => s.hooks.PreToolUse.splice(1, 1)), /guard-pretool.*MCP/],
    'MCP guard with a matcher that does not match': [editSettings((s) => (s.hooks.PreToolUse[1].matcher = 'mcp__')), /guard-pretool.*MCP/],
    'MCP guard that does not block on failure': [editSettings((s) => delete s.hooks.PreToolUse[1].hooks[0].onFailure), /onFailure/],
    'Stop hook removed': [editSettings((s) => delete s.hooks.Stop), /stop-verify/],
    'secrets deny removed': [editSettings((s) => (s.permissions.deny = [])), /\.env/],
    'sandbox turned off': [editSettings((s) => (s.sandbox.enabled = false)), /sandbox/],
    'optional sandbox': [editSettings((s) => (s.sandbox.failIfUnavailable = false)), /failIfUnavailable/],
    'hook script deleted': [(dir) => rmSync(join(dir, '.claude/hooks/lint-file.mjs')), /lint-file/],
    'settings with invalid JSON': [append('.claude/settings.json', ','), /JSON/],
    'reviewer without the read-only hook': [
      (dir) => {
        const file = join(dir, '.claude/agents/pr-reviewer.md');
        writeFileSync(file, readFileSync(file, 'utf8').replace('readonly-git.mjs', 'other.mjs'));
      },
      /pr-reviewer/,
    ],
    'reviewer whose hook does not block on failure': [
      (dir) => {
        const file = join(dir, '.claude/agents/pr-reviewer.md');
        writeFileSync(file, readFileSync(file, 'utf8').replace(/ *onFailure: block\r?\n/, ''));
      },
      /pr-reviewer.*onFailure/,
    ],
    'guard that does not block on failure': [editSettings((s) => delete s.hooks.PreToolUse[0].hooks[0].onFailure), /onFailure/],
    'readable personal credential': [editSettings((s) => (s.permissions.deny = s.permissions.deny.filter((r) => r !== 'Read(~/.npmrc)'))), /npmrc/],
    'rule with globs:': [
      (dir) => writeFileSync(join(dir, '.claude/rules/x.md'), '---\nglobs: "**/*.ts"\n---\nx'),
      /globs/,
    ],
    'broken link in the docs': [append('CLAUDE.md', '\nSee `docs/does-not-exist.md`.\n'), /does-not-exist/],
  };
  for (const [name, [mutate, pattern]] of Object.entries(cases)) {
    await t.test(name, () => {
      const run = doctor(t, mutate);
      assert.equal(run.status, 1, run.stdout);
      const failures = run.stdout.split('\n').filter((l) => l.startsWith('[FAIL]')).join('\n');
      assert.match(failures, pattern);
    });
  }
});

test('actually runs the tests/ suites', async (t) => {
  const only = (content) => (dir) => {
    rmSync(join(dir, 'tests'), { recursive: true });
    writeFiles(dir, { 'tests/hooks/x.test.mjs': content, 'tests/scripts/read-me.txt': '' });
  };
  const suite = (assertion) => "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('probe', () => " + assertion + ');\n';
  const cases = {
    'red test': [only(suite('assert.equal(1, 2)')), /\[FAIL\] tests/],
    'no test ran': [(dir) => rmSync(join(dir, 'tests'), { recursive: true }) ?? writeFiles(dir, { 'tests/hooks/x.txt': '' }), /\[FAIL\] tests/],
    'green test': [only(suite('assert.equal(1, 1)')), /\[PASS\] tests .*\b1\b/],
  };
  for (const [name, [mutate, expected]] of Object.entries(cases)) {
    await t.test(name, () => assert.match(doctor(t, mutate, []).stdout, expected));
  }
});

test('a settings.local.json that loosens the sandbox becomes a visible warning', (t) => {
  const run = doctor(t, (dir) => writeFileSync(join(dir, '.claude/settings.local.json'), '{"sandbox":{"failIfUnavailable":false}}'));
  assert.match(run.stdout, /\[WARN\].*settings\.local/);
});

test('a project without the scripts cited in AGENTS.md is a FAIL', (t) => {
  const run = doctor(t, (dir) => writeFileSync(join(dir, 'package.json'), '{"scripts":{"verify":"x"}}'));
  assert.equal(run.status, 1);
  assert.match(run.stdout, /\[FAIL\].*verify:fast/);
});

test('Claude Code version: warns when it is too old for the hooks', async (t) => {
  const check = (body) => {
    const fake = tempProject(t, { 'claude.mjs': body });
    return doctor(t, undefined, undefined, { HARNESS_CLAUDE: JSON.stringify([process.execPath, join(fake, 'claude.mjs')]) }).stdout;
  };
  await t.test('old', () => assert.match(check("console.log('2.1.285 (Claude Code)')"), /\[WARN\] claude code .*2\.1\.285.*2\.1\.314/));
  await t.test('exactly the minimum', () => assert.match(check("console.log('2.1.314 (Claude Code)')"), /\[PASS\] claude code/));
  await t.test('compares numbers, not text', () => assert.match(check("console.log('2.10.0 (Claude Code)')"), /\[PASS\] claude code/));
  await t.test('missing does not fail', () => assert.match(check('process.exit(1)'), /\[WARN\] claude code .*not found/));
});

test('sandboxHides: the most specific rule covering the path wins', () => {
  const rules = { denyRead: ['~/'], allowRead: ['.', '~/.nvm'] };
  const hides = (path, fs = rules) => sandboxHides(path, fs, { home: '/home/dev', root: '/home/dev/app' });
  assert.equal(hides('/usr/bin/node'), false);
  assert.equal(hides('/home/dev/.nvm/versions/node/v24/bin/node'), false);
  assert.equal(hides('/home/dev/.nvmx/node'), true);
  assert.equal(hides('/home/dev/n/bin/node'), true);
  assert.equal(hides('/home/dev/app/src/a.ts'), false);
  assert.equal(hides('/home/dev/.nvm/x', { denyRead: ['~/', '~/.nvm/x'], allowRead: ['~/.nvm'] }), true);
  assert.equal(hides('/home/dev/x', {}), false);
});

test('a project document with an old path is a warning; an agent instruction stays a FAIL', (t) => {
  const run = doctor(t, (dir) => writeFiles(dir, { 'docs/plans/2025-plan.md': 'We created `scripts/no-longer-exists.js`.\n' }));
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /\[WARN\] references .*2025-plan\.md.*no-longer-exists/);
});

test('a Claude Code worktree under .claude/worktrees is another checkout, not a document of this one', (t) => {
  const run = doctor(t, (dir) => writeFiles(dir, { '.claude/worktrees/feature-x/.claude/rules/old.md': 'Run `scripts/gone.mjs`.\n' }));
  assert.equal(run.status, 0, run.stdout);
  assert.doesNotMatch(run.stdout, /worktrees/);
});

/** A minimal app: no config/ or kit/, so the doctor runs the project checks. */
const project = (t, files) => doctor(t, (dir) => {
  rmSync(join(dir, 'config'), { recursive: true, force: true });
  const pkg = { scripts: {} };
  writeFiles(dir, { 'package.json': pkg, ...files });
});

test('budgets that stop nothing become a warning', async (t) => {
  const angular = (...budgets) => ({ projects: { shop: { projectType: 'application', architect: { build: { configurations: { production: { budgets } } } } } } });
  const initial = (maximumError) => ({ type: 'initial', maximumError });
  const cases = [
    ['5MB', angular(initial('5MB')), true],
    ['2000kb', angular(initial('2000kb')), true],
    ['warning only', angular({ type: 'initial', maximumWarning: '300kb' }), true],
    ['no initial bundle budget', angular({ type: 'anyComponentStyle', maximumError: '8kb' }), true],
    ['4 MB component style', angular(initial('500kb'), { type: 'anyComponentStyle', maximumError: '4MB' }), true],
    ['1MB, the CLI default', angular(initial('1MB')), false],
    ['500kb', angular(initial('500kb'), { type: 'anyComponentStyle', maximumError: '8kb' }), false],
  ];
  for (const [name, workspace, warns] of cases) {
    await t.test(name, (t) => {
      const { stdout } = project(t, { 'angular.json': workspace });
      assert.match(stdout, warns ? /\[WARN\] budgets .*shop/ : /\[PASS\] budgets/);
    });
  }
});

test('tsconfig: an option turned off on purpose is not described as missing', async (t) => {
  const strict = { strict: true, noUncheckedIndexedAccess: true };
  const ng = { strictTemplates: true, strictStandalone: true, extendedDiagnostics: { defaultCategory: 'error' } };
  const tsconfig = (ts, angular = ng) => ({ 'tsconfig.json': { compilerOptions: ts, angularCompilerOptions: angular } });
  await t.test('turned off', (t) => {
    const out = project(t, tsconfig({ ...strict, noUncheckedIndexedAccess: false }, { ...ng, strictStandalone: false })).stdout;
    assert.match(out, /\[WARN\] tsconfig .*noUncheckedIndexedAccess turned off/);
    assert.match(out, /strictStandalone turned off/);
    assert.doesNotMatch(out, /\[WARN\] tsconfig .*missing/);
  });
  await t.test('missing', (t) => {
    const out = project(t, tsconfig({ strict: true }, { strictTemplates: true, extendedDiagnostics: { defaultCategory: 'error' } })).stdout;
    assert.match(out, /noUncheckedIndexedAccess missing/);
    assert.match(out, /strictStandalone missing/);
  });
  await t.test('turned on', (t) => assert.match(project(t, tsconfig(strict)).stdout, /\[PASS\] tsconfig/));
});

test('layers: warns when no declared features folder exists', async (t) => {
  const page = { 'src/app/pages/home/home.ts': '' };
  await t.test('code in pages/ without declaring it', (t) => assert.match(project(t, page).stdout, /\[WARN\] layers .*src\/app\/features/));
  await t.test('declared', (t) => assert.match(project(t, { ...page, 'harness.config.json': { features: ['pages'] } }).stdout, /\[PASS\] layers/));
  await t.test('workspace with projects/', (t) => assert.match(project(t, { 'projects/web/src/app/features/a/a.ts': '' }).stdout, /\[PASS\] layers/));
});

test('an invalid harness.config.json is a FAIL with the reason', (t) => {
  const run = project(t, { 'harness.config.json': { feature: ['pages'] } });
  assert.match(run.stdout, /\[FAIL\].*unknown key feature/);
});

test('placeholders: a data policy without an owner is a warning, in the current and the older wording', async (t) => {
  const policy = (owner) => ({ 'docs/ai-data-policy.md': `Owner: \`${owner}\`\n` });
  for (const owner of ['<to define>', '<definir>']) {
    await t.test(owner, (t) => assert.match(project(t, policy(owner)).stdout, /\[WARN\] placeholders .*ai-data-policy\.md has no owner/));
  }
  await t.test('owner defined', (t) => assert.doesNotMatch(project(t, policy('@security-team')).stdout, /ai-data-policy\.md has no owner/));
});
