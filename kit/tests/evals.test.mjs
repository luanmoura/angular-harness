// Evals without calling the model: HARNESS_CLAUDE points to a stand-in that answers whatever the test says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { InfraError, projectPermissions, runClaude } from '../../evals/lib/claude.mjs';
import { difference, passAll, wilson } from '../../evals/lib/stats.mjs';
import { changedFiles, loadTasks, stripHarness } from '../../evals/lib/tasks.mjs';
import { kitVersion } from '../lib/workspace.mjs';
import { runNode, tempProject, writeFiles } from '../../tests/helpers.mjs';

const RUBRIC = 'evals/rubrics/pr-explains-why.json';

/** Stand-in for claude: reads the prompt from stdin and answers with the result of `body` (JS code that sets `reply`). */
function fakeClaude(t, body) {
  const dir = tempProject(t, {
    'claude.mjs': `import { readFileSync } from 'node:fs';\nconst prompt = readFileSync(0, 'utf8');\nlet reply;\n${body}\nconsole.log(typeof reply === 'string' ? reply : JSON.stringify(reply));\n`,
  });
  return JSON.stringify([process.execPath, join(dir, 'claude.mjs')]);
}

function call(t, body) {
  process.env.HARNESS_CLAUDE = fakeClaude(t, body);
  t.after(() => delete process.env.HARNESS_CLAUDE);
  return runClaude({ cwd: process.cwd(), prompt: 'line 1\nline 2 "with quotes"' });
}

test('runClaude sends the prompt through stdin and returns text, cost and turns', (t) => {
  const reply = call(t, 'reply = { result: prompt, total_cost_usd: 0.5, num_turns: 3 };');
  assert.deepEqual(reply, { text: 'line 1\nline 2 "with quotes"', costUsd: 0.5, turns: 3, exhausted: false });
});

test('an API error or output without JSON is infrastructure; a blown budget is an agent result', async (t) => {
  await t.test('no JSON', () => assert.throws(() => call(t, "reply = 'sandbox unavailable';"), InfraError));
  await t.test('is_error', () => assert.throws(() => call(t, "reply = { is_error: true, result: 'API Error: 529' };"), /529/));
  await t.test('budget', () => {
    assert.equal(call(t, "reply = { is_error: true, subtype: 'error_max_budget_usd', total_cost_usd: 1 };").exhausted, true);
  });
});

test('projectPermissions reads the list from the installed settings', (t) => {
  const dir = tempProject(t, { '.claude/settings.json': { permissions: { allow: ['Bash(npm run verify)', 'Bash(npm run lint)'] } } });
  assert.deepEqual(projectPermissions(dir), ['--allowedTools', 'Bash(npm run verify),Bash(npm run lint)']);
});

test('a model with shell metacharacters is refused', () => {
  assert.throws(() => runClaude({ cwd: '.', prompt: '', model: 'opus & calc' }), /invalid model/);
});

test('statistics', () => {
  assert.equal(passAll(5, 5, 3), 1);
  assert.equal(passAll(2, 5, 3), 0);
  assert.equal(passAll(4, 5, 3), (4 / 5) * (3 / 4) * (2 / 3));
  assert.equal(passAll(2, 2, 3), null);
  const [low, high] = wilson(5, 5);
  assert.ok(low > 0.56 && low < 0.57 && high === 1, 'with 5/5 the lower bound is still ~57%');
});

test('changedFiles sees changes, additions and removals', () => {
  const before = new Map([['a', '1'], ['b', '1'], ['c', '1']]);
  const after = new Map([['a', '1'], ['b', '2'], ['d', '1']]);
  assert.deepEqual(changedFiles(before, after), ['b', 'c', 'd']);
});

test('every task declares a prompt, a budget and why the starting state fails', () => {
  const tasks = loadTasks();
  assert.ok(tasks.length >= 5);
  for (const task of tasks) {
    assert.ok(task.prompt && task.maxBudgetUsd > 0, task.id);
    assert.ok(task.failsAtStart.length > 0, task.id);
  }
});

test('without --yes, run.mjs only shows the maximum cost', () => {
  const run = runNode('evals/run.mjs', ['--trials', '2'], { env: { ...process.env, HARNESS_CLAUDE: '["does-not-exist"]' } });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /up to US\$ 12\.00/);
});

test('judge: the artifact is fenced by an unpredictable marker and the calibration labels do not leak', (t) => {
  const env = {
    ...process.env,
    HARNESS_CLAUDE: fakeClaude(t, `
      const [fence] = /artifact-[0-9a-f-]{36}/.exec(prompt) ?? [];
      const ok = fence && prompt.split('\\n').filter((l) => l === fence).length === 2 && !prompt.includes('calibration');
      reply = { result: 'Verdict:\\n' + JSON.stringify({ reasoning: 'x', verdict: ok ? 'pass' : 'fail' }) };`),
  };
  const dir = tempProject(t, { 'pr.md': 'Fixes a double charge.' });
  const run = runNode('evals/judge.mjs', [RUBRIC, join(dir, 'pr.md')], { env });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test('judge: an infrastructure failure never becomes a verdict', (t) => {
  const env = { ...process.env, HARNESS_CLAUDE: fakeClaude(t, "reply = { result: 'no idea' };") };
  const dir = tempProject(t, { 'pr.md': 'x' });
  const run = runNode('evals/judge.mjs', [RUBRIC, join(dir, 'pr.md')], { env });
  assert.equal(run.status, 2);
  assert.equal(run.stdout, '');
});

test('judge: --calibrate rejects a judge that passes everything', (t) => {
  const env = { ...process.env, HARNESS_CLAUDE: fakeClaude(t, `reply = { result: '{"reasoning":"x","verdict":"pass"}' };`) };
  const run = runNode('evals/judge.mjs', [RUBRIC, '--calibrate'], { env });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /4\/10/);
});

test('control arm: the agent layer goes, the sandbox, permissions and project gates stay', (t) => {
  const dir = tempProject(t, {
    'AGENTS.md': 'x',
    'CLAUDE.md': 'x',
    'docs/adr/0002.md': 'x',
    'tests/hooks/a.test.mjs': 'x',
    '.claude/settings.json': { permissions: { allow: ['Bash(npm run lint)'], deny: ['Read(**/.env)'] }, sandbox: { enabled: true }, hooks: { Stop: [] } },
    '.claude/rules/a.md': 'x',
    '.claude/skills/a/SKILL.md': 'x',
    '.claude/agents/a.md': 'x',
    '.claude/hooks/lib/spec-analysis.mjs': 'used by scripts/',
    'eslint.config.mjs': 'x',
    'package.json': { scripts: { 'test:hooks': 'node --test', lint: 'eslint' } },
  });
  stripHarness(dir);
  for (const gone of ['AGENTS.md', 'CLAUDE.md', 'docs', 'tests', '.claude/rules', '.claude/skills', '.claude/agents']) assert.equal(existsSync(join(dir, gone)), false, gone);
  for (const stays of ['eslint.config.mjs', '.claude/hooks/lib/spec-analysis.mjs']) assert.ok(existsSync(join(dir, stays)), stays);
  const settings = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8'));
  assert.equal(settings.hooks, undefined);
  assert.equal(settings.sandbox.enabled, true);
  assert.deepEqual(settings.permissions.deny, ['Read(**/.env)']);
  const { scripts } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  assert.doesNotMatch(scripts['test:hooks'], /--test/, 'without tests/, the control verify cannot fail because of the harness');
  assert.equal(scripts.lint, 'eslint');
});

test('difference between arms: Newcombe interval', () => {
  // Example published by Newcombe (1998), method 10: 56/70 against 48/80.
  const [delta, low, high] = difference([48, 80], [56, 70]);
  assert.ok(Math.abs(delta - 0.2) < 1e-9);
  assert.ok(Math.abs(low - 0.0524) < 5e-4 && Math.abs(high - 0.3339) < 5e-4, low + ' ' + high);
});

const result = (arm, passes, extra = {}) => ({
  arm, model: 'm', claude: '2.1.332', kit: '1.0.0', trials: 5,
  results: [{ task: 'a', passes, valid: 5, costUsd: 1, infra: 0 }],
  ...extra,
});

test('compare.mjs claims a gain only when the interval excludes zero', (t) => {
  const run = (control, harness) => {
    const dir = tempProject(t, { 'c.json': control, 'h.json': harness });
    return runNode('evals/compare.mjs', [join(dir, 'c.json'), join(dir, 'h.json')]);
  };
  assert.match(run(result('control', 0), result('harness', 5)).stdout, /improvement/);
  assert.match(run(result('control', 3), result('harness', 4)).stdout, /inconclusive/);
  assert.match(run(result('control', 5), result('harness', 0)).stdout, /regression/);
  assert.equal(run(result('harness', 3), result('harness', 4)).status, 1, 'both files come from the same arm');
  assert.equal(run(result('control', 3), result('harness', 4, { model: 'other' })).status, 1, 'different models');
  const anonymous = run(result('control', 3, { model: null }), result('harness', 4, { model: null }));
  assert.equal(anonymous.status, 1, 'without the recorded model there is no way to tell it was the same');
  assert.match(anonymous.stderr, /model/);
  const infra = result('harness', 4);
  infra.results[0].infra = 1;
  assert.equal(run(result('control', 3), infra).status, 1, 'infrastructure failure');
  const legacy = (arm) => ({ ...result(arm, 3), results: [{ tarefa: 'a', acertos: 3, validas: 5, custoUsd: 1, infra: 0 }] });
  const old = run(legacy('control'), legacy('harness'));
  assert.equal(old.status, 1, 'results from before the key rename');
  assert.match(old.stderr, /older version/);
});

test('run.mjs refuses an unknown arm', () => {
  assert.equal(runNode('evals/run.mjs', ['--arm', 'other']).status, 1);
});

test('a real measurement requires --model: the default model changes without notice', () => {
  const run = runNode('evals/run.mjs', ['--yes'], { env: { ...process.env, HARNESS_CLAUDE: '["does-not-exist"]' } });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /--model/);
});

test('the recorded version changes with the kit content, not with local files', (t) => {
  const dir = tempProject(t, { 'kit/VERSION': '1.2.3\n', 'AGENTS.md': 'a\nb\n', '.claude/settings.json': '{}' });
  const before = kitVersion(dir);
  assert.match(before, /^1\.2\.3\+[0-9a-f]{12}$/);
  writeFiles(dir, {
    'AGENTS.md': 'a\r\nb\r\n',
    '.claude/settings.local.json': '{}',
    '.claude/plans/x.md': 'x',
    'evals/results/x.json': '{}',
    'evals/summaries/x.json': '{}',
    'node_modules/x/a.js': 'x',
    '.git/HEAD': 'x',
  });
  assert.equal(kitVersion(dir), before);
  writeFiles(dir, { '.claude/rules/new.md': 'x' });
  assert.notEqual(kitVersion(dir), before);
});
