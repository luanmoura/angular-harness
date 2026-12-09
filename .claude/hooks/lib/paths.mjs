// Classificação única de caminhos, usada por Edit/Write, pelo shell e pela validação do patch no CI.
// Todas as regras ignoram caixa: Windows e macOS resolvem `.ENV` e `.env` para o mesmo arquivo.

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

const SECRET = [
  /(^|\/)\.env(\.(?!(example|sample|template)$)[\w.-]+)?$/i,
  /\.(pem|key|p12|pfx|keystore|jks)$/i,
  /(^|\/)secrets(\/|$)/i,
  /(^|\/)\.(ssh|aws|gnupg|kube|azure)(\/|$)/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/i,
  /(^|\/)(\.netrc|_netrc|\.git-credentials|\.pypirc)$/i,
  /(^|\/)\.config\/(gh|gcloud)(\/|$)/i,
  /(^|\/)\.docker\/config\.json$/i,
  /(^|\/)\.claude\/\.credentials\.json$/i,
  // O .npmrc do projeto é config versionada; o do usuário guarda o token do registro.
  /^(~|\$\{?HOME\}?|\$env:(HOME|USERPROFILE)|%USERPROFILE%|\/root|(\/[a-z]|[a-z]:)?\/(home|Users)\/[^/]+)\/\.npmrc$/i,
];
const ENV_FILES = ['.env', '.env.local', '.env.development', '.env.production'];

const DENY = [
  [/(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/i, 'lockfile só muda pelo gerenciador de pacotes'],
  [/^\.git(\/|$)/i, 'metadados do Git'],
  [/(^|\/)src\/gen(\/|$)/i, 'código gerado; altere a fonte e rode o gerador'],
  [/(^|\/)environments\/environment\.prod(uction)?\.ts$/i, 'ambiente de produção'],
  [/\.acceptance\.spec\.ts$/i, 'spec de aceite pertence ao humano'],
];

const ASK = [
  /(^|\/)package\.json$/i,
  /(^|\/)(angular|nx|project)\.json$/i,
  /(^|\/)tsconfig[^/]*\.json$/i,
  /(^|\/)(eslint|stylelint|prettier|lint-staged|style-dictionary)\.config\.[cm]?[jt]s$/i,
  /(^|\/)\.(eslint|stylelint|prettier|lintstaged)(rc[^/]*|ignore)$/i,
  /(^|\/)(vite|vitest|playwright|karma|jest)(\.[\w-]+)*\.config\.[cm]?[jt]s$/i,
  /(^|\/)(eslint|stylelint)-suppressions\.json$/i,
  /^harness\.config\.json$/i,
  /(^|\/)proxy\.conf[^/]*\.([cm]?js|json)$/i,
  /(^|\/)stryker[^/]*\.(json|[cm]?js)$/i,
  /(^|\/)\.?lighthouserc[^/]*$/i,
  /(^|\/)\.(npmrc|gitattributes|gitmodules|gitleaks\.toml|gitleaksignore)$/i,
  /^eslint\//i,
  /^\.(github|husky|devcontainer)\//i,
  /(^|\/)\.(vscode|idea)\//i,
  /^\.claude\/(?!(agent-memory|plans)\/)/i,
  /^\.mcp\.json$/i,
  /(^|\/)(AGENTS|CLAUDE)(\.local)?\.md$/i,
  /^(scripts|evals)\//i,
  /^tests\/(hooks|scripts|helpers)/i,
  /(^|\/)(__screenshots__|__snapshots__|[^/]+-snapshots)\//i,
];

export const isSpec = (file) => /\.(spec|test)\.[cm]?tsx?$/i.test(file);

export function isSecret(path) {
  // O Windows abre ".env." e ".env::$DATA" como ".env".
  const p = String(path).replaceAll('\\', '/').replace(/\/+$/, '/').replace(/::\$DATA$/i, '').replace(/(?<=[^./\s])[. ]+$/, '');
  return SECRET.some((re) => re.test(p));
}

/** Nome de arquivo casa com o glob do shell? Glob malformado não casa com nada. */
export function matchesGlob(name, glob) {
  const pattern = glob.replace(/[.+^$(){}|\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.').replaceAll('[!', '[^');
  try {
    return new RegExp('^' + pattern + '$', 'i').test(name);
  } catch {
    return false;
  }
}

/** O glob do shell (.en*, .e??, .[e]nv) pode se expandir para um arquivo .env. */
export function globsSecret(path) {
  const base = String(path).split(/[\\/]/).pop();
  return /^\.(?!\**$).*[*?[]/.test(base) && ENV_FILES.some((file) => matchesGlob(file, base));
}

/** Classifica um caminho relativo ao projeto: { decision: 'deny' | 'ask', reason } ou null. */
export function classify(rel) {
  if (isSecret(rel)) return { decision: 'deny', reason: rel + ' é um arquivo de segredo.' };
  const denied = DENY.find(([re]) => re.test(rel));
  if (denied) return { decision: 'deny', reason: rel + ' é protegido (' + denied[1] + '). Peça ao humano.' };
  if (ASK.some((re) => re.test(rel) || re.test(rel + '/'))) {
    return { decision: 'ask', reason: rel + ' define ou executa gates de qualidade. Confirme que a mudança não afrouxa as travas.' };
  }
  return null;
}

/** Resolve symlinks no ancestral existente mais próximo (o arquivo em si pode ainda não existir). */
function realPath(abs) {
  const missing = [];
  let current = abs;
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) return abs;
    missing.unshift(basename(current));
    current = parent;
  }
  return join(realpathSync.native(current), ...missing);
}

/** Git Bash escreve C:\x como /c/x e monta a pasta temporária do usuário em /tmp. */
function fromMsys(path) {
  return process.platform === 'win32' ? path.replace(/^\/tmp(?=\/|$)/, () => tmpdir()).replace(/^\/([a-z])(?=\/|$)/i, '$1:') : path;
}

const HOME = /^(?:~|\$HOME|\$\{HOME\}|\$env:(?:USERPROFILE|HOME)|%USERPROFILE%)(?=[\\/]|$)/i;
const TEMP = /^(?:\$(?:env:)?(?:TMPDIR|TEMP|TMP)|\$\{(?:TMPDIR|TEMP|TMP)\}|%TE?MP%)(?=[\\/]|$)/i;

/**
 * `abs` is inside `base/...parts`, comparing real names. One folder can have several names: Windows may report
 * an 8.3 short name (C:\Users\RUNNER~1) and macOS reaches /private/var through /var. A link below the base
 * still resolves to its target, so it only passes if the target is inside too.
 */
export function isUnder(abs, base, ...parts) {
  const dirs = [...new Set([resolve(base), realPath(resolve(base))])].map((dir) => join(dir, ...parts));
  return [abs, realPath(abs)].some((path) => dirs.some((dir) => isInside(path, dir)));
}

export function isInside(abs, dir) {
  const rel = relative(dir, abs);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !/^\.\.[\\/]/.test(rel));
}

/** Repositório Git que contém `path`: { top, common, linked }, lendo os arquivos do Git sem executá-lo; null fora de um. */
function repository(path) {
  let top = path;
  while (!existsSync(join(top, '.git'))) {
    const parent = dirname(top);
    if (parent === top) return null;
    top = parent;
  }
  const dotGit = join(top, '.git');
  if (statSync(dotGit).isDirectory()) return { top, common: realPath(dotGit), linked: false };
  const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8').trim() : '');
  const gitDir = resolve(top, read(dotGit).replace(/^gitdir:\s*/, ''));
  // O Git guarda o caminho de volta: um arquivo .git forjado não transforma uma pasta qualquer em worktree.
  const back = read(join(gitDir, 'gitdir'));
  const linked = back !== '' && realPath(resolve(gitDir, back)) === realPath(dotGit);
  return { top, common: realPath(linked ? resolve(gitDir, read(join(gitDir, 'commondir'))) : gitDir), linked };
}

/**
 * Raiz do projeto para `path`: a worktree vinculada que o contém, se for do mesmo repositório, ou `base`.
 * Em uma worktree, CLAUDE_PROJECT_DIR (`base`) continua apontando para a raiz em que a sessão começou.
 */
export function projectRoot(path, base) {
  const here = repository(path);
  if (!here?.linked) return base;
  const home = repository(base);
  if (!home || home.common !== here.common || realPath(home.top) === realPath(here.top)) return base;
  return join(here.top, relative(home.top, base));
}

/** Devolve as formas do caminho relativas à raiz (literal e após symlinks) e se alguma sai do projeto. */
export function locate(raw, { root, cwd = root, home = '' }) {
  const expanded = fromMsys(raw).replace(TEMP, () => tmpdir());
  const path = home ? expanded.replace(HOME, () => home) : expanded;
  const abs = resolve(cwd, path);
  const real = realPath(abs);
  const absRoot = projectRoot(abs, resolve(root));
  const realRoot = realPath(projectRoot(real, resolve(root)));
  const outside = !isInside(abs, absRoot) || !isInside(real, realRoot);
  const rels = [...new Set([relative(absRoot, abs), relative(realRoot, real)])].map((r) => r.replaceAll('\\', '/'));
  return { abs, real, rels, outside };
}
