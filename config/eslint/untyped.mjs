// .ts files that no tsconfig includes (Supabase Deno functions, loose scripts, backend tests).
// The typescript-eslint project service reports "was not found by the project service" for them, and the whole lint
// stops. They get the rules that do not need types; files with a tsconfig keep all of them.
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { IGNORED_DIRS, walkFiles } from '../scripts/lib/project.mjs';

const normalize = (path) => {
  const slashes = path.replaceAll('\\', '/');
  return ts.sys.useCaseSensitiveFileNames ? slashes : slashes.toLowerCase();
};

const included = new Map();

/** Files a tsconfig includes, plus those of its references. */
function filesOf(config, seen = new Set()) {
  if (included.has(config)) return included.get(config);
  const files = new Set();
  if (seen.has(config)) return files;
  seen.add(config);
  const host = { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined };
  const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, host);
  for (const file of parsed?.fileNames ?? []) files.add(normalize(resolve(file)));
  for (const reference of parsed?.projectReferences ?? []) {
    for (const file of filesOf(ts.resolveProjectReferencePath(reference), seen)) files.add(file);
  }
  included.set(config, files);
  return files;
}

/** Does any tsconfig.json from the file's folder up to the project root include it? */
function typed(root, file) {
  const top = normalize(root);
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    const config = join(dir, 'tsconfig.json');
    if (existsSync(config) && filesOf(config).has(normalize(file))) return true;
    if (normalize(dir) === top || dirname(dir) === dir) return false;
  }
}

const escapeGlob = (path) => path.replace(/[*?[\]{}()!+@\\]/g, '\\$&');

/** Paths relative to the root, ready for `files` in the flat config. */
export function untypedFiles(root) {
  const ignored = new Set([...IGNORED_DIRS, '.claude']);
  const found = [];
  for (const rel of walkFiles(root, '', ignored)) {
    if (rel.endsWith('.ts') && !typed(resolve(root), resolve(root, rel))) found.push(escapeGlob(rel));
  }
  return found;
}
