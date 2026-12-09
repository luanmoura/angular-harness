#!/usr/bin/env node
// PreToolUse (Edit|Write|NotebookEdit|Bash|PowerShell and MCP tools): applies the policy in lib/policy.mjs.
// Contract: a decision (deny/ask) as JSON on stdout with exit 0; no output = the normal permission flow goes on.
// Fails closed: an unreadable event, a broken library or an internal error blocks with exit 2.

import { readFileSync } from 'node:fs';

try {
  // Dynamic import: an error in the libraries lands in the catch, not in exit 1, which Claude Code does not treat as a block.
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
  console.error('guard-pretool: could not evaluate the action, so it was blocked (' + error.message + ').');
  process.exit(2);
}
