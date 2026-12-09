// Utilitários compartilhados pelos scripts (zero dependências externas).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { stripComments } from '../../.claude/hooks/lib/spec-analysis.mjs';

export const SOURCE_ROOTS = ['src', 'libs', 'projects', 'apps'];
export const IGNORED_DIRS = new Set(['node_modules', 'dist', '.angular', '.git', 'coverage', 'reports', 'design-tokens', 'gen']);

/** Aceita os comentários e vírgulas finais que o Angular CLI e o VS Code gravam em tsconfig.json e angular.json. */
export function parseJsonc(text) {
  return JSON.parse(stripComments(text.replace(/^﻿/, '')).replace(/,(\s*[}\]])/g, '$1'));
}

export const readJsonc = (file) => parseJsonc(readFileSync(file, 'utf8'));

// ------------------------------------------------------------------------------------------ harness.config.json

/** O que varia de um projeto para outro. Igual ao modelo que o kit instala em harness.config.json. */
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
/** Um arquivo, ou uma pasta abaixo de src/app/ (ou equivalente): nunca o código inteiro. */
const RAW_COLOR_PATH = /^[\w.-]+\/(?:[^/]+\/)*[^/]+\.(?:ts|html)$|^(?:[^/]+\/){3,}$/;

/** Lê harness.config.json. Chave ou valor que o harness não entende é erro: ignorar em silêncio desligaria a regra. */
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
    fail('JSON inválido: ' + error.message);
  }
  const known = (value, reference, prefix = '') => {
    for (const key of Object.keys(value)) if (key !== '$comment' && !(key in reference)) fail('chave desconhecida ' + prefix + key + '.');
  };
  const list = (value, name, valid = () => true) => {
    if (!Array.isArray(value)) fail(name + ' precisa ser uma lista.');
    for (const item of value) if (typeof item !== 'string' || item === '' || !valid(item)) fail('valor inválido em ' + name + ': ' + JSON.stringify(item) + '.');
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

/** Os nomes de token como trecho de expressão regular: ['sp-*', 'gap'] -> '(?:sp-[a-z0-9-]+|gap)'. */
export const tokenPattern = (names) => (names.length === 0 ? '(?!)' : '(?:' + names.map((name) => name.replace('*', '[a-z0-9-]+')).join('|') + ')');

/** Pastas de src/app/ que não são de features: as regras de camadas as tratam à parte ou não dizem nada sobre elas. */
const COMMON_FOLDERS = new Set(['core', 'shared', 'layout', 'legacy']);

/** Um aviso para cada app com código fora de core/ e shared/ e nenhuma das pastas de features declaradas: ali as regras de camadas não agem. */
export function unlayeredApps(features, root = '.') {
  const folders = (dir) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []);
  const apps = ['src/app', ...['projects', 'apps'].flatMap((dir) => folders(dir).map((name) => dir + '/' + name + '/src/app'))];
  return apps.flatMap((app) => {
    const found = folders(app);
    const others = found.filter((name) => !COMMON_FOLDERS.has(name));
    if (others.length === 0 || features.some((name) => found.includes(name))) return [];
    return [features.map((name) => app + '/' + name + '/').join(' e ') + ' não existe e há código em ' + others.join('/, ') + '/: as regras de camadas não valem para ele. Se são as features, declare a pasta em "features", em harness.config.json.'];
  });
}

// ------------------------------------------------------------------------------------------ projetos TypeScript

/** Os tsconfig de app, biblioteca e spec do workspace, com ou sem references na raiz. */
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
 * Projetos que o ESLint precisa receber um a um, ou null quando o projectService os encontra sozinho.
 * Ele procura o tsconfig.json mais próximo: sem references, é o da raiz, que não tem os tipos do Vitest nem do Node.
 * A raiz vai por último, para os arquivos que nenhum dos outros inclui.
 */
export function typedProjects(root = '.') {
  if (!existsSync(join(root, 'tsconfig.json')) || readJsonc(join(root, 'tsconfig.json')).references?.length) return null;
  const projects = angularProjects(root);
  return projects.length > 0 ? [...projects, 'tsconfig.json'] : null;
}

/**
 * Versão do Claude Code do PATH ('2.1.332'), ou null se ele não responde.
 * HARNESS_CLAUDE troca o executável nos testes: um array JSON com comando e argumentos.
 */
export function claudeVersion() {
  const [bin, ...prefix] = process.env.HARNESS_CLAUDE ? JSON.parse(process.env.HARNESS_CLAUDE) : ['claude'];
  // No Windows o claude pode ser um .cmd, que só roda via shell; aqui a linha de comando é fixa.
  const viaShell = process.platform === 'win32' && !process.env.HARNESS_CLAUDE;
  const run = viaShell
    ? spawnSync('claude --version', { shell: true, encoding: 'utf8', timeout: 20_000 })
    : spawnSync(bin, [...prefix, '--version'], { encoding: 'utf8', timeout: 20_000 });
  return run.status === 0 ? (/\d+\.\d+\.\d+/.exec(run.stdout)?.[0] ?? null) : null;
}

/** Percorre arquivos de forma determinística, devolvendo caminhos relativos a `root` com barras normais. */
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

/** O sandbox esconde este caminho dos comandos? Entre denyRead e allowRead, vale a regra mais específica que o cobre. */
export function sandboxHides(path, { denyRead = [], allowRead = [] }, { home, root }) {
  const normal = (text) => text.replaceAll('\\', '/').replace(/(?<=.)\/+$/, '');
  const expand = (rule) => normal(rule === '.' ? root : rule.replace(/^~(?=\/|$)/, () => home));
  const longest = (rules) => Math.max(-1, ...rules.map(expand).filter((dir) => (normal(path) + '/').startsWith(dir + '/')).map((dir) => dir.length));
  return longest(denyRead) > longest(allowRead);
}
