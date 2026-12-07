#!/usr/bin/env node
// PreToolUse (Bash|PowerShell) dos subagentes somente-leitura: allowlist de consultas do Git.
// Qualquer outra coisa — inclusive erro interno — bloqueia com exit 2.

import { readFileSync } from 'node:fs';

const SUBCOMMANDS = new Set(['diff', 'log', 'show', 'status', 'merge-base', 'rev-parse']);
const FORBIDDEN = /^(?:--output|-o|--ext-diff|--textconv|--no-index|--exec|-c|-O)(?:=|$)/;

function block(reason) {
  console.error('Bloqueado (subagente somente-leitura): ' + reason);
  process.exit(2);
}

try {
  // Importação dinâmica: um erro nas bibliotecas cai no catch, e não em exit 1, que o Claude Code não trata como bloqueio.
  const { isSecret } = await import('./lib/paths.mjs');
  const { parseShell } = await import('./lib/shell.mjs');
  const event = JSON.parse(readFileSync(0, 'utf8'));
  if (event.tool_name !== 'Bash') block('use a ferramenta Bash com git diff, log, show ou status.');

  const command = String(event.tool_input?.command ?? '').trim();
  if (/[;&|><`$\n\r]/.test(command)) block('sem encadeamento, redirecionamento, múltiplas linhas ou substituição de comandos.');

  const [parsed] = parseShell(command);
  const [program, subcommand, ...args] = parsed?.argv ?? [];
  if (program !== 'git' || !SUBCOMMANDS.has(subcommand)) block('apenas git ' + [...SUBCOMMANDS].join(', ') + '.');

  for (const arg of args) {
    const path = arg.slice(arg.indexOf(':') + 1);
    if (FORBIDDEN.test(arg)) block('a opção ' + arg + ' não é permitida.');
    if (isSecret(arg) || isSecret(path)) block('o caminho ' + arg + ' é de segredo.');
    if (/^(?:\/|~|[A-Za-z]:[\\/])|(?:^|[\\/])\.\.[\\/]/.test(arg)) block('o caminho ' + arg + ' sai do repositório.');
  }
} catch (error) {
  block('não consegui avaliar o comando (' + error.message + ').');
}
