#!/usr/bin/env node
// SessionStart: registra o estado do código no início da sessão, para o Stop hook verificar só o que mudou nela.
// resume/compact continuam a mesma sessão, então não substituem uma baseline existente.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectRoot } from './lib/paths.mjs';
import { codeFingerprint, readState, writeState } from './lib/state.mjs';

try {
  const event = JSON.parse(readFileSync(0, 'utf8'));
  const base = resolve(process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd());
  const root = projectRoot(resolve(event.cwd ?? base), base);
  const continues = event.source === 'resume' || event.source === 'compact';
  if (!continues || !readState(root, event.session_id).verified) {
    writeState(root, event.session_id, { verified: codeFingerprint(root) });
  }
} catch (error) {
  // Sem baseline o Stop hook verifica sempre; a falha aqui nunca afrouxa o gate.
  console.error('session-baseline: ' + error.message);
  process.exit(1);
}
