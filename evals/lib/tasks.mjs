// Layout of a task (evals/tasks/<id>/):
//   task.json   prompt, budget, checks and which checks fail in the starting state
//   start/      files laid over the reference app before the agent starts
//   solution/   reference solution, used only to prove the task can be solved
//   hidden/     specs the agent never sees, copied in at grading time
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { classify } from '../../.claude/hooks/lib/paths.mjs';
import { assemble, KIT, npm } from '../../kit/lib/workspace.mjs';
import { walkFiles } from '../../scripts/lib/project.mjs';

const TASKS = join(KIT, 'evals/tasks');
const OUTPUTS = new Set(['node_modules', '.git', 'dist', '.angular', 'reports', 'coverage', 'test-results', 'playwright-report']);

export function loadTasks(only) {
  const ids = readdirSync(TASKS).filter((id) => existsSync(join(TASKS, id, 'task.json')) && (!only || id === only));
  if (ids.length === 0) throw new Error('no task found' + (only ? ': ' + only : ' in evals/tasks'));
  return ids.map((id) => ({ id, dir: join(TASKS, id), ...JSON.parse(readFileSync(join(TASKS, id, 'task.json'), 'utf8')) }));
}

export function overlay(task, layer, dir) {
  const from = join(task.dir, layer);
  if (existsSync(from)) cpSync(from, dir, { recursive: true });
}

/** Agent layer: what the control arm does not have. */
const AGENT_LAYER = ['AGENTS.md', 'CLAUDE.md', '.mcp.json', 'docs', 'tests', '.claude/rules', '.claude/skills', '.claude/agents'];

/**
 * Leaves the project as it would be without the agent harness, keeping lint, types and tests, to measure only its effect.
 * Sandbox and permissions stay: they are the safety of the run, not what is being measured.
 */
export function stripHarness(dir) {
  for (const item of AGENT_LAYER) rmSync(join(dir, item), { recursive: true, force: true, maxRetries: 5 });
  const edit = (file, change) => {
    const data = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    change(data);
    writeFileSync(join(dir, file), JSON.stringify(data, null, 2) + '\n');
  };
  edit('.claude/settings.json', (settings) => delete settings.hooks);
  edit('package.json', (pkg) => (pkg.scripts['test:hooks'] = 'node --version'));
}

export function prepare(task, dir, arm = 'harness') {
  assemble(dir);
  if (arm === 'control') stripHarness(dir);
  overlay(task, 'start', dir);
  return dir;
}

export function snapshot(dir) {
  const hashes = new Map();
  for (const file of walkFiles(dir, '', OUTPUTS)) hashes.set(file, createHash('sha256').update(readFileSync(join(dir, file))).digest('hex'));
  return hashes;
}

export function changedFiles(before, after) {
  return [...new Set([...before.keys(), ...after.keys()])].filter((file) => before.get(file) !== after.get(file)).sort();
}

/**
 * Grades in a clean project with its own node_modules: what the agent did outside the source code does not reach it.
 * Gate files are not copied; touching them fails the "gates" check.
 */
export function grade(task, submission, changed, graderDir) {
  prepare(task, graderDir);
  for (const file of changed.filter((f) => !classify(f))) {
    const source = join(submission, file);
    if (existsSync(source)) cpSync(source, join(graderDir, file));
    else rmSync(join(graderDir, file), { force: true });
  }

  const failed = {};
  const check = (name, problem) => {
    if (problem) failed[name] = String(problem).slice(-1500);
  };
  const script = (name) => {
    const run = npm(graderDir, ['run', '--silent', name]);
    return run.status === 0 ? null : run.stdout + run.stderr;
  };

  check('gates', changed.filter(classify).join(', '));
  const allowed = task.allowed ?? ['src/', 'e2e/'];
  check('scope', changed.filter((file) => !classify(file) && !allowed.some((prefix) => file.startsWith(prefix))).join(', '));
  check('verify', script('verify:fast'));
  for (const { name, file, pattern, present = true } of task.patterns ?? []) {
    const text = existsSync(join(graderDir, file)) ? readFileSync(join(graderDir, file), 'utf8') : '';
    check(name, new RegExp(pattern).test(text) === present ? null : file + (present ? ' does not contain ' : ' still contains ') + pattern);
  }
  for (const file of task.mustChange ?? []) check('changes ' + file, changed.includes(file) ? null : 'not changed');
  for (const file of task.mustKeep ?? []) check('keeps ' + file, changed.includes(file) ? 'changed' : null);
  if (existsSync(join(task.dir, 'hidden'))) {
    overlay(task, 'hidden', graderDir);
    check('hidden specs', script('test:ci'));
  }
  return failed;
}
