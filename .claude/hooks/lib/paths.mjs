// Single path classification, used by Edit/Write, by the shell and by the patch check in CI.
// Every rule ignores case: Windows and macOS resolve `.ENV` and `.env` to the same file.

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
  // The project's .npmrc is versioned config; the user's one holds the registry token.
  /^(~|\$\{?HOME\}?|\$env:(HOME|USERPROFILE)|%USERPROFILE%|\/root|(\/[a-z]|[a-z]:)?\/(home|Users)\/[^/]+)\/\.npmrc$/i,
];
const ENV_FILES = ['.env', '.env.local', '.env.development', '.env.production'];

const DENY = [
  [/(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/i, 'the lockfile only changes through the package manager'],
  [/^\.git(\/|$)/i, 'Git metadata'],
  [/(^|\/)src\/gen(\/|$)/i, 'generated code; change the source and run the generator'],
  [/(^|\/)environments\/environment\.prod(uction)?\.ts$/i, 'production environment'],
  [/\.acceptance\.spec\.ts$/i, 'acceptance specs belong to the human'],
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

/** Does the file name match the shell glob? A malformed glob matches nothing. */
export function matchesGlob(name, glob) {
  const pattern = glob.replace(/[.+^$(){}|\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.').replaceAll('[!', '[^');
  try {
    return new RegExp('^' + pattern + '$', 'i').test(name);
  } catch {
    return false;
  }
}

/** The shell glob (.en*, .e??, .[e]nv) may expand to a .env file. */
export function globsSecret(path) {
  const base = String(path).split(/[\\/]/).pop();
  return /^\.(?!\**$).*[*?[]/.test(base) && ENV_FILES.some((file) => matchesGlob(file, base));
}

/** Classifies a project-relative path: { decision: 'deny' | 'ask', reason } or null. */
export function classify(rel) {
  if (isSecret(rel)) return { decision: 'deny', reason: rel + ' is a secret file.' };
  const denied = DENY.find(([re]) => re.test(rel));
  if (denied) return { decision: 'deny', reason: rel + ' is protected (' + denied[1] + '). Ask the human.' };
  if (ASK.some((re) => re.test(rel) || re.test(rel + '/'))) {
    return { decision: 'ask', reason: rel + ' defines or runs quality gates. Confirm that the change does not loosen the guards.' };
  }
  return null;
}

/** Resolves symlinks at the nearest existing ancestor (the file itself may not exist yet). */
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

/** Git Bash writes C:\x as /c/x and mounts the user's temp folder at /tmp. */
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

/** Git repository that contains `path`: { top, common, linked }, read from the Git files without running Git; null outside one. */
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
  // Git keeps the path back: a forged .git file does not turn any folder into a worktree.
  const back = read(join(gitDir, 'gitdir'));
  const linked = back !== '' && realPath(resolve(gitDir, back)) === realPath(dotGit);
  return { top, common: realPath(linked ? resolve(gitDir, read(join(gitDir, 'commondir'))) : gitDir), linked };
}

/**
 * Project root for `path`: the linked worktree that contains it, if it belongs to the same repository, or `base`.
 * In a worktree, CLAUDE_PROJECT_DIR (`base`) still points to the root the session started in.
 */
export function projectRoot(path, base) {
  const here = repository(path);
  if (!here?.linked) return base;
  const home = repository(base);
  if (!home || home.common !== here.common || realPath(home.top) === realPath(here.top)) return base;
  return join(here.top, relative(home.top, base));
}

/** Returns the root-relative forms of the path (literal and after symlinks) and whether any leaves the project. */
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
