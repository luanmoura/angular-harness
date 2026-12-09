#!/usr/bin/env node
// PreToolUse (Bash|PowerShell) of the read-only subagents: allowlist of Git queries.
// Anything else, internal errors included, blocks with exit 2.

import { readFileSync } from 'node:fs';

const SUBCOMMANDS = new Set(['diff', 'log', 'show', 'status', 'merge-base', 'rev-parse']);
const FORBIDDEN = /^(?:--output|-o|--ext-diff|--textconv|--no-index|--exec|-c|-O)(?:=|$)/;

function block(reason) {
  console.error('Blocked (read-only subagent): ' + reason);
  process.exit(2);
}

try {
  // Dynamic import: an error in the libraries lands in the catch, not in exit 1, which Claude Code does not treat as a block.
  const { isSecret } = await import('./lib/paths.mjs');
  const { parseShell } = await import('./lib/shell.mjs');
  const event = JSON.parse(readFileSync(0, 'utf8'));
  if (event.tool_name !== 'Bash') block('use the Bash tool with git diff, log, show or status.');

  const command = String(event.tool_input?.command ?? '').trim();
  if (/[;&|><`$\n\r]/.test(command)) block('no chaining, redirection, multiple lines or command substitution.');

  const [parsed] = parseShell(command);
  const [program, subcommand, ...args] = parsed?.argv ?? [];
  if (program !== 'git' || !SUBCOMMANDS.has(subcommand)) block('only git ' + [...SUBCOMMANDS].join(', ') + '.');

  for (const arg of args) {
    const path = arg.slice(arg.indexOf(':') + 1);
    if (FORBIDDEN.test(arg)) block('option ' + arg + ' is not allowed.');
    if (isSecret(arg) || isSecret(path)) block('path ' + arg + ' is a secret.');
    if (/^(?:\/|~|[A-Za-z]:[\\/])|(?:^|[\\/])\.\.[\\/]/.test(arg)) block('path ' + arg + ' leaves the repository.');
  }
} catch (error) {
  block('could not evaluate the command (' + error.message + ').');
}
