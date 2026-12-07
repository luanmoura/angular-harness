#!/usr/bin/env node
// PreToolUse (Edit|Write|NotebookEdit|Bash|PowerShell e ferramentas MCP): aplica a política de lib/policy.mjs.
// Contrato: decisão (deny/ask) em JSON no stdout com exit 0; sem saída = segue o fluxo normal de permissões.
// Falha fechado: evento ilegível, biblioteca quebrada ou erro interno bloqueia com exit 2.

import { readFileSync } from 'node:fs';

try {
  // Importação dinâmica: um erro nas bibliotecas cai no catch, e não em exit 1, que o Claude Code não trata como bloqueio.
  const { evaluate } = await import('./lib/policy.mjs');
  const event = JSON.parse(readFileSync(0, 'utf8'));
  const result = evaluate(event, { root: process.env.CLAUDE_PROJECT_DIR || event.cwd });
  if (result) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: result.decision,
        permissionDecisionReason: result.reason,
      },
    }));
  }
} catch (error) {
  console.error('guard-pretool: não consegui avaliar a ação, então ela foi bloqueada (' + error.message + ').');
  process.exit(2);
}
