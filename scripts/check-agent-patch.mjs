#!/usr/bin/env node
// Trust boundary of .github/workflows/agent-task.yml. Applies the patch made by the agent job to the index and refuses
// everything an automated PR must not carry. Runs from the base branch and executes nothing from the patch.
// Usage: node scripts/check-agent-patch.mjs <file.patch>

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { classify } from '../.claude/hooks/lib/paths.mjs';
import { SOURCE_ROOTS } from './lib/project.mjs';

const MAX_LINES = Number(process.env.MAX_PATCH_LINES) || 1500;
/** A list of what is allowed, not of what is not: an unknown file at the root may be run by some tool. */
const ALLOWED = new RegExp('^(?:' + [...SOURCE_ROOTS, 'e2e'].join('|') + ')/');
const HIDDEN = /(?:^|\/)\./;
const [patch] = process.argv.slice(2);

function reject(reasons) {
  console.error('check-agent-patch REFUSED the patch:\n- ' + reasons.join('\n- '));
  process.exit(1);
}

function git(...args) {
  const run = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) reject(['git ' + args[0] + ' failed: ' + (run.stderr || run.error?.message || '').trim()]);
  return run.stdout;
}

if (!patch) reject(['usage: check-agent-patch.mjs <file.patch>']);
git('apply', '--index', '--allow-empty', resolve(patch));

// --no-renames: moving a protected file shows up as its deletion.
const raw = git('diff', '--cached', '--raw', '--no-renames', '-z', 'HEAD').split('\0').filter(Boolean);
if (raw.length === 0) reject(['empty patch: the agent changed nothing.']);

const problems = [];
for (let i = 0; i < raw.length; i += 2) {
  const [oldMode, newMode] = raw[i].slice(1).split(' ');
  const path = raw[i + 1];
  if (!ALLOWED.test(path) || HIDDEN.test(path)) problems.push(path + ': outside application code, changes only through a human PR.');
  else if (classify(path)) problems.push(path + ': protected path, changes only through a human PR.');
  if (newMode !== '000000' && newMode !== '100644' && !(newMode === '100755' && newMode === oldMode)) problems.push(path + ': mode ' + newMode + ' (symlink, submodule or executable).');
}

const lines = git('diff', '--cached', '--numstat', '--no-renames', 'HEAD')
  .split('\n')
  .reduce((sum, line) => sum + (line.split('\t').slice(0, 2).reduce((n, value) => n + (Number(value) || 0), 0)), 0);
if (lines > MAX_LINES) problems.push(lines + ' lines changed; the limit for human review is ' + MAX_LINES + '.');

if (problems.length > 0) reject(problems);
console.log('check-agent-patch OK: ' + raw.length / 2 + ' file(s), ' + lines + ' line(s).');
