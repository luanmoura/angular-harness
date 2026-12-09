#!/usr/bin/env node
// PostToolUse (Edit|Write): runs ESLint (.ts/.html) or Stylelint (.css/.scss) on the edited file.
// Contract: exit 0 clean or out of scope; exit 2 violation (stderr goes back to the agent);
// exit 1 infrastructure or configuration error (warns, does not block: the Stop hook and CI still check).

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { isInside, projectRoot } from './lib/paths.mjs';

// Runs the JS entrypoint with Node itself: avoids the Windows .cmd shims.
const ESLINT = { name: 'ESLint', entry: 'eslint/bin/eslint.js', args: ['--max-warnings=0', '--no-warn-ignored'], violation: 1, hint: 'Fix the cause; do not use eslint-disable or @ts-ignore.' };
const STYLELINT = { name: 'Stylelint', entry: 'stylelint/bin/stylelint.mjs', args: ['--max-warnings=0', '--allow-empty-input'], violation: 2, hint: 'Use semantic tokens (var(--color-*), var(--space-*), var(--radius-*)); do not change the configuration.' };
const TOOLS = { '.ts': ESLINT, '.html': ESLINT, '.css': STYLELINT, '.scss': STYLELINT };
const IGNORED = /(?:^|\/)(?:node_modules|dist|\.angular|coverage)\/|(?:^|\/)src\/gen\//;

function warn(message) {
  console.error('lint-file: ' + message);
  process.exit(1);
}

let event;
try {
  event = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  warn('invalid stdin; file not checked.');
}

const base = resolve(process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd());
const target = event.tool_input?.file_path;
if (!target) process.exit(0);

const abs = resolve(base, target);
const root = projectRoot(abs, base);
const rel = relative(root, abs).replaceAll('\\', '/');
const tool = TOOLS[extname(abs).toLowerCase()];
if (!tool || !isInside(abs, root) || IGNORED.test(rel) || !existsSync(abs)) process.exit(0);

const entry = join(root, 'node_modules', tool.entry);
if (!existsSync(entry)) warn(tool.name + ' not found in node_modules (run npm ci). ' + rel + ' was not checked.');

const run = spawnSync(process.execPath, [entry, ...tool.args, rel], { cwd: root, encoding: 'utf8', timeout: 50_000 });
if (run.error) warn('failed to run ' + tool.name + ' (' + run.error.message + ').');
if (run.status === 0) process.exit(0);

const output = (run.stdout + '\n' + run.stderr).trim().split(/\r?\n/).slice(0, 40).join('\n');
if (run.status !== tool.violation) warn(tool.name + ' configuration error (exit ' + run.status + '), not a code error:\n' + output);

console.error(tool.name + ' rejected ' + rel + ' (zero warnings tolerated). ' + tool.hint + '\n' + output);
process.exit(2);
