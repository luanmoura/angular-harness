// Arquivos .ts que nenhum tsconfig inclui (funções Deno do Supabase, scripts soltos, testes de backend).
// O project service do typescript-eslint dá "was not found by the project service" neles, e o lint inteiro
// para. Eles recebem as regras que não dependem de tipos; quem tem tsconfig continua com todas.
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { IGNORED_DIRS, walkFiles } from '../scripts/lib/project.mjs';

const normalize = (path) => {
  const slashes = path.replaceAll('\\', '/');
  return ts.sys.useCaseSensitiveFileNames ? slashes : slashes.toLowerCase();
};

const included = new Map();

/** Arquivos que um tsconfig inclui, somados aos das suas references. */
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

/** Algum tsconfig.json do diretório do arquivo até a raiz do projeto o inclui? */
function typed(root, file) {
  const top = normalize(root);
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    const config = join(dir, 'tsconfig.json');
    if (existsSync(config) && filesOf(config).has(normalize(file))) return true;
    if (normalize(dir) === top || dirname(dir) === dir) return false;
  }
}

const escapeGlob = (path) => path.replace(/[*?[\]{}()!+@\\]/g, '\\$&');

/** Caminhos relativos à raiz, prontos para `files` do flat config. */
export function untypedFiles(root) {
  const ignored = new Set([...IGNORED_DIRS, '.claude']);
  const found = [];
  for (const rel of walkFiles(root, '', ignored)) {
    if (rel.endsWith('.ts') && !typed(resolve(root), resolve(root, rel))) found.push(escapeGlob(rel));
  }
  return found;
}
