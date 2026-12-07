#!/usr/bin/env node
// Fronteira de confiança do .github/workflows/agent-task.yml. Aplica no índice o patch produzido pelo job do agente e recusa
// tudo que um PR automático não pode carregar. Roda a partir da branch base e não executa nada do patch.
// Uso: node scripts/check-agent-patch.mjs <arquivo.patch>

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { classify } from '../.claude/hooks/lib/paths.mjs';
import { SOURCE_ROOTS } from './lib/project.mjs';

const MAX_LINES = Number(process.env.MAX_PATCH_LINES) || 1500;
/** Lista do que pode, não do que não pode: um arquivo desconhecido na raiz pode ser executado por alguma ferramenta. */
const ALLOWED = new RegExp('^(?:' + [...SOURCE_ROOTS, 'e2e'].join('|') + ')/');
const HIDDEN = /(?:^|\/)\./;
const [patch] = process.argv.slice(2);

function reject(reasons) {
  console.error('check-agent-patch RECUSOU o patch:\n- ' + reasons.join('\n- '));
  process.exit(1);
}

function git(...args) {
  const run = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) reject(['git ' + args[0] + ' falhou: ' + (run.stderr || run.error?.message || '').trim()]);
  return run.stdout;
}

if (!patch) reject(['uso: check-agent-patch.mjs <arquivo.patch>']);
git('apply', '--index', '--allow-empty', resolve(patch));

// --no-renames: mover um arquivo protegido aparece como remoção dele.
const raw = git('diff', '--cached', '--raw', '--no-renames', '-z', 'HEAD').split('\0').filter(Boolean);
if (raw.length === 0) reject(['patch vazio: o agente não mudou nada.']);

const problems = [];
for (let i = 0; i < raw.length; i += 2) {
  const [oldMode, newMode] = raw[i].slice(1).split(' ');
  const path = raw[i + 1];
  if (!ALLOWED.test(path) || HIDDEN.test(path)) problems.push(path + ': fora do código de aplicação, só muda por PR humano.');
  else if (classify(path)) problems.push(path + ': caminho protegido, só muda por PR humano.');
  if (newMode !== '000000' && newMode !== '100644' && !(newMode === '100755' && newMode === oldMode)) problems.push(path + ': modo ' + newMode + ' (symlink, submódulo ou executável).');
}

const lines = git('diff', '--cached', '--numstat', '--no-renames', 'HEAD')
  .split('\n')
  .reduce((sum, line) => sum + (line.split('\t').slice(0, 2).reduce((n, value) => n + (Number(value) || 0), 0)), 0);
if (lines > MAX_LINES) problems.push(lines + ' linhas alteradas; o limite para revisão humana é ' + MAX_LINES + '.');

if (problems.length > 0) reject(problems);
console.log('check-agent-patch OK: ' + raw.length / 2 + ' arquivo(s), ' + lines + ' linha(s).');
