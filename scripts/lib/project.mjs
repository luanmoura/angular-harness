// Utilities shared by the scripts (no external dependencies).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { stripComments } from '../../.claude/hooks/lib/spec-analysis.mjs';

export const SOURCE_ROOTS = ['src', 'libs', 'projects', 'apps'];
export const IGNORED_DIRS = new Set(['node_modules', 'dist', '.angular', '.git', 'coverage', 'reports', 'design-tokens', 'gen']);

/** Accepts the comments and trailing commas the Angular CLI and VS Code write to tsconfig.json and angular.json. */
export function parseJsonc(text) {
  return JSON.parse(stripComments(text.replace(/^﻿/, '')).replace(/,(\s*[}\]])/g, '$1'));
}

export const readJsonc = (file) => parseJsonc(readFileSync(file, 'utf8'));

// ------------------------------------------------------------------------------------------ harness.config.json

/** What varies from one project to another. Same as the template the kit installs as harness.config.json. */
const DEFAULTS = {
  features: ['features'],
  tokens: {
    color: ['color-action-*', 'color-text-*', 'color-surface-*', 'color-border-*', 'color-feedback-*', 'button-*'],
    primitive: ['color-blue-*', 'color-neutral-*', 'color-red-*', 'color-green-*'],
    space: ['space-1', 'space-2', 'space-3', 'space-4', 'space-5', 'space-6', 'space-7', 'space-8'],
    radius: ['radius-sm', 'radius-md', 'radius-lg', 'radius-full'],
    fontSize: ['font-size-sm', 'font-size-md', 'font-size-lg', 'font-size-xl'],
  },
  tokenFiles: ['**/design-tokens/**/*.css', 'src/styles/tokens*.css'],
  rawColors: [],
};
const TOKEN_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:-\*)?$/i;
/** A file, or a folder below src/app/ (or equivalent): never the whole code base. */
const RAW_COLOR_PATH = /^[\w.-]+\/(?:[^/]+\/)*[^/]+\.(?:ts|html)$|^(?:[^/]+\/){3,}$/;

/** Reads harness.config.json. A key or value the harness does not understand is an error: ignoring it silently would turn the rule off. */
export function harnessConfig(root = '.') {
  const path = join(root, 'harness.config.json');
  if (!existsSync(path)) return structuredClone(DEFAULTS);
  const fail = (message) => {
    throw new Error('harness.config.json: ' + message);
  };
  let own;
  try {
    own = readJsonc(path);
  } catch (error) {
    fail('invalid JSON: ' + error.message);
  }
  const known = (value, reference, prefix = '') => {
    for (const key of Object.keys(value)) if (key !== '$comment' && !(key in reference)) fail('unknown key ' + prefix + key + '.');
  };
  const list = (value, name, valid = () => true) => {
    if (!Array.isArray(value)) fail(name + ' must be a list.');
    for (const item of value) if (typeof item !== 'string' || item === '' || !valid(item)) fail('invalid value in ' + name + ': ' + JSON.stringify(item) + '.');
    return value;
  };
  known(own, DEFAULTS);
  known(own.tokens ?? {}, DEFAULTS.tokens, 'tokens.');
  const merged = { ...DEFAULTS, ...own, tokens: { ...DEFAULTS.tokens, ...own.tokens } };
  return {
    features: list(merged.features, 'features', (name) => /^[\w-]+$/.test(name)),
    tokens: Object.fromEntries(Object.keys(DEFAULTS.tokens).map((family) => [family, list(merged.tokens[family], 'tokens.' + family, (name) => TOKEN_NAME.test(name))])),
    tokenFiles: list(merged.tokenFiles, 'tokenFiles'),
    rawColors: list(merged.rawColors, 'rawColors', (entry) => RAW_COLOR_PATH.test(entry)),
  };
}

/** Token names as a regular expression fragment: ['sp-*', 'gap'] -> '(?:sp-[a-z0-9-]+|gap)'. */
export const tokenPattern = (names) => (names.length === 0 ? '(?!)' : '(?:' + names.map((name) => name.replace('*', '[a-z0-9-]+')).join('|') + ')');

/** Folders of src/app/ that are not features: the layer rules handle them separately or say nothing about them. */
const COMMON_FOLDERS = new Set(['core', 'shared', 'layout', 'legacy']);

/** One warning per app with code outside core/ and shared/ and none of the declared feature folders: the layer rules do not act there. */
export function unlayeredApps(features, root = '.') {
  const folders = (dir) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []);
  const apps = ['src/app', ...['projects', 'apps'].flatMap((dir) => folders(dir).map((name) => dir + '/' + name + '/src/app'))];
  return apps.flatMap((app) => {
    const found = folders(app);
    const others = found.filter((name) => !COMMON_FOLDERS.has(name));
    if (others.length === 0 || features.some((name) => found.includes(name))) return [];
    return [features.map((name) => app + '/' + name + '/').join(' and ') + ' does not exist and there is code in ' + others.join('/, ') + '/: the layer rules do not apply to it. If those are the features, declare the folder in "features", in harness.config.json.'];
  });
}

// ---------------------------------------------------------------------------------------- TypeScript projects

/** The app, library and spec tsconfig files of the workspace, with or without references at the root. */
export function angularProjects(root = '.') {
  const found = new Set();
  const at = (file) => join(root, file);
  const references = existsSync(at('tsconfig.json')) ? (readJsonc(at('tsconfig.json')).references ?? []) : [];
  for (const { path } of references) found.add(posix.normalize(path.endsWith('.json') ? path : path + '/tsconfig.json'));
  const isProject = /(?:^|\/)tsconfig\.(?:app|lib|spec)\.json$/;
  for (const file of ['tsconfig.app.json', 'tsconfig.spec.json']) if (existsSync(at(file))) found.add(file);
  for (const dir of ['projects', 'apps', 'libs']) for (const file of walkFiles(root, dir)) if (isProject.test(file)) found.add(file);
  return [...found];
}

/**
 * Projects ESLint must receive one by one, or null when the projectService finds them on its own.
 * It looks for the nearest tsconfig.json: without references, that is the root one, which lacks the Vitest and Node types.
 * The root goes last, for the files none of the others include.
 */
export function typedProjects(root = '.') {
  if (!existsSync(join(root, 'tsconfig.json')) || readJsonc(join(root, 'tsconfig.json')).references?.length) return null;
  const projects = angularProjects(root);
  return projects.length > 0 ? [...projects, 'tsconfig.json'] : null;
}

/**
 * Version of the Claude Code on the PATH ('2.1.332'), or null if it does not answer.
 * HARNESS_CLAUDE swaps the executable in tests: a JSON array with command and arguments.
 */
export function claudeVersion() {
  const [bin, ...prefix] = process.env.HARNESS_CLAUDE ? JSON.parse(process.env.HARNESS_CLAUDE) : ['claude'];
  // On Windows claude may be a .cmd, which only runs through a shell; the command line here is fixed.
  const viaShell = process.platform === 'win32' && !process.env.HARNESS_CLAUDE;
  const run = viaShell
    ? spawnSync('claude --version', { shell: true, encoding: 'utf8', timeout: 20_000 })
    : spawnSync(bin, [...prefix, '--version'], { encoding: 'utf8', timeout: 20_000 });
  return run.status === 0 ? (/\d+\.\d+\.\d+/.exec(run.stdout)?.[0] ?? null) : null;
}

/** Walks files deterministically, returning paths relative to `root` with forward slashes. */
export function* walkFiles(root, dir = '', ignored = IGNORED_DIRS) {
  const abs = join(root, dir);
  if (!existsSync(abs)) return;
  for (const entry of readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (ignored.has(entry.name)) continue;
    const rel = dir ? dir + '/' + entry.name : entry.name;
    if (entry.isDirectory()) yield* walkFiles(root, rel, ignored);
    else if (entry.isFile()) yield rel;
  }
}

/** Does the sandbox hide this path from commands? Between denyRead and allowRead, the most specific rule covering it wins. */
export function sandboxHides(path, { denyRead = [], allowRead = [] }, { home, root }) {
  const normal = (text) => text.replaceAll('\\', '/').replace(/(?<=.)\/+$/, '');
  const expand = (rule) => normal(rule === '.' ? root : rule.replace(/^~(?=\/|$)/, () => home));
  const longest = (rules) => Math.max(-1, ...rules.map(expand).filter((dir) => (normal(path) + '/').startsWith(dir + '/')).map((dir) => dir.length));
  return longest(denyRead) > longest(allowRead);
}
