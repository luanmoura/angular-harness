#!/usr/bin/env node
// Installs or upgrades the harness in an existing Angular app.
//   node kit/install.mjs <app-dir>                shows the plan, writes nothing
//   node kit/install.mjs <app-dir> --apply        applies it
//   ... --apply --accept-conflicts                records that the listed conflicts were merged or refused
//
// Never overwrites project content. What the kit delivered is recorded in .claude/harness-manifest.json, and a three-way
// comparison (delivered before, project today, new kit) decides: an untouched file is UPDATED, a customized one is KEPT, and
// one that changed on both sides is a CONFLICT, for a human to merge.
// Exit 0: ok. Exit 2: ok, with conflicts to resolve. Exit 1: error.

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
if (!targetArg) fail('usage: node kit/install.mjs <angular-app-dir> [--apply]');
const TARGET = resolve(targetArg);
for (const required of ['package.json', 'angular.json', 'tsconfig.json']) {
  if (!existsSync(join(TARGET, required))) fail(required + ' not found in ' + TARGET + '. The target must be the root of an Angular workspace.');
}

const plan = []; // { kind: 'CREATE' | 'UPDATE' | 'MERGE' | 'KEPT' | 'CONFLICT' | 'NOTE', text, run? }

const MANIFEST = join(TARGET, '.claude/harness-manifest.json');
const VERSION = readFileSync(join(KIT, 'kit/VERSION'), 'utf8').trim();
/** What the kit delivered last time: { version, files: { path: sha256 }, scripts, devDependencies, tsconfig, budgets, rivals }. */
const delivered = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : null;
const manifest = { version: VERSION, files: {}, scripts: {}, devDependencies: {}, tsconfig: {}, budgets: {}, rivals: {} };

/**
 * Decides what to do with an item and records in the manifest the kit version the project has already seen.
 * A conflict that was not accepted keeps the old record, so it keeps showing up until someone resolves it.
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
const conflict = (text) => plan.push(ACCEPT ? { kind: 'KEPT', text: text + ' (conflict accepted)' } : { kind: 'CONFLICT', text });
const kept = (text) => plan.push({ kind: 'KEPT', text });

// ------------------------------------------------------------------------------------------------ copied files

/** Directories and files copied to the same position. */
const SAME_PLACE = ['.mcp.json', '.claude', '.github', '.husky', '.devcontainer', 'docs', 'e2e', 'scripts', 'tests'];
const KIT_ONLY = /^\.claude\/(?:settings\.local\.json$|harness-manifest\.json$|agent-memory|plans\/|worktrees\/)|^\.github\/workflows\/|^docs\/harness-log\.md$/;
/** Templates in config/ and their position in the app. `rivals`: equivalent configs that would already govern the tool. */
const TEMPLATES = [
  ['config/instructions/AGENTS.md', 'AGENTS.md'],
  ['config/instructions/CLAUDE.md', 'CLAUDE.md'],
  ['config/github/workflows', '.github/workflows'],
  ['config/eslint.config.mjs', 'eslint.config.mjs', /^(eslint\.config\.|\.eslintrc)/],
  ['config/eslint', 'eslint'],
  ['config/stylelint.config.mjs', 'stylelint.config.mjs', /^(stylelint\.config\.|\.stylelintrc)/],
  ['config/.prettierrc.json', '.prettierrc.json', /^(\.prettierrc|prettier\.config\.)/, 'NOTE'],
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
      return plan.push({ kind: 'CREATE', text: to, run: copy });
    case 'update':
      return plan.push({ kind: 'UPDATE', text: to, run: copy });
    case 'custom':
      return kept(to + ' was customized by the project and did not change in the kit.');
    case 'removed':
      return kept(to + ' was removed by the project. To get it back, delete its entry in .claude/harness-manifest.json.');
    case 'conflict':
      return conflict(to + (delivered ? ' changed in the project and in the kit' : ' already exists and differs from the kit') + '; kept. Compare with ' + from + '.');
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
for (const [from, to, rivals, rivalKind = 'CONFLICT'] of TEMPLATES) {
  const rival = rivals && rootFiles.find((name) => rivals.test(name) && name !== to);
  if (rival) {
    let note = rival + ' already configures this tool; ' + to + ' was not created. Compare with ' + from + '.';
    // Without endOfLine, Prettier requires LF and format:check rejects every file that Git on Windows checked out with CRLF.
    if (to === '.prettierrc.json' && !/endOfLine/.test(readFileSync(join(TARGET, rival), 'utf8'))) {
      note += ' It does not set endOfLine: add "endOfLine": "auto", or format fails on a CRLF checkout.';
    }
    const version = isFile(from) ? hashFile(join(KIT, from)) : VERSION;
    if (rivalKind === 'NOTE') plan.push({ kind: 'NOTE', text: note });
    else if (decide('rivals', to, rival, version) === 'conflict') conflict(note);
    else kept(note);
    if (delivered?.files[to]) manifest.files[to] = delivered.files[to];
  } else if (isFile(from)) planCopy(from, to);
  else planTree(from, to);
}

for (const file of Object.keys(delivered?.files ?? {})) {
  const gone = !(file in manifest.files) && existsSync(join(TARGET, file));
  if (gone) plan.push({ kind: 'NOTE', text: file + ' is no longer part of the kit. Delete it if the project does not use it.' });
}

// ------------------------------------------------------------------------------------------------ merged files

function planJson(file, mutate) {
  const path = join(TARGET, file);
  const original = readFileSync(path, 'utf8');
  const data = parseJsonc(original);
  const before = JSON.stringify(data);
  const changes = mutate(data);
  if (JSON.stringify(data) === before) return;
  plan.push({ kind: 'MERGE', text: file + ': ' + changes.join(', '), run: () => writeFileSync(path, JSON.stringify(data, null, 2) + '\n') });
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
    } else if (outcome === 'custom') kept('package.json: script "' + name + '" was customized by the project.');
    else if (outcome === 'conflict') conflict('package.json: script "' + name + '" already exists with another command; kept. The kit uses: ' + command);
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
      conflict('package.json: ' + name + ' is at ' + current + '; the kit was tested with ' + version + '.');
    }
  }
  pkg.devDependencies = Object.fromEntries(Object.entries(pkg.devDependencies).sort(([a], [b]) => (a < b ? -1 : 1)));
  const changes = [count.scripts + ' scripts', count.devDependencies + ' devDependencies'];
  const staged = decide('scripts', 'lint-staged', pkg['lint-staged'] && JSON.stringify(pkg['lint-staged']), JSON.stringify(wanted['lint-staged']));
  if (staged === 'add' || staged === 'update') {
    pkg['lint-staged'] = wanted['lint-staged'];
    changes.push('lint-staged');
  } else if (staged === 'conflict') conflict('package.json: lint-staged already exists with another configuration; kept. Compare with config/package.scripts.json.');
  return changes;
});

/** Only adds missing options, directly in the text: the project's comments and choices stay. */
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
      else if (outcome === 'custom' || outcome === 'removed') kept('tsconfig.json: ' + key + ' was decided by the project.');
      else if (outcome === 'same') continue;
      // The text is not rewritten: an old kit value also becomes a human merge, and stays pending until accepted.
      else {
        if (outcome === 'update' && !ACCEPT) manifest.tsconfig[key] = delivered.tsconfig[key];
        conflict('tsconfig.json: ' + key + ' is ' + JSON.stringify(has) + '; kept. The kit uses ' + JSON.stringify(value) + '.');
      }
    }
    if (Object.keys(missing).length === 0) continue;
    merged = addProperties(merged, section, missing);
    added.push(...Object.keys(missing));
  }
  if (added.length > 0) plan.push({ kind: 'MERGE', text: 'tsconfig.json: ' + added.join(', '), run: () => writeFileSync(path, merged) });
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
    const label = 'budgets of ' + name;
    switch (decide('budgets', name, chosen, JSON.stringify(budgets))) {
      case 'add':
      case 'update':
        production.budgets = structuredClone(budgets);
        changed.push(label);
        break;
      case 'custom':
      case 'removed':
        kept('angular.json: ' + label + ' were decided by the project.');
        break;
      case 'conflict':
        conflict('angular.json: ' + label + ' are ' + current + '; kept. The kit uses ' + JSON.stringify(budgets) + '.');
    }
  }
  return changed;
});

/** Appends the missing lines at the end; what the project already has stays as it is. A reworded comment alone is not a change. */
function planLines(file, template) {
  const path = join(TARGET, file);
  const current = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const known = new Set(current.split(/\r?\n/).map((l) => l.trim()));
  const missing = readFileSync(join(KIT, 'config', template), 'utf8').split(/\r?\n/).filter((l) => l && !known.has(l));
  if (!missing.some((l) => !l.startsWith('#'))) return;
  plan.push({
    kind: 'MERGE',
    text: file + ': ' + missing.length + ' lines',
    run: () => writeFileSync(path, (current.trimEnd() + '\n\n' + missing.join('\n') + '\n').trimStart()),
  });
}
planLines('.gitignore', 'gitignore');
planLines('.gitattributes', 'gitattributes');

try {
  for (const warning of unlayeredApps(harnessConfig(TARGET).features, TARGET)) plan.push({ kind: 'NOTE', text: warning });
} catch (error) {
  fail(error.message);
}

// --------------------------------------------------------------------------------------------------- execution

const actions = plan.filter((p) => p.run);
const conflicts = plan.filter((p) => p.kind === 'CONFLICT');
const from = delivered && delivered.version !== VERSION ? ' (version ' + delivered.version + ' to ' + VERSION + ')' : ' (version ' + VERSION + ')';
console.log((APPLY ? 'Applying to ' : 'Plan for ') + TARGET + from + '\n');
for (const { kind, text } of plan) console.log(kind.padEnd(10) + text);
if (APPLY) {
  for (const action of actions) action.run();
  mkdirSync(dirname(MANIFEST), { recursive: true });
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
}

if (actions.length === 0 && conflicts.length === 0) console.log('\nNothing to do: the harness is already at version ' + VERSION + '.');
else if (actions.length === 0) console.log('\nNo automatic changes.');
else if (!APPLY) console.log('\nNothing was written. Review and run again with --apply.');
else if (delivered && existsSync(join(TARGET, 'eslint-suppressions.json'))) {
  // A rule relaxed in the new version leaves unused suppressions, and ESLint rejects leftovers in the baseline.
  console.log('\nNext steps: npm install, npm run lint:prune (removes from the baseline what the new version no longer reports), npm run verify and npm run harness:doctor.');
} else if (delivered) console.log('\nNext steps: npm install, npm run verify and npm run harness:doctor.');
else {
  console.log('\nNext steps:');
  console.log('1. npm install');
  console.log('2. Add @import url("./styles/tokens.css"); to the global CSS and register TelemetryErrorHandler in app.config.ts.');
  console.log('3. Declare the project\'s features folder and CSS tokens in harness.config.json, if they differ.');
  console.log('4. npm run format && npm run verify');
  console.log('5. Replace the example teams in .github/CODEOWNERS and follow docs/adoption.md (branch protection).');
}
if (conflicts.length > 0) {
  console.log('\n' + conflicts.length + ' conflict(s) to merge by hand. After merging (or refusing) all of them, run with --apply --accept-conflicts.');
}
process.exit(conflicts.length > 0 ? 2 : 0);
