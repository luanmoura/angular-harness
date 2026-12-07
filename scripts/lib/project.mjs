// Utilitários compartilhados pelos scripts (zero dependências externas).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripComments } from '../../.claude/hooks/lib/spec-analysis.mjs';

export const SOURCE_ROOTS = ['src', 'libs', 'projects', 'apps'];
export const IGNORED_DIRS = new Set(['node_modules', 'dist', '.angular', '.git', 'coverage', 'reports', 'design-tokens', 'gen']);

/** Aceita os comentários e vírgulas finais que o Angular CLI e o VS Code gravam em tsconfig.json e angular.json. */
export function parseJsonc(text) {
  return JSON.parse(stripComments(text.replace(/^﻿/, '')).replace(/,(\s*[}\]])/g, '$1'));
}

export const readJsonc = (file) => parseJsonc(readFileSync(file, 'utf8'));

/**
 * Versão do Claude Code do PATH ('2.1.332'), ou null se ele não responde.
 * HARNESS_CLAUDE troca o executável nos testes: um array JSON com comando e argumentos.
 */
export function claudeVersion() {
  const [bin, ...prefix] = process.env.HARNESS_CLAUDE ? JSON.parse(process.env.HARNESS_CLAUDE) : ['claude'];
  // No Windows o claude pode ser um .cmd, que só roda via shell; aqui a linha de comando é fixa.
  const viaShell = process.platform === 'win32' && !process.env.HARNESS_CLAUDE;
  const run = viaShell
    ? spawnSync('claude --version', { shell: true, encoding: 'utf8', timeout: 20_000 })
    : spawnSync(bin, [...prefix, '--version'], { encoding: 'utf8', timeout: 20_000 });
  return run.status === 0 ? (/\d+\.\d+\.\d+/.exec(run.stdout)?.[0] ?? null) : null;
}

/** Percorre arquivos de forma determinística, devolvendo caminhos relativos a `root` com barras normais. */
export function* walkFiles(root, dir = '', ignored = IGNORED_DIRS) {
  const abs = join(root, dir);
  if (!existsSync(abs)) return;
  for (const entry of readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (ignored.has(entry.name)) continue;
    const rel = dir ? dir + '/' + entry.name : entry.name;
    if (entry.isDirectory()) yield* walkFiles(root, rel, ignored);
    else if (entry.isFile()) yield rel;
  }
}

/** O sandbox esconde este caminho dos comandos? Entre denyRead e allowRead, vale a regra mais específica que o cobre. */
export function sandboxHides(path, { denyRead = [], allowRead = [] }, { home, root }) {
  const normal = (text) => text.replaceAll('\\', '/').replace(/(?<=.)\/+$/, '');
  const expand = (rule) => normal(rule === '.' ? root : rule.replace(/^~(?=\/|$)/, () => home));
  const longest = (rules) => Math.max(-1, ...rules.map(expand).filter((dir) => (normal(path) + '/').startsWith(dir + '/')).map((dir) => dir.length));
  return longest(denyRead) > longest(allowRead);
}
