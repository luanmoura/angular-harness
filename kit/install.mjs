#!/usr/bin/env node
// Instala ou atualiza o harness em um app Angular existente.
//   node kit/install.mjs <pasta-do-app>           mostra o plano, sem escrever
//   node kit/install.mjs <pasta-do-app> --apply   aplica
//   ... --apply --accept-conflicts                registra que os conflitos listados já foram mesclados ou recusados
//
// Nunca sobrescreve conteúdo do projeto. O que o kit entregou fica registrado em .claude/harness-manifest.json, e a comparação
// de três lados (entregue antes, projeto hoje, kit novo) decide: arquivo intocado é ATUALIZADO, personalizado é MANTIDO e o
// que mudou dos dois lados é CONFLITO, para mesclagem humana.
// Exit 0: ok. Exit 2: ok, com conflitos a resolver. Exit 1: erro.

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harnessConfig, parseJsonc, unlayeredApps, walkFiles } from '../scripts/lib/project.mjs';
import { addProperties } from './lib/jsonc.mjs';

const KIT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [targetArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const APPLY = process.argv.includes('--apply');
const ACCEPT = process.argv.includes('--accept-conflicts');

function fail(message) {
  console.error('install: ' + message);
  process.exit(1);
}
if (!targetArg) fail('uso: node kit/install.mjs <pasta-do-app-angular> [--apply]');
const TARGET = resolve(targetArg);
for (const required of ['package.json', 'angular.json', 'tsconfig.json']) {
  if (!existsSync(join(TARGET, required))) fail(required + ' não encontrado em ' + TARGET + '. O alvo precisa ser a raiz de um workspace Angular.');
}

const plan = []; // { kind: 'CRIAR' | 'ATUALIZAR' | 'MESCLAR' | 'MANTIDO' | 'CONFLITO' | 'NOTA', text, run? }

const MANIFEST = join(TARGET, '.claude/harness-manifest.json');
const VERSION = readFileSync(join(KIT, 'kit/VERSION'), 'utf8').trim();
/** O que o kit entregou na última vez: { version, files: { caminho: sha256 }, scripts, devDependencies, tsconfig, budgets, rivals }. */
const delivered = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : null;
const manifest = { version: VERSION, files: {}, scripts: {}, devDependencies: {}, tsconfig: {}, budgets: {}, rivals: {} };

/**
 * Decide o que fazer com um item e registra no manifesto a versão do kit que o projeto já viu.
 * Um conflito não aceito mantém o registro antigo, para continuar aparecendo até alguém resolver.
 */
function decide(group, name, current, wanted) {
  const seen = delivered?.[group]?.[name];
  const outcome =
    current === wanted ? 'same'
    : current === undefined ? (seen === undefined ? 'add' : 'removed')
    : seen === undefined ? 'conflict'
    : current === seen ? 'update'
    : wanted === seen ? 'custom'
    : 'conflict';
  const record = outcome === 'conflict' && !ACCEPT ? seen : wanted;
  if (record !== undefined) manifest[group][name] = record;
  return outcome;
}
const conflict = (text) => plan.push(ACCEPT ? { kind: 'MANTIDO', text: text + ' (conflito aceito)' } : { kind: 'CONFLITO', text });
const kept = (text) => plan.push({ kind: 'MANTIDO', text });

// ----------------------------------------------------------------------------------------- arquivos copiados

/** Diretórios e arquivos copiados na mesma posição. */
const SAME_PLACE = ['.mcp.json', '.claude', '.github', '.husky', '.devcontainer', 'docs', 'e2e', 'scripts', 'tests'];
const KIT_ONLY = /^\.claude\/(?:settings\.local\.json$|harness-manifest\.json$|agent-memory|plans\/|worktrees\/)|^\.github\/workflows\/|^docs\/harness-log\.md$/;
/** Templates de config/ e sua posição no app. `rivals`: configs equivalentes que já governariam a ferramenta. */
const TEMPLATES = [
  ['config/instructions/AGENTS.md', 'AGENTS.md'],
  ['config/instructions/CLAUDE.md', 'CLAUDE.md'],
  ['config/github/workflows', '.github/workflows'],
  ['config/eslint.config.mjs', 'eslint.config.mjs', /^(eslint\.config\.|\.eslintrc)/],
  ['config/eslint', 'eslint'],
  ['config/stylelint.config.mjs', 'stylelint.config.mjs', /^(stylelint\.config\.|\.stylelintrc)/],
  ['config/.prettierrc.json', '.prettierrc.json', /^(\.prettierrc|prettier\.config\.)/, 'NOTA'],
  ['config/.prettierignore', '.prettierignore'],
  ['config/playwright.config.ts', 'playwright.config.ts', /^playwright\.config\./],
  ['config/vitest.domain.config.ts', 'vitest.domain.config.ts'],
  ['config/stryker.config.json', 'stryker.config.json', /^stryker\.(config|conf)\./],
  ['config/.lighthouserc.cjs', '.lighthouserc.cjs', /^\.?lighthouserc\./],
  ['config/tokens/style-dictionary.config.mjs', 'style-dictionary.config.mjs'],
  ['config/tokens/tokens.tokens.json', 'tokens/tokens.tokens.json'],
  ['config/observability', 'src/app/core/observability'],
  ['config/docs/harness-log.md', 'docs/harness-log.md'],
  ['config/harness.config.json', 'harness.config.json'],
];

const hashFile = (file) => createHash('sha256').update(readFileSync(file, 'utf8').replaceAll('\r\n', '\n')).digest('hex');

function planCopy(from, to) {
  const source = join(KIT, from);
  const dest = join(TARGET, to);
  const copy = () => {
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(source, dest);
  };
  switch (decide('files', to, existsSync(dest) ? hashFile(dest) : undefined, hashFile(source))) {
    case 'add':
      return plan.push({ kind: 'CRIAR', text: to, run: copy });
    case 'update':
      return plan.push({ kind: 'ATUALIZAR', text: to, run: copy });
    case 'custom':
      return kept(to + ' foi personalizado pelo projeto e não mudou no kit.');
    case 'removed':
      return kept(to + ' foi removido pelo projeto. Para recebê-lo de novo, apague a entrada dele em .claude/harness-manifest.json.');
    case 'conflict':
      return conflict(to + (delivered ? ' mudou no projeto e no kit' : ' já existe e difere do kit') + '; mantido. Compare com ' + from + '.');
  }
}

function planTree(from, to) {
  const files = [...walkFiles(KIT, from, new Set(['node_modules']))];
  if (files.length === 0) return planCopy(from, to);
  for (const file of files) if (!KIT_ONLY.test(file)) planCopy(file, to + file.slice(from.length));
}

function isFile(rel) {
  try {
    readdirSync(join(KIT, rel));
    return false;
  } catch {
    return true;
  }
}

for (const item of SAME_PLACE) isFile(item) ? planCopy(item, item) : planTree(item, item);
const rootFiles = readdirSync(TARGET);
for (const [from, to, rivals, rivalKind = 'CONFLITO'] of TEMPLATES) {
  const rival = rivals && rootFiles.find((name) => rivals.test(name) && name !== to);
  if (rival) {
    let note = rival + ' já configura esta ferramenta; ' + to + ' não foi criado. Compare com ' + from + '.';
    // Sem endOfLine, o Prettier exige LF e o format:check reprova todo arquivo que o Git do Windows trouxe com CRLF.
    if (to === '.prettierrc.json' && !/endOfLine/.test(readFileSync(join(TARGET, rival), 'utf8'))) {
      note += ' Ele não define endOfLine: acrescente "endOfLine": "auto", senão o format falha em checkout com CRLF.';
    }
    const version = isFile(from) ? hashFile(join(KIT, from)) : VERSION;
    if (rivalKind === 'NOTA') plan.push({ kind: 'NOTA', text: note });
    else if (decide('rivals', to, rival, version) === 'conflict') conflict(note);
    else kept(note);
    if (delivered?.files[to]) manifest.files[to] = delivered.files[to];
  } else if (isFile(from)) planCopy(from, to);
  else planTree(from, to);
}

for (const file of Object.keys(delivered?.files ?? {})) {
  const gone = !(file in manifest.files) && existsSync(join(TARGET, file));
  if (gone) plan.push({ kind: 'NOTA', text: file + ' não faz mais parte do kit. Apague se o projeto não usa.' });
}

// ----------------------------------------------------------------------------------------- arquivos mesclados

function planJson(file, mutate) {
  const path = join(TARGET, file);
  const original = readFileSync(path, 'utf8');
  const data = parseJsonc(original);
  const before = JSON.stringify(data);
  const changes = mutate(data);
  if (JSON.stringify(data) === before) return;
  plan.push({ kind: 'MESCLAR', text: file + ': ' + changes.join(', '), run: () => writeFileSync(path, JSON.stringify(data, null, 2) + '\n') });
}

const kitJson = (file) => JSON.parse(readFileSync(join(KIT, 'config', file), 'utf8'));
const major = (range) => /\d+/.exec(range)?.[0];

planJson('package.json', (pkg) => {
  const wanted = kitJson('package.scripts.json');
  const count = { scripts: 0, devDependencies: 0 };
  pkg.scripts ??= {};
  for (const [name, command] of Object.entries(wanted.scripts)) {
    const outcome = decide('scripts', name, pkg.scripts[name], command);
    if (outcome === 'add' || outcome === 'update') {
      pkg.scripts[name] = command;
      count.scripts++;
    } else if (outcome === 'custom') kept('package.json: script "' + name + '" foi personalizado pelo projeto.');
    else if (outcome === 'conflict') conflict('package.json: script "' + name + '" já existe com outro comando; mantido. O kit usa: ' + command);
  }
  pkg.devDependencies ??= {};
  for (const [name, version] of Object.entries(wanted.devDependencies)) {
    const owner = pkg.dependencies?.[name] === undefined ? pkg.devDependencies : pkg.dependencies;
    const current = owner[name];
    const outcome = decide('devDependencies', name, current, version);
    if (outcome === 'add' || outcome === 'update') {
      owner[name] = version;
      count.devDependencies++;
    } else if (outcome === 'conflict' && major(current) !== major(version)) {
      conflict('package.json: ' + name + ' está em ' + current + '; o kit foi testado com ' + version + '.');
    }
  }
  pkg.devDependencies = Object.fromEntries(Object.entries(pkg.devDependencies).sort(([a], [b]) => (a < b ? -1 : 1)));
  const changes = [count.scripts + ' scripts', count.devDependencies + ' devDependencies'];
  const staged = decide('scripts', 'lint-staged', pkg['lint-staged'] && JSON.stringify(pkg['lint-staged']), JSON.stringify(wanted['lint-staged']));
  if (staged === 'add' || staged === 'update') {
    pkg['lint-staged'] = wanted['lint-staged'];
    changes.push('lint-staged');
  } else if (staged === 'conflict') conflict('package.json: lint-staged já existe com outra configuração; mantido. Compare com config/package.scripts.json.');
  return changes;
});

/** Só acrescenta opções ausentes, direto no texto: os comentários e as escolhas do projeto ficam. */
function planTsconfig() {
  const path = join(TARGET, 'tsconfig.json');
  const original = readFileSync(path, 'utf8');
  const current = parseJsonc(original);
  let merged = original;
  const added = [];
  for (const [section, options] of Object.entries(kitJson('tsconfig.strict.json'))) {
    if (typeof options !== 'object') continue;
    const missing = {};
    for (const [name, value] of Object.entries(options)) {
      const has = current[section]?.[name];
      const key = section + '.' + name;
      const outcome = decide('tsconfig', key, has === undefined ? undefined : JSON.stringify(has), JSON.stringify(value));
      if (outcome === 'add') missing[name] = value;
      else if (outcome === 'custom' || outcome === 'removed') kept('tsconfig.json: ' + key + ' foi decidido pelo projeto.');
      else if (outcome === 'same') continue;
      // O texto não é reescrito: valor antigo do kit também vira mesclagem humana, e continua pendente até ser aceito.
      else {
        if (outcome === 'update' && !ACCEPT) manifest.tsconfig[key] = delivered.tsconfig[key];
        conflict('tsconfig.json: ' + key + ' é ' + JSON.stringify(has) + '; mantido. O kit usa ' + JSON.stringify(value) + '.');
      }
    }
    if (Object.keys(missing).length === 0) continue;
    merged = addProperties(merged, section, missing);
    added.push(...Object.keys(missing));
  }
  if (added.length > 0) plan.push({ kind: 'MESCLAR', text: 'tsconfig.json: ' + added.join(', '), run: () => writeFileSync(path, merged) });
}
planTsconfig();

const CLI_DEFAULT_BUDGETS = /"maximumWarning":"500kb","maximumError":"1mb"/i;
planJson('angular.json', (workspace) => {
  const { budgets } = kitJson('angular.budgets.json');
  const changed = [];
  for (const [name, project] of Object.entries(workspace.projects ?? {})) {
    const production = project.architect?.build?.configurations?.production;
    if (project.projectType !== 'application' || !production) continue;
    const current = JSON.stringify(production.budgets ?? []);
    const chosen = current === '[]' || CLI_DEFAULT_BUDGETS.test(current) ? undefined : current;
    const label = 'budgets de ' + name;
    switch (decide('budgets', name, chosen, JSON.stringify(budgets))) {
      case 'add':
      case 'update':
        production.budgets = structuredClone(budgets);
        changed.push(label);
        break;
      case 'custom':
      case 'removed':
        kept('angular.json: ' + label + ' foram decididos pelo projeto.');
        break;
      case 'conflict':
        conflict('angular.json: ' + label + ' são ' + current + '; mantidos. O kit usa ' + JSON.stringify(budgets) + '.');
    }
  }
  return changed;
});

/** Acrescenta ao fim as linhas que faltam; o que o projeto já tem fica como está. */
function planLines(file, template) {
  const path = join(TARGET, file);
  const current = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const known = new Set(current.split(/\r?\n/).map((l) => l.trim()));
  const missing = readFileSync(join(KIT, 'config', template), 'utf8').split(/\r?\n/).filter((l) => l && !known.has(l));
  if (missing.length === 0) return;
  plan.push({
    kind: 'MESCLAR',
    text: file + ': ' + missing.length + ' linhas',
    run: () => writeFileSync(path, (current.trimEnd() + '\n\n' + missing.join('\n') + '\n').trimStart()),
  });
}
planLines('.gitignore', 'gitignore');
planLines('.gitattributes', 'gitattributes');

try {
  for (const warning of unlayeredApps(harnessConfig(TARGET).features, TARGET)) plan.push({ kind: 'NOTA', text: warning });
} catch (error) {
  fail(error.message);
}

// -------------------------------------------------------------------------------------------------- execução

const actions = plan.filter((p) => p.run);
const conflicts = plan.filter((p) => p.kind === 'CONFLITO');
const from = delivered && delivered.version !== VERSION ? ' (versão ' + delivered.version + ' para ' + VERSION + ')' : ' (versão ' + VERSION + ')';
console.log((APPLY ? 'Aplicando em ' : 'Plano para ') + TARGET + from + '\n');
for (const { kind, text } of plan) console.log(kind.padEnd(10) + text);
if (APPLY) {
  for (const action of actions) action.run();
  mkdirSync(dirname(MANIFEST), { recursive: true });
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
}

if (actions.length === 0 && conflicts.length === 0) console.log('\nNada a fazer: o harness já está na versão ' + VERSION + '.');
else if (actions.length === 0) console.log('\nNenhuma mudança automática.');
else if (!APPLY) console.log('\nNada foi escrito. Revise e rode de novo com --apply.');
else if (delivered && existsSync(join(TARGET, 'eslint-suppressions.json'))) {
  // Regra relaxada na versão nova deixa supressão sem uso, e o ESLint reprova sobra na baseline.
  console.log('\nPróximos passos: npm install, npm run lint:prune (tira da baseline o que a versão nova não aponta mais), npm run verify e npm run harness:doctor.');
} else if (delivered) console.log('\nPróximos passos: npm install, npm run verify e npm run harness:doctor.');
else {
  console.log('\nPróximos passos:');
  console.log('1. npm install');
  console.log('2. Adicione @import url("./styles/tokens.css"); ao CSS global e registre TelemetryErrorHandler no app.config.ts.');
  console.log('3. Declare em harness.config.json a pasta de features e os tokens CSS do projeto, se forem outros.');
  console.log('4. npm run format && npm run verify');
  console.log('5. Troque os times de exemplo em .github/CODEOWNERS e siga docs/adoption.md (branch protection).');
}
if (conflicts.length > 0) {
  console.log('\n' + conflicts.length + ' conflito(s) para mesclar à mão. Depois de mesclar (ou recusar) todos, rode com --apply --accept-conflicts.');
}
process.exit(conflicts.length > 0 ? 2 : 0);
