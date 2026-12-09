#!/usr/bin/env node
// Stop: the turn only ends if the code changed in this session passes `npm run verify:fast`.
// - Compares the content of the code with the session baseline (session-baseline.mjs): committing does not escape it,
//   and turns without code changes do not pay the cost.
// - In a worktree, checks the worktree, not the root the session started in.
// - Hanging or running out of time counts as a failure.
// - Anti-loop: lets the turn end if the same error repeats or after MAX_BLOCKS blocks in a row, warning the human.
// Contract: exit 0 lets it end; exit 2 blocks and returns stderr to the agent; exit 1 warns without blocking (infrastructure).

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { projectRoot } from './lib/paths.mjs';
import { codeFingerprint, readState, writeState } from './lib/state.mjs';

const MAX_BLOCKS = 4;
const TIMEOUT_MS = Number(process.env.HARNESS_VERIFY_TIMEOUT_MS) || 540_000; // lower than the hook timeout in settings.json
const IS_WIN = process.platform === 'win32';

function warn(message) {
  console.error('stop-verify: ' + message);
  process.exit(1);
}

/** Kills npm and its whole process tree (ng, vitest, browsers). */
function killTree(child) {
  if (IS_WIN) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else process.kill(-child.pid, 'SIGKILL');
}

function runScript(root, script) {
  return new Promise((done) => {
    const options = { cwd: root, env: { ...process.env, CI: 'true', NO_COLOR: '1' }, detached: !IS_WIN };
    const child = IS_WIN
      ? spawn('cmd.exe', ['/d', '/s', '/c', 'npm run --silent ' + script], options)
      : spawn('npm', ['run', '--silent', script], options);
    let output = '';
    let timedOut = false;
    const collect = (chunk) => {
      output = (output + chunk).slice(-200_000);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, TIMEOUT_MS);
    child.on('error', (error) => {
      clearTimeout(timer);
      done({ error, output });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ code, timedOut, output });
    });
  });
}

/** Strips what varies between identical runs (colors, times, durations, addresses) to recognize the same error. */
function normalize(output) {
  return output
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z?/g, '')
    .replace(/\b\d{1,2}:\d{2}:\d{2}(?:\.\d+)?\b/g, '')
    .replace(/\b\d+(?:[.,]\d+)?\s?(?:ms|s|m|seconds?|minutes?)\b/gi, '')
    .replace(/:\d{4,5}\b/g, '')
    .replace(/0x[0-9a-f]+/gi, '')
    .replace(/[ \t]+/g, ' ');
}

async function main() {
  let event = {};
  try {
    event = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    // Without an event there is no known session: go on and verify.
  }

  const base = resolve(process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd());
  const root = projectRoot(resolve(event.cwd ?? base), base);
  const worktree = root !== base;
  const manifest = join(root, 'package.json');
  if (!existsSync(manifest)) return;

  const state = readState(root, event.session_id);
  const current = codeFingerprint(root);
  if (state.verified === current) return;
  // A worktree opened mid-session has no baseline of its own: the root's counts, if the code is the same.
  if (worktree && !state.verified && !state.failure && readState(base, event.session_id).verified === current) return;

  let pkg;
  try {
    pkg = JSON.parse(readFileSync(manifest, 'utf8'));
  } catch (error) {
    console.error('invalid package.json: ' + error.message);
    process.exit(2);
  }
  const script = ['verify:fast', 'verify'].find((name) => pkg.scripts?.[name]);
  if (!script) warn('no "verify:fast" or "verify" script in package.json.');
  let run;
  if ((pkg.dependencies || pkg.devDependencies) && !existsSync(join(root, 'node_modules'))) {
    const missing = 'dependencies not installed; run npm ci. The code of this session was NOT verified.';
    if (!worktree) warn(missing);
    // A new worktree starts without node_modules: only warning would mean the gate never runs in it.
    run = { code: 1, output: missing + ' Folder: ' + root };
  }

  run ??= await runScript(root, script);
  if (run.error) warn('could not run npm run ' + script + ' (' + run.error.message + '). The code was NOT verified.');
  if (run.code === 0 && !run.timedOut) {
    writeState(root, event.session_id, { verified: current });
    return;
  }

  const tail = run.output.trim().split(/\r?\n/).slice(-60).join('\n').slice(-4000);
  const failure = createHash('sha256').update(normalize(tail)).digest('hex');
  const blocks = event.stop_hook_active ? (state.blocks ?? 0) : 0;
  const repeated = event.stop_hook_active && state.failure === failure;

  if (repeated || blocks >= MAX_BLOCKS) {
    writeState(root, event.session_id, { ...state, failure, blocks: 0 });
    const why = repeated ? 'the same error repeated' : blocks + ' attempts in a row failed';
    process.stdout.write(JSON.stringify({ systemMessage: 'Verification RED: npm run ' + script + ' did not pass and ' + why + '. The turn was let through to avoid a loop; review before trusting the result.' }));
    return;
  }

  writeState(root, event.session_id, { ...state, failure, blocks: blocks + 1 });
  const cause = run.timedOut ? 'exceeded the time limit of ' + TIMEOUT_MS / 1000 + ' s (hung test or watch mode?)' : 'failed (exit ' + run.code + ')';
  console.error('npm run ' + script + ' ' + cause + '. Fix the cause before finishing:\n' + tail);
  process.exitCode = 2;
}

await main();
