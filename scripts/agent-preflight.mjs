#!/usr/bin/env node
// Preflight antes de delegar uma tarefa longa ao agente:
// 1) Verifica working tree limpo.
// 2) Recusa delegação direta na branch main/master.
// 3) Cria tag de retorno pre-agent-<timestamp> para rollback determinístico via git.

import { spawnSync } from 'node:child_process';

function git(args) {
  return spawnSync('git', args, { encoding: 'utf8' });
}

const status = git(['status', '--porcelain']);
if (status.status !== 0) {
  console.error('agent-preflight: este diretório não é um repositório Git válido.');
  process.exit(1);
}

if (status.stdout.trim() !== '') {
  console.error('agent-preflight: working tree sujo. Faça commit ou stash antes de delegar ao agente.');
  process.exit(1);
}

const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
if (branch === 'main' || branch === 'master') {
  console.error('agent-preflight: você está em "' + branch + '". Crie uma branch ou worktree por tarefa antes de delegar.');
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
console.log('- Tag de retorno criada: ' + tag);
console.log('- Rollback de emergência: git reset --hard ' + tag + ' && git clean -n');
