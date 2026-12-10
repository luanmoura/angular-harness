#!/usr/bin/env node
// Measures the harness: the agent solves tasks in the reference app with the kit's real instructions, rules, skills and hooks.
//   node evals/run.mjs --validate                 proves the tasks are fair; does not call the model and costs nothing
//   node evals/run.mjs --trials 5 --model <model> --yes   runs for real and spends credits; without --yes it only shows the maximum cost
//   options: --label <name>  --task <id>  --model <model>  --arm harness|control
// --arm control runs the same tasks without instructions, rules, skills, subagents and hooks. Compare both with evals/compare.mjs.
// The detail goes to evals/results (outside Git) and the summary to evals/summaries: commit it, it is the evidence of what the kit delivers.
// HARNESS_WORKSPACE=<folder> reuses the grader's node_modules between runs.
// Exit 0: done. Exit 1: invalid task or usage error. Exit 2: there was an infrastructure failure; do not compare the numbers.

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { KIT, kitVersion } from '../kit/lib/workspace.mjs';
import { claudeVersion } from '../scripts/lib/project.mjs';
import { InfraError, projectPermissions, runClaude } from './lib/claude.mjs';
import { passAll, round, wilson } from './lib/stats.mjs';
import { changedFiles, grade, loadTasks, overlay, prepare, snapshot } from './lib/tasks.mjs';

const { values: opts } = parseArgs({
  options: {
    validate: { type: 'boolean', default: false },
    yes: { type: 'boolean', default: false },
    trials: { type: 'string', default: '5' },
    label: { type: 'string', default: 'run' },
    task: { type: 'string' },
    model: { type: 'string' },
    arm: { type: 'string', default: 'harness' },
  },
});
const trials = Number(opts.trials);
if (!Number.isInteger(trials) || trials < 1 || !/^[\w.-]+$/.test(opts.label)) {
  console.error('evals: --trials must be a positive integer and --label only accepts letters, digits, dot and hyphen.');
  process.exit(1);
}

if (!['harness', 'control'].includes(opts.arm)) {
  console.error('evals: --arm accepts harness or control.');
  process.exit(1);
}

if (opts.yes && !opts.validate && !opts.model) {
  console.error('evals: pass --model. The default model changes without notice, and without it recorded the arms do not compare.');
  process.exit(1);
}

const tasks = loadTasks(opts.task);
const maxCost = tasks.reduce((sum, task) => sum + task.maxBudgetUsd, 0) * trials;
if (!opts.validate && !opts.yes) {
  console.log(tasks.length + ' task(s) x ' + trials + ' trials: up to US$ ' + maxCost.toFixed(2) + '. Repeat with --yes to run.');
  process.exit(0);
}

const temp = mkdtempSync(join(tmpdir(), 'harness-evals-'));
const grader = process.env.HARNESS_WORKSPACE ?? join(temp, 'grader');
process.on('exit', () => rmSync(temp, { recursive: true, force: true, maxRetries: 5 }));

/** A task only measures something if the starting state fails for exactly the declared reasons and the reference solution passes. */
function validate() {
  let invalid = 0;
  for (const task of tasks) {
    const atStart = Object.keys(grade(task, temp, [], grader)).sort();
    const declared = [...task.failsAtStart, ...(task.mustChange ?? []).map((file) => 'changes ' + file)].sort();

    prepare(task, grader);
    const before = snapshot(grader);
    overlay(task, 'solution', grader);
    const changed = changedFiles(before, snapshot(grader));
    const solved = grade(task, join(task.dir, 'solution'), changed, grader);

    const problems = Object.entries(solved).map(([name, detail]) => 'the reference solution fails "' + name + '":\n' + detail);
    if (atStart.join() !== declared.join()) {
      problems.unshift('the starting state fails [' + atStart.join(', ') + '], but the task declares [' + declared.join(', ') + ']');
    }
    console.log((problems.length > 0 ? 'INVALID ' : 'OK      ') + task.id);
    for (const problem of problems) console.log('  - ' + problem.replaceAll('\n', '\n    '));
    if (problems.length > 0) invalid++;
  }
  return invalid === 0 ? 0 : 1;
}

function runTrial(task, index) {
  const dir = join(temp, task.id + '-' + index);
  try {
    prepare(task, dir, opts.arm);
    // The agent, the reviewer and the hooks expect a repository with a main branch.
    const git = (...args) => {
      const run = spawnSync('git', ['-c', 'user.name=eval', '-c', 'user.email=eval@example.invalid', ...args], { cwd: dir, encoding: 'utf8' });
      if (run.status !== 0) throw new InfraError('git ' + args[0] + ': ' + (run.stderr || run.error?.message || '').trim());
    };
    git('init', '-q', '-b', 'main');
    git('add', '-A');
    git('commit', '-qm', 'base', '--no-gpg-sign', '--no-verify');
    git('switch', '-qc', 'task');

    const before = snapshot(dir);
    const reply = runClaude({
      cwd: dir,
      prompt: task.prompt,
      model: opts.model,
      args: ['--permission-mode', 'acceptEdits', '--max-budget-usd', String(task.maxBudgetUsd), '--strict-mcp-config', ...projectPermissions(dir)],
    });
    const changed = changedFiles(before, snapshot(dir));
    const failed = grade(task, dir, changed, grader);
    return { passed: Object.keys(failed).length === 0, changed, failed, ...reply };
  } catch (error) {
    if (error instanceof InfraError) return { infra: error.message };
    throw error;
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

function summarize(task, runs) {
  const valid = runs.filter((run) => !run.infra);
  const passed = valid.filter((run) => run.passed).length;
  const cost = valid.reduce((sum, run) => sum + run.costUsd, 0);
  const failedChecks = {};
  for (const name of valid.flatMap((run) => Object.keys(run.failed))) failedChecks[name] = (failedChecks[name] ?? 0) + 1;
  return {
    task: task.id,
    passed: passed + '/' + valid.length,
    passes: passed,
    valid: valid.length,
    ci95: wilson(passed, valid.length).map((value) => round(value, 2)).join(' to '),
    'pass^3': round(passAll(passed, valid.length, 3)),
    costUsd: round(cost, 4),
    costPerPassUsd: passed > 0 ? round(cost / passed, 4) : null,
    infra: runs.length - valid.length,
    failedChecks,
    runs,
  };
}

function measure() {
  const kit = kitVersion(); // before running: an edit to the kit during the measurement does not change what was recorded
  const results = tasks.map((task) => {
    const runs = [];
    for (let i = 1; i <= trials; i++) {
      const run = runTrial(task, i);
      runs.push(run);
      const outcome = run.infra ? 'INFRA: ' + run.infra : run.passed ? 'passed' : 'failed ' + Object.keys(run.failed).join(', ');
      console.log(task.id + ' ' + i + '/' + trials + ': ' + outcome);
    }
    return summarize(task, runs);
  });

  const out = join(KIT, 'evals/results');
  mkdirSync(out, { recursive: true });
  const date = new Date().toISOString();
  const file = join(out, date.replace(/[:.]/g, '-') + '-' + opts.arm + '-' + opts.label + '.json');
  const header = { date, label: opts.label, arm: opts.arm, model: opts.model, claude: claudeVersion(), kit, trials };
  writeFileSync(file, JSON.stringify({ ...header, results }, null, 2));
  const summary = join(KIT, 'evals/summaries', basename(file));
  mkdirSync(join(KIT, 'evals/summaries'), { recursive: true });
  writeFileSync(summary, JSON.stringify({ ...header, results: results.map(({ runs: _runs, ...row }) => row) }, null, 2) + '\n');
  console.table(results.map(({ failedChecks: _checks, runs: _runs, passes: _passes, valid: _valid, ...row }) => row));
  console.log('Details in ' + file + '\nSummary in ' + summary);
  if (results.every((result) => result.infra === 0)) return 0;
  console.error('There were infrastructure failures (left out of the pass count). Fix the cause and repeat before comparing.');
  return 2;
}

process.exitCode = opts.validate ? validate() : measure();
