#!/usr/bin/env node
// SessionStart: records the state of the code when the session starts, so the Stop hook checks only what changed in it.
// resume/compact continue the same session, so they do not replace an existing baseline.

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
  // Without a baseline the Stop hook always verifies; a failure here never loosens the gate.
  console.error('session-baseline: ' + error.message);
  process.exit(1);
}
