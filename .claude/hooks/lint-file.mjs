#!/usr/bin/env node
// PostToolUse (Edit|Write): roda ESLint (.ts/.html) ou Stylelint (.css/.scss) no arquivo editado.
// Contrato: exit 0 limpo ou fora do escopo; exit 2 violação (stderr volta ao agente);
// exit 1 erro de infraestrutura ou configuração (avisa, não bloqueia — o Stop hook e o CI ainda verificam).

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { isInside, projectRoot } from './lib/paths.mjs';

// Roda o entrypoint JS com o próprio Node: evita os shims .cmd do Windows.
const ESLINT = { name: 'ESLint', entry: 'eslint/bin/eslint.js', args: ['--max-warnings=0', '--no-warn-ignored'], violation: 1, hint: 'Corrija a causa; não use eslint-disable nem @ts-ignore.' };
const STYLELINT = { name: 'Stylelint', entry: 'stylelint/bin/stylelint.mjs', args: ['--max-warnings=0', '--allow-empty-input'], violation: 2, hint: 'Use tokens semânticos (var(--color-*), var(--space-*), var(--radius-*)); não altere a configuração.' };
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
  warn('stdin inválido; arquivo não verificado.');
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
if (!existsSync(entry)) warn(tool.name + ' não encontrado em node_modules (rode npm ci). ' + rel + ' não foi verificado.');

const run = spawnSync(process.execPath, [entry, ...tool.args, rel], { cwd: root, encoding: 'utf8', timeout: 50_000 });
if (run.error) warn('falha ao executar ' + tool.name + ' (' + run.error.message + ').');
if (run.status === 0) process.exit(0);

const output = (run.stdout + '\n' + run.stderr).trim().split(/\r?\n/).slice(0, 40).join('\n');
if (run.status !== tool.violation) warn('erro de configuração do ' + tool.name + ' (exit ' + run.status + '), não de código:\n' + output);

console.error(tool.name + ' reprovou ' + rel + ' (zero warnings tolerados). ' + tool.hint + '\n' + output);
process.exit(2);
