// Per-session state of the Stop hook, kept outside the project. Independent of Git: compares the content of the code.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CODE_DIRS = ['src', 'libs', 'projects', 'apps', 'packages', 'e2e', 'tokens', 'eslint', 'public', 'scripts', '.claude/hooks/lib'];
/** In the kit repository, the verified code is the harness itself. */
const KIT_DIRS = ['kit', 'config', 'evals', 'tests', 'fixtures', '.github', '.claude/hooks', '.claude/rules', '.claude/agents'];
const IGNORED = new Set(['node_modules', 'dist', '.angular', '.git', 'coverage', 'reports', 'test-results', 'playwright-report']);
/** Recreated by `tokens:build` on every check: a new worktree does not have it yet. */
const GENERATED = 'src/styles/tokens.css';
const ROOT_CONFIG = /\.(?:json|[cm]?[jt]s)$|^\.(?:prettier|stylelint|eslint|lighthouse|npm)/;

const sha = (value) => createHash('sha256').update(value).digest('hex');

/** Hash of the content of everything that can change the result of `npm run verify:fast`. */
export function codeFingerprint(root) {
  const hash = createHash('sha256');
  const add = (dir, entry, rel) => {
    if (entry.isFile() && rel !== GENERATED) hash.update(rel + '\0' + sha(readFileSync(join(dir, entry.name))) + '\n');
  };
  const walk = (dir, rel) => {
    for (const entry of list(dir)) {
      if (IGNORED.has(entry.name)) continue;
      if (entry.isDirectory()) walk(join(dir, entry.name), rel + '/' + entry.name);
      else add(dir, entry, rel + '/' + entry.name);
    }
  };
  for (const entry of list(root)) if (ROOT_CONFIG.test(entry.name)) add(root, entry, entry.name);
  for (const name of CODE_DIRS) walk(join(root, name), name);
  if (existsSync(join(root, 'kit/install.mjs'))) {
    for (const name of KIT_DIRS) walk(join(root, name), name);
    const settings = list(join(root, '.claude')).find((entry) => entry.name === 'settings.json');
    if (settings) add(join(root, '.claude'), settings, '.claude/settings.json');
  }
  return hash.digest('hex');
}

function list(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return [];
    throw error;
  }
}

function stateFile(root, sessionId) {
  const dir = join(tmpdir(), 'angular-harness', sha(resolve(root)).slice(0, 16));
  mkdirSync(dir, { recursive: true });
  return join(dir, sha(String(sessionId ?? 'no-session')).slice(0, 32) + '.json');
}

/** { verified: hash of the last code known to pass, failure: hash of the last error, blocks: blocks in a row } */
export function readState(root, sessionId) {
  try {
    return JSON.parse(readFileSync(stateFile(root, sessionId), 'utf8'));
  } catch {
    return {};
  }
}

export function writeState(root, sessionId, state) {
  writeFileSync(stateFile(root, sessionId), JSON.stringify(state));
}
