// Utilities shared by the suites (zero external dependencies).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const HOOKS_DIR = join(REPO_ROOT, '.claude', 'hooks');

export function runHook(hookFile, payload, env = {}) {
  return spawnSync(process.execPath, [join(HOOKS_DIR, hookFile)], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: REPO_ROOT, ...env },
  });
}

export function runNode(script, args = [], options = {}) {
  return spawnSync(process.execPath, [join(REPO_ROOT, script), ...args], { encoding: 'utf8', ...options });
}

export function writeFiles(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    const full = join(dir, name);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
}

/** Creates a temp directory with the given files and removes it at the end of the test. */
export function tempProject(t, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'harness-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  writeFiles(dir, files);
  return dir;
}

const TMP_VARS = ['TMPDIR', 'TMP', 'TEMP'];

/**
 * Points the OS temp dir at a link for the duration of the test. The same folder gets three names, as on
 * Windows CI: the temp dir as reported (link), an alias of the folder (stands in for the 8.3 short name
 * C:\Users\RUNNER~1, or /var on macOS) and its real name (C:\Users\runneradmin, /private/var).
 */
export function linkedTmpdir(t) {
  const real = mkdtempSync(join(tmpdir(), 'harness-test-'));
  const alias = real + '-alias';
  const link = real + '-link';
  symlinkSync(real, alias, 'junction');
  symlinkSync(alias, link, 'junction');
  const saved = TMP_VARS.map((name) => [name, process.env[name]]);
  for (const name of TMP_VARS) process.env[name] = link;
  t.after(() => {
    for (const [name, value] of saved) value === undefined ? delete process.env[name] : (process.env[name] = value);
    for (const dir of [link, alias, real]) rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  return { real, names: [link, alias, real] };
}

const GIT_FLAGS = [
  '-c', 'user.name=test',
  '-c', 'user.email=test@example.invalid',
  '-c', 'core.autocrlf=false',
  '-c', 'commit.gpgsign=false',
];

export function git(cwd, ...args) {
  const run = spawnSync('git', [...GIT_FLAGS, ...args], { cwd, encoding: 'utf8' });
  if (run.status !== 0) throw new Error('git ' + args.join(' ') + ' failed: ' + run.stderr);
  return run.stdout;
}

export function gitProject(t, files) {
  const dir = tempProject(t, files);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  return dir;
}

/** cpSync filter: leaves out the other checkouts Claude Code keeps in .claude/worktrees/. */
export const notWorktree = (src) => !/[\\/]\.claude[\\/]worktrees([\\/]|$)/.test(src);
