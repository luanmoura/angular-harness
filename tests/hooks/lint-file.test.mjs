// lint-file: hands violations back to the agent (exit 2) and tells code errors from infrastructure errors (exit 1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { runHook, tempProject } from '../helpers.mjs';

const fakeTool = (exit, message) => `console.log(${JSON.stringify(message)} + ' ' + process.argv.slice(2).join(' ')); process.exit(${exit});`;
const lint = (dir, file) => runHook('lint-file.mjs', { tool_input: { file_path: join(dir, file) } }, { CLAUDE_PROJECT_DIR: dir });

test('skips what cannot be linted', (t) => {
  const dir = tempProject(t, { 'README.md': '#', 'src/gen/api.ts': '', 'projects/shop/src/gen/api.ts': '', 'node_modules/x/a.ts': '' });
  for (const file of ['README.md', 'src/gen/api.ts', 'projects/shop/src/gen/api.ts', 'node_modules/x/a.ts', 'src/missing.ts']) {
    assert.equal(lint(dir, file).status, 0, file);
  }
});

test('a missing tool warns without blocking, for ESLint and Stylelint', (t) => {
  const dir = tempProject(t, { 'src/a.ts': '', 'src/a.css': '' });
  for (const file of ['src/a.ts', 'src/a.css']) {
    const run = lint(dir, file);
    assert.equal(run.status, 1, file);
    assert.match(run.stderr, /npm ci/);
  }
});

test('an ESLint violation blocks and shows the output', (t) => {
  const dir = tempProject(t, { 'src/a.ts': '', 'node_modules/eslint/bin/eslint.js': fakeTool(1, 'rule-x') });
  const run = lint(dir, 'src/a.ts');
  assert.equal(run.status, 2);
  assert.match(run.stderr, /rule-x --max-warnings=0/);
});

test('a Stylelint violation blocks; a configuration error only warns', (t) => {
  const violation = tempProject(t, { 'src/a.scss': '', 'node_modules/stylelint/bin/stylelint.mjs': fakeTool(2, 'cor crua') });
  assert.equal(lint(violation, 'src/a.scss').status, 2);
  const broken = tempProject(t, { 'src/a.scss': '', 'node_modules/stylelint/bin/stylelint.mjs': fakeTool(78, 'config') });
  assert.equal(lint(broken, 'src/a.scss').status, 1);
});

test('invalid stdin warns instead of vanishing', () => {
  assert.equal(runHook('lint-file.mjs', '{quebrado').status, 1);
});
