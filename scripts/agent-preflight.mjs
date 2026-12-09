#!/usr/bin/env node
// Preflight before handing a long task to the agent:
// 1) Checks that the working tree is clean.
// 2) Refuses to delegate straight on the main/master branch.
// 3) Creates a pre-agent-<timestamp> return tag for a deterministic git rollback.

import { spawnSync } from 'node:child_process';

function git(args) {
  return spawnSync('git', args, { encoding: 'utf8' });
}

const status = git(['status', '--porcelain']);
if (status.status !== 0) {
  console.error('agent-preflight: this directory is not a valid Git repository.');
  process.exit(1);
}

if (status.stdout.trim() !== '') {
  console.error('agent-preflight: dirty working tree. Commit or stash before handing work to the agent.');
  process.exit(1);
}

const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
if (branch === 'main' || branch === 'master') {
  console.error('agent-preflight: you are on "' + branch + '". Create one branch or worktree per task before delegating.');
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const tag = 'pre-agent-' + stamp;
const tagged = git(['tag', tag]);
if (tagged.status !== 0) {
  console.error('agent-preflight: falha ao criar tag ' + tag + ': ' + tagged.stderr.trim());
  process.exit(1);
}

console.log('Preflight OK.');
console.log('- Branch: ' + branch);
console.log('- Return tag created: ' + tag);
console.log('- Emergency rollback: git reset --hard ' + tag + ' && git clean -n');
