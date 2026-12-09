// stop-verify + session-baseline: the turn only ends with verification green, with no infinite loop and no needless runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitProject, git, runHook, tempProject, writeFiles } from '../helpers.mjs';

// verify.mjs logs each run to runs.log and behaves according to mode.txt.
const VERIFY = `
import { appendFileSync, readFileSync } from 'node:fs';
appendFileSync('runs.log', 'x');
const mode = readFileSync('mode.txt', 'utf8').trim();
if (mode === 'pass') process.exit(0);
if (mode === 'hang') setTimeout(() => {}, 60_000);
else {
  console.log('FAIL src/a.spec.ts > soma\\nAssertionError: expected 1 to be ' + (mode === 'vary' ? Math.random() : 2));
  console.log('  Start at  ' + new Date().toISOString().slice(11, 19) + '\\n  Duration  ' + performance.now().toFixed(2) + 'ms (tests 1.2s)');
  process.exitCode = 1;
}
`;
const files = (mode) => ({
  'package.json': { scripts: { 'verify:fast': 'node verify.mjs' } },
  'verify.mjs': VERIFY,
  'mode.txt': mode,
  'src/a.ts': 'export const a = 1;\n',
});

function session(dir, env = {}) {
  const session_id = randomUUID();
  const vars = { CLAUDE_PROJECT_DIR: dir, ...env };
  return {
    start: (source = 'startup') => runHook('session-baseline.mjs', { session_id, source, cwd: dir }, vars),
    stop: (stop_hook_active = false) => runHook('stop-verify.mjs', { session_id, stop_hook_active, cwd: dir }, vars),
    runs: () => (existsSync(join(dir, 'runs.log')) ? readFileSync(join(dir, 'runs.log'), 'utf8').length : 0),
  };
}

test('without package.json it does nothing', (t) => {
  assert.equal(session(tempProject(t, { 'src/a.ts': '' })).stop().status, 0);
});

test('a turn with no code change does not run verification', (t) => {
  const dir = tempProject(t, files('fail'));
  const s = session(dir);
  assert.equal(s.start().status, 0);
  writeFiles(dir, { 'docs/note.md': 'docs only' });
  assert.equal(s.stop().status, 0);
  assert.equal(s.runs(), 0);
});

test('changed code and red verification block with the error', (t) => {
  const dir = tempProject(t, files('fail'));
  const s = session(dir);
  s.start();
  writeFiles(dir, { 'src/a.ts': 'quebrado' });
  const run = s.stop();
  assert.equal(run.status, 2);
  assert.match(run.stderr, /expected 1 to be 2/);
});

test('changing a script used by verification also triggers it', async (t) => {
  for (const file of ['scripts/typecheck.mjs', '.claude/hooks/lib/spec-analysis.mjs', 'eslint-suppressions.json']) {
    await t.test(file, () => {
      const dir = tempProject(t, files('fail'));
      const s = session(dir);
      s.start();
      writeFiles(dir, { [file]: 'mudou' });
      assert.equal(s.stop().status, 2);
    });
  }
});

test('committing the broken code does not escape verification', (t) => {
  const dir = gitProject(t, files('fail'));
  const s = session(dir);
  s.start();
  writeFiles(dir, { 'src/a.ts': 'quebrado' });
  git(dir, 'commit', '-qam', 'quebrado');
  assert.equal(s.stop().status, 2);
});

test('without a baseline (SessionStart did not run) it verifies to be safe', (t) => {
  const s = session(tempProject(t, files('fail')));
  assert.equal(s.stop().status, 2);
});

test('resume e compact preservam a baseline original', (t) => {
  const dir = tempProject(t, files('fail'));
  const s = session(dir);
  s.start();
  writeFiles(dir, { 'src/a.ts': 'quebrado' });
  s.start('compact');
  s.start('resume');
  assert.equal(s.stop().status, 2);
});

test('green is remembered: the same code is not verified twice', (t) => {
  const dir = tempProject(t, files('pass'));
  const s = session(dir);
  s.start();
  writeFiles(dir, { 'src/a.ts': 'novo' });
  assert.equal(s.stop().status, 0);
  assert.equal(s.stop().status, 0);
  assert.equal(s.runs(), 1);
});

test('the same error repeated lets the turn through, even though times and durations vary in the output', (t) => {
  const s = session(tempProject(t, files('fail')));
  assert.equal(s.stop().status, 2);
  const second = s.stop(true);
  assert.equal(second.status, 0);
  assert.match(JSON.parse(second.stdout).systemMessage, /RED/);
});

test('always-different errors also have a cap', (t) => {
  const s = session(tempProject(t, files('vary')));
  const statuses = [s.stop().status, s.stop(true).status, s.stop(true).status, s.stop(true).status, s.stop(true).status];
  assert.deepEqual(statuses, [2, 2, 2, 2, 0]);
});

test('hung verification counts as a failure, not a success', (t) => {
  const s = session(tempProject(t, files('hang')), { HARNESS_VERIFY_TIMEOUT_MS: '1500' });
  const run = s.stop();
  assert.equal(run.status, 2);
  assert.match(run.stderr, /time limit/);
});

test('missing dependencies are an infrastructure warning, not a block', (t) => {
  const s = session(tempProject(t, { ...files('fail'), 'package.json': { scripts: { 'verify:fast': 'x' }, devDependencies: { x: '1' } } }));
  const run = s.stop();
  assert.equal(run.status, 1);
  assert.match(run.stderr, /npm ci/);
});
