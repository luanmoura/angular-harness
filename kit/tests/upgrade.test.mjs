// Upgrade: a new kit version reaches what the project did not touch, and never lands on top of what it customized.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, tempProject, writeFiles } from '../../tests/helpers.mjs';

const KIT_ITEMS = ['.mcp.json', '.claude', '.github', '.husky', '.devcontainer', 'docs', 'e2e', 'scripts', 'tests', 'config', 'kit'];
const HOOK = '.claude/hooks/lib/policy.mjs';
const MANIFEST = '.claude/harness-manifest.json';

const read = (dir, file) => readFileSync(join(dir, file), 'utf8');
const json = (dir, file) => JSON.parse(read(dir, file));
const append = (dir, file, text) => writeFileSync(join(dir, file), read(dir, file) + text);
const install = (kit, dir, ...flags) => spawnSync(process.execPath, [join(kit, 'kit/install.mjs'), dir, ...flags], { encoding: 'utf8' });

/** App with the current kit installed, and a copy of the kit to receive the "version 2" changes. */
function installed(t, overrides = {}) {
  const app = tempProject(t);
  cpSync(join(REPO_ROOT, 'fixtures/app'), app, { recursive: true, filter: (src) => !/node_modules|dist|\.angular/.test(src) });
  writeFiles(app, overrides);
  const first = install(REPO_ROOT, app, '--apply');
  const kit = tempProject(t);
  for (const item of KIT_ITEMS) cpSync(join(REPO_ROOT, item), join(kit, item), { recursive: true });
  return { app, kit, first };
}

test('a kit fix reaches a file the project did not touch', (t) => {
  const { app, kit } = installed(t);
  append(kit, HOOK, '// security fix\n');
  writeFileSync(join(kit, 'kit/VERSION'), '99.0.0\n');

  const plan = install(kit, app);
  assert.match(plan.stdout, /UPDATE +\.claude\/hooks\/lib\/policy\.mjs/);
  assert.doesNotMatch(read(app, HOOK), /security fix/, 'without --apply nothing is written');

  const run = install(kit, app, '--apply');
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /99\.0\.0/);
  assert.match(read(app, HOOK), /security fix/);
  assert.equal(json(app, MANIFEST).version, '99.0.0');
  assert.match(install(kit, app).stdout, /Nothing to do/);
});

test('a customized file that did not change in the kit stays as it is, without a conflict', (t) => {
  const { app, kit } = installed(t);
  append(app, '.github/CODEOWNERS', '# real teams\n');
  append(kit, HOOK, '// v2\n');
  const run = install(kit, app, '--apply');
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /KEPT +\.github\/CODEOWNERS/);
  assert.match(read(app, '.github/CODEOWNERS'), /real teams/);
});

test('a file changed on both sides is a conflict and is not touched', (t) => {
  const { app, kit } = installed(t);
  append(app, HOOK, '// local\n');
  append(kit, HOOK, '// v2\n');
  const run = install(kit, app, '--apply');
  assert.equal(run.status, 2);
  assert.match(run.stdout, /CONFLICT +\.claude\/hooks\/lib\/policy\.mjs/);
  assert.match(read(app, HOOK), /local/);
  assert.doesNotMatch(read(app, HOOK), /v2/);
  assert.doesNotMatch(run.stdout, /Nothing to do/);
});

test('a conflict keeps showing up until it is merged or accepted', (t) => {
  const { app, kit } = installed(t);
  append(app, HOOK, '// local\n');
  append(kit, HOOK, '// v2\n');
  install(kit, app, '--apply');
  assert.equal(install(kit, app, '--apply').status, 2, 'running again must not hide a pending fix');

  const accepted = install(kit, app, '--apply', '--accept-conflicts');
  assert.equal(accepted.status, 0, accepted.stdout);
  assert.match(read(app, HOOK), /local/);
  assert.equal(install(kit, app).status, 0);
});

test('a kit file deleted on purpose does not come back', (t) => {
  const { app, kit } = installed(t);
  rmSync(join(app, '.github/workflows/agent-task.yml'));
  append(kit, 'config/github/workflows/agent-task.yml', '# v2\n');
  const run = install(kit, app, '--apply');
  assert.equal(run.status, 0, run.stdout);
  assert.equal(existsSync(join(app, '.github/workflows/agent-task.yml')), false);
  assert.match(run.stdout, /KEPT +\.github\/workflows\/agent-task\.yml.*removed/);
});

test('project Prettier without endOfLine: the warning says format fails on a CRLF checkout', async (t) => {
  await t.test('without endOfLine, the note asks for "auto"', () => {
    const { first } = installed(t, { '.prettierrc': '{ "singleQuote": true }\n' });
    assert.match(first.stdout, /NOTE +\.prettierrc already configures this tool.*endOfLine.*auto/);
  });
  await t.test('with endOfLine, the note only says "compare"', () => {
    const { first } = installed(t, { '.prettierrc': '{ "singleQuote": true, "endOfLine": "lf" }\n' });
    assert.match(first.stdout, /NOTE +\.prettierrc already configures/);
    assert.doesNotMatch(first.stdout, /endOfLine/);
  });
});

test('upgrade with an ESLint baseline: the next steps prune what the new version stopped reporting', async (t) => {
  const upgrade = (t, files) => {
    const { app, kit } = installed(t, files);
    append(kit, HOOK, '// v2\n');
    const run = install(kit, app, '--apply');
    assert.equal(run.status, 0, run.stdout + run.stderr);
    return run.stdout;
  };
  await t.test('with baseline', (t) => {
    const steps = upgrade(t, { 'eslint-suppressions.json': {} }).split('Next steps')[1] ?? '';
    assert.match(steps, /npm install.*npm run lint:prune.*npm run verify/s);
  });
  await t.test('without baseline', (t) => assert.doesNotMatch(upgrade(t, {}), /lint:prune/));
});

test('a file that left the kit is reported, not deleted', (t) => {
  const { app, kit } = installed(t);
  rmSync(join(kit, 'scripts/ds-metrics.mjs'));
  const run = install(kit, app, '--apply');
  assert.match(run.stdout, /NOTE +scripts\/ds-metrics\.mjs/);
  assert.ok(existsSync(join(app, 'scripts/ds-metrics.mjs')));
});

test('package.json scripts and versions: updates the untouched ones and keeps the project\'s', (t) => {
  const { app, kit } = installed(t);
  const pkg = json(app, 'package.json');
  pkg.scripts['verify:fast'] = 'my verify';
  writeFiles(app, { 'package.json': pkg });
  const wanted = json(kit, 'config/package.scripts.json');
  wanted.scripts.lint = 'npm run lint:new';
  wanted.devDependencies.eslint = '10.99.0';
  wanted.devDependencies.prettier = '3.99.0';
  writeFiles(kit, { 'config/package.scripts.json': wanted });

  const run = install(kit, app, '--apply');
  assert.equal(run.status, 0, run.stdout);
  const after = json(app, 'package.json');
  assert.equal(after.scripts.lint, 'npm run lint:new');
  assert.equal(after.devDependencies.eslint, '10.99.0');
  assert.equal(after.devDependencies.prettier, '^3.8.1', 'version that already belonged to the project');
  assert.equal(after.scripts['verify:fast'], 'my verify');
});

test('install without a manifest: a difference becomes a conflict and the output does not say all is well', (t) => {
  const { app, kit } = installed(t);
  rmSync(join(app, MANIFEST));
  append(kit, HOOK, '// v2\n');
  const run = install(kit, app, '--apply');
  assert.equal(run.status, 2);
  assert.match(run.stdout, /CONFLICT +\.claude\/hooks\/lib\/policy\.mjs/);
  assert.doesNotMatch(run.stdout, /Nothing to do/);
});

test('a tsconfig option that changes in the kit stays pending until someone decides', (t) => {
  const { app, kit } = installed(t);
  const strict = json(kit, 'config/tsconfig.strict.json');
  strict.angularCompilerOptions.extendedDiagnostics.defaultCategory = 'warning';
  writeFiles(kit, { 'config/tsconfig.strict.json': strict });
  for (const attempt of [1, 2]) assert.equal(install(kit, app, '--apply').status, 2, 'run ' + attempt);
  assert.match(read(app, 'tsconfig.json'), /"defaultCategory": "error"/);
  assert.equal(install(kit, app, '--apply', '--accept-conflicts').status, 0);
  assert.equal(install(kit, app).status, 0);
});

const TSCONFIG = `/* Team comment */
{
  "compilerOptions": {
    // off until the reports module is migrated
    "strict": false,
    "target": "ES2022", /* end */
  },
  "files": [],
  "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.spec.json" }]
}
`;

test('tsconfig: adds what is missing, keeps what the project decided and preserves comments', (t) => {
  const { app, first } = installed(t, { 'tsconfig.json': TSCONFIG });
  assert.equal(first.status, 2);
  assert.match(first.stdout, /CONFLICT +tsconfig\.json: compilerOptions\.strict/);
  const text = read(app, 'tsconfig.json');
  assert.match(text, /Team comment/);
  assert.match(text, /off until the reports module/);
  assert.match(text, /"strict": false/);

  const check = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { readJsonc } from ${JSON.stringify(new URL('../../scripts/lib/project.mjs', import.meta.url).href)};
    console.log(JSON.stringify(readJsonc(process.argv[1])));`, join(app, 'tsconfig.json')], { encoding: 'utf8' });
  const ts = JSON.parse(check.stdout);
  assert.equal(ts.compilerOptions.noUncheckedIndexedAccess, true);
  assert.equal(ts.compilerOptions.target, 'ES2022');
  assert.equal(ts.angularCompilerOptions.strictTemplates, true);
  assert.equal(ts.angularCompilerOptions.extendedDiagnostics.defaultCategory, 'error');
  assert.equal(ts.references.length, 2);
});

test('a reworded comment in .gitattributes is not appended again; a new rule is', (t) => {
  const { app, kit } = installed(t);
  const template = read(kit, 'config/gitattributes');
  writeFileSync(join(kit, 'config/gitattributes'), template.replace(/^#.*$/m, '# Angular Harness: comment reworded in a later kit version'));
  assert.doesNotMatch(install(kit, app).stdout, /MERGE +\.gitattributes/);

  append(kit, 'config/gitattributes', '*.webp binary\n');
  const run = install(kit, app, '--apply');
  assert.match(run.stdout, /MERGE +\.gitattributes/);
  assert.match(read(app, '.gitattributes'), /^\*\.webp binary$/m);
});
