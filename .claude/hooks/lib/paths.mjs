// Classificação única de caminhos, usada por Edit/Write, pelo shell e pela validação do patch no CI.
// Todas as regras ignoram caixa: Windows e macOS resolvem `.ENV` e `.env` para o mesmo arquivo.

import { existsSync, realpathSync } from 'node:fs';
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
  [/^src\/gen(\/|$)/i, 'código gerado; altere a fonte e rode o gerador'],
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
  /(^|\/)eslint-suppressions\.json$/i,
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
  const p = String(path).replaceAll('\\', '/').replace(/\/+$/, '/');
  return SECRET.some((re) => re.test(p));
}

/** O glob do shell (.en*, .e??, .[e]nv) pode se expandir para um arquivo .env. */
export function globsSecret(path) {
  const base = String(path).split(/[\\/]/).pop();
  if (!/^\.(?!\**$).*[*?[]/.test(base)) return false;
  const pattern = base.replace(/[.+^$(){}|\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.').replaceAll('[!', '[^');
  try {
    const glob = new RegExp('^' + pattern + '$', 'i');
    return ENV_FILES.some((file) => glob.test(file));
  } catch {
    return false;
  }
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

/** Git Bash escreve C:\x como /c/x. */
function fromMsys(path) {
  return process.platform === 'win32' ? path.replace(/^\/([a-z])(?=\/|$)/i, '$1:') : path;
}

export function isInside(abs, dir) {
  const rel = relative(dir, abs);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !/^\.\.[\\/]/.test(rel));
}

/** Devolve as formas do caminho relativas à raiz (literal e após symlinks) e se alguma sai do projeto. */
export function locate(raw, { root, cwd = root, home = '' }) {
  let path = fromMsys(raw);
  if (home && /^~(?=[\\/]|$)/.test(path)) path = home + path.slice(1);
  const abs = resolve(cwd, path);
  const real = realPath(abs);
  const realRoot = realPath(resolve(root));
  const outside = !isInside(abs, resolve(root)) || !isInside(real, realRoot);
  const rels = [...new Set([relative(resolve(root), abs), relative(realRoot, real)])].map((r) => r.replaceAll('\\', '/'));
  return { abs, real, rels, outside };
}
