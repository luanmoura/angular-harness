#!/usr/bin/env node
// Harness diagnosis (/harness-init skill and npm run harness:doctor). Uses only native Node modules.
// Checks that the controls are ON, not just that the files exist.
// Exit 0: no FAIL (WARN allowed). Exit 1: some control is broken or off.
// --skip-tests: does not run the tests/ suites.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { claudeVersion, harnessConfig, readJsonc, sandboxHides, unlayeredApps, walkFiles } from './lib/project.mjs';

const ROOT = resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());
const SKIP_TESTS = process.argv.includes('--skip-tests');
/** onFailure in hooks needs 2.1.295; a "Bash" matcher that also covers the Monitor tool needs 2.1.314. */
const MIN_CLAUDE = '2.1.314';
const results = [];

const at = (...parts) => join(ROOT, ...parts);
const has = (rel) => existsSync(at(rel));
/** In the kit repository, the instructions the project receives live in config/instructions/. */
const KIT = has('kit/install.mjs');
const APP_INSTRUCTIONS = ['config/instructions/AGENTS.md', 'config/instructions/CLAUDE.md'];
const read = (rel) => readFileSync(at(rel), 'utf8');
const record = (status, area, message, action = '') => results.push({ status, area, message, action });
/** PASS when there are no problems; otherwise one line per problem. */
const report = (area, ok, problems, action = '', status = 'FAIL') => {
  if (problems.length === 0) record('PASS', area, ok);
  for (const problem of problems) record(status, area, problem, action);
};

function strictJson(rel) {
  try {
    return { data: JSON.parse(read(rel)) };
  } catch (error) {
    return { error: has(rel) ? 'invalid JSON: ' + error.message : 'file not found' };
  }
}

function frontmatter(rel) {
  return /^---\r?\n([\s\S]*?)\r?\n---/.exec(read(rel))?.[1] ?? null;
}
const field = (fm, name) => new RegExp('^' + name + ':\\s*(.+)$', 'm').exec(fm)?.[1].trim() ?? '';

// ------------------------------------------------------------------------------------------------ settings

function checkSettings() {
  const { data: settings, error } = strictJson('.claude/settings.json');
  if (error) return record('FAIL', 'settings', '.claude/settings.json: ' + error, 'Copy the file from the kit; do not use comments.');

  const wired = (event) => (settings.hooks?.[event] ?? []).flatMap((g) => (g.hooks ?? []).map((h) => ({ matcher: g.matcher ?? '', command: h.command ?? '', onFailure: h.onFailure })));
  const expected = [
    ['SessionStart', 'session-baseline.mjs', []],
    ['PreToolUse', 'guard-pretool.mjs', ['Edit', 'Write', 'NotebookEdit', 'Bash', 'PowerShell']],
    ['PostToolUse', 'lint-file.mjs', ['Edit', 'Write']],
    ['Stop', 'stop-verify.mjs', []],
  ];
  const problems = [];
  for (const [event, script, tools] of expected) {
    const hook = wired(event).find((h) => h.command.includes(script));
    if (!hook) problems.push(script + ' is not wired in hooks.' + event + '.');
    else {
      const uncovered = tools.filter((tool) => hook.matcher && hook.matcher !== '*' && !new RegExp('^(?:' + hook.matcher + ')$').test(tool));
      if (uncovered.length) problems.push(script + ' does not cover: ' + uncovered.join(', ') + '.');
    }
    if (!has('.claude/hooks/' + script)) problems.push('.claude/hooks/' + script + ' does not exist.');
  }
  const guards = wired('PreToolUse').filter((h) => h.command.includes('guard-pretool.mjs'));
  // With only letters, digits, _, -, comma and | the matcher is an exact name: "mcp__" matches no tool at all.
  const coversMcp = ({ matcher }) => matcher === '' || matcher === '*' || (/[^\w\s,|-]/.test(matcher) && new RegExp(matcher).test('mcp__server__tool'));
  if (guards.length && !guards.some(coversMcp)) problems.push('guard-pretool.mjs does not cover MCP tools (matcher "^mcp__.*").');
  if (guards.some((h) => h.onFailure !== 'block')) problems.push('guard-pretool.mjs without onFailure: "block": if the hook breaks, the action goes through.');
  report('hooks', 'The 4 hooks exist and are wired to the right tools.', problems, 'Restore the hooks block of .claude/settings.json.');

  const deny = settings.permissions?.deny ?? [];
  const missing = [
    'Read(**/.env)', 'Read(**/.env.*)', 'Read(**/*.pem)', 'Read(**/*.key)', 'Read(**/secrets/**)',
    'Read(~/.ssh/**)', 'Read(~/.aws/**)', 'Read(~/.config/gh/**)', 'Read(~/.npmrc)', 'Read(~/.claude/.credentials.json)',
  ].filter((rule) => !deny.includes(rule));
  report('secrets', 'Reading secrets is denied at any depth.', missing.map((rule) => 'permissions.deny lacks ' + rule + '.'));

  const sandbox = settings.sandbox ?? {};
  report('sandbox', 'Sandbox required, with no escape hatch.', [
    sandbox.enabled !== true && 'sandbox.enabled is not true.',
    sandbox.failIfUnavailable !== true && 'sandbox.failIfUnavailable is not true: without a sandbox the agent runs unisolated, silently.',
    sandbox.allowUnsandboxedCommands !== false && 'sandbox.allowUnsandboxedCommands is not false.',
  ].filter(Boolean));

  const local = has('.claude/settings.local.json') ? strictJson('.claude/settings.local.json') : null;
  const allowRead = [...(sandbox.filesystem?.allowRead ?? []), ...(local?.data?.sandbox?.filesystem?.allowRead ?? [])];
  if (process.platform !== 'win32' && sandboxHides(process.execPath, { ...sandbox.filesystem, allowRead }, { home: homedir(), root: ROOT })) {
    record('WARN', 'sandbox', 'The Node of this machine (' + process.execPath + ') is out of the sandbox reach: npm and node would fail for the agent.', 'Add its folder to sandbox.filesystem.allowRead in .claude/settings.local.json.');
  }

  if (local) {
    if (local.error) record('FAIL', 'settings.local', local.error);
    else if (local.data.sandbox?.enabled === false || local.data.sandbox?.failIfUnavailable === false) {
      record('WARN', 'settings.local', 'settings.local.json allows running WITHOUT a sandbox on this machine.', 'Use WSL2 or the Dev Container for untrusted code or content.');
    }
  }
}

function checkMcp() {
  if (!has('.mcp.json')) return record('WARN', 'mcp', '.mcp.json not found (optional).');
  const { data, error } = strictJson('.mcp.json');
  if (error) return record('FAIL', 'mcp', '.mcp.json: ' + error);
  const servers = Object.entries(data.mcpServers ?? {});
  const unpinned = servers.filter(([, s]) => /^(?:npx|bunx|pnpx)$/.test(s.command ?? '') && !(s.args ?? []).some((a) => /@\d+\.\d+\.\d+$/.test(a)));
  report('mcp', servers.length + ' server(s) with a pinned version.', unpinned.map(([name]) => name + ' does not pin an exact version (supply chain risk).'), 'Use package@x.y.z.', 'WARN');
  if (servers.length > 3) record('WARN', 'mcp', servers.length + ' active MCP servers.', 'Keep 1 to 3 so the context does not bloat.');
}

// ---------------------------------------------------------------------------------- context, skills and agents

function checkContext() {
  const always = []; // rules without paths: they load in every session
  let indexes = 0;
  if (has('CLAUDE.md') && has('.claude/CLAUDE.md')) record('WARN', 'memory', 'CLAUDE.md at the root and in .claude/.', 'Keep a single owner.');

  const rules = has('.claude/rules') ? readdirSync(at('.claude/rules')).filter((f) => f.endsWith('.md')) : [];
  const ruleProblems = [];
  for (const file of rules) {
    const fm = frontmatter('.claude/rules/' + file);
    if (fm === null) always.push('.claude/rules/' + file);
    else {
      if (/^globs:/m.test(fm)) ruleProblems.push(file + ': "globs:" is ignored by Claude Code; use "paths:".');
      if (/["']\*\*\/\*\.ts["']/.test(fm)) ruleProblems.push(file + ': "**/*.ts" is too broad.');
    }
  }
  report('rules', rules.length + ' rules with a valid scope.', ruleProblems);

  const skillProblems = [];
  const skills = has('.claude/skills') ? readdirSync(at('.claude/skills'), { withFileTypes: true }).filter((d) => d.isDirectory()) : [];
  for (const { name } of skills) {
    const rel = '.claude/skills/' + name + '/SKILL.md';
    const fm = has(rel) ? frontmatter(rel) : null;
    if (fm === null) {
      skillProblems.push(name + ': SKILL.md missing or without frontmatter.');
      continue;
    }
    if (field(fm, 'name') !== name) skillProblems.push(name + ': name differs from the folder.');
    if (/^disable-model-invocation:\s*true/m.test(fm)) continue;
    const size = field(fm, 'description').length + field(fm, 'when_to_use').length;
    indexes += size;
    if (size > 1536) skillProblems.push(name + ': description over 1536 characters.');
  }
  report('skills', skills.length + ' valid skills.', skillProblems);

  const agentProblems = [];
  const agents = has('.claude/agents') ? readdirSync(at('.claude/agents')).filter((f) => f.endsWith('.md')) : [];
  for (const file of agents) {
    const fm = frontmatter('.claude/agents/' + file);
    if (fm === null) {
      agentProblems.push(file + ': no frontmatter.');
      continue;
    }
    indexes += field(fm, 'description').length;
    const tools = field(fm, 'tools');
    if (/Bash\(/.test(tools)) agentProblems.push(file + ': Bash(...) is not supported in tools; use a PreToolUse hook.');
    if (/\bBash\b/.test(tools) && !fm.includes('readonly-git.mjs')) agentProblems.push(file + ': subagent with Bash but without the readonly-git.mjs hook.');
    if (fm.includes('readonly-git.mjs') && !/^\s+onFailure: block$/m.test(fm.replaceAll('\r', ''))) agentProblems.push(file + ': hook without onFailure: block; if it breaks, the command goes through.');
    if (!tools) agentProblems.push(file + ': no "tools:", it would inherit every tool.');
  }
  report('agents', agents.length + ' subagents with least privilege.', agentProblems);

  budget('Fixed context', ['AGENTS.md', 'CLAUDE.md', '.claude/CLAUDE.md', ...always], indexes);
  if (KIT) budget('Fixed context the app receives', [...APP_INSTRUCTIONS, ...always], indexes);
}

function budget(label, files, indexes) {
  const texts = files.filter(has).map((rel) => read(rel).replace(/<!--[\s\S]*?-->/g, ''));
  const lines = texts.reduce((sum, text) => sum + text.split('\n').length, 0);
  const tokens = Math.ceil(texts.reduce((sum, text) => sum + text.length, indexes) / 3.5);
  const heavy = lines > 150 || tokens > 3500;
  record(heavy ? 'WARN' : 'PASS', 'budget', label + ': ' + lines + ' lines (~' + tokens + ' tokens with indexes).', heavy ? 'Move details to rules with paths: or to skills.' : '');
}

/** Claude Code keeps other checkouts of the repository in .claude/worktrees/: their documents belong to another branch. */
const isWorktree = (path) => path.startsWith('.claude/worktrees/');

/**
 * Paths and scripts cited to the agent must exist: a broken instruction turns into hallucination.
 * The project's own documents (an old plan, meeting notes) may cite what was deleted: only a warning.
 */
function checkReferences() {
  const own = ['AGENTS.md', 'CLAUDE.md'];
  const docs = [...own, ...(KIT ? APP_INSTRUCTIONS : []), ...walkFiles(ROOT, 'docs'), ...walkFiles(ROOT, '.claude')].filter((f) => f.endsWith('.md') && has(f) && !isWorktree(f));
  const delivered = (has('.claude/harness-manifest.json') && strictJson('.claude/harness-manifest.json').data?.files) || {};
  const guides = (doc) => KIT || own.includes(doc) || doc.startsWith('.claude/') || doc in delivered;
  const broken = new Set();
  const stale = new Set();
  // In the kit, the templates live in config/ (e.g. config/github/workflows) and move to their final place on install.
  const exists = (path) => has(path) || has('config/' + path.replace(/^\./, ''));
  const folders = 'docs|scripts|tests|\\.claude|\\.github|\\.devcontainer|\\.husky';
  const commands = new Map();
  for (const doc of docs) {
    const text = read(doc);
    const roots = KIT && own.includes(doc) ? folders + '|kit|config|evals|fixtures' : folders;
    for (const [, path] of text.matchAll(new RegExp('[`@]((?:' + roots + ')/[\\w./-]*\\w)', 'g'))) {
      if (!/NNN|settings\.local/.test(path) && !exists(path)) (guides(doc) ? broken : stale).add(doc + ' cites ' + path + ', which does not exist.');
    }
    for (const [, name] of text.matchAll(/npm run ([\w:-]*\w)/g)) {
      const key = (KIT && !own.includes(doc) ? 'config/package.scripts.json' : 'package.json') + ' ' + name;
      if (guides(doc) || !commands.has(key)) commands.set(key, doc);
    }
  }
  report('references', 'Paths cited to the agent exist.', [...broken]);
  for (const problem of stale) record('WARN', 'references', problem);

  if (!has('package.json')) return;
  const missing = [];
  for (const file of KIT ? ['package.json', 'config/package.scripts.json'] : ['package.json']) {
    const { data: pkg, error } = strictJson(file);
    if (error) return record('FAIL', 'package.json', file + ': ' + error);
    for (const [key, doc] of commands) {
      const [owner, name] = key.split(' ');
      if (owner !== file || pkg.scripts?.[name]) continue;
      const problem = 'script ' + name + ' missing from ' + file + ' (cited in ' + doc + ').';
      if (guides(doc)) missing.push(problem);
      else record('WARN', 'package.json', problem);
    }
  }
  report('package.json', 'Every script cited to the agent exists.', missing, KIT ? 'Fix the document or the script.' : 'Reinstall the kit scripts.');
}

// --------------------------------------------------------------------------------------------------- project

/** '2 MB' -> 2000000. Percentages and text Angular does not accept become NaN, which is never greater than anything. */
function bytes(size) {
  const [, number, unit] = /^\s*([\d.]+)\s*([kmg]?)b?\s*$/i.exec(String(size)) ?? [];
  return Number(number) * 1000 ** ['', 'k', 'm', 'g'].indexOf(unit?.toLowerCase());
}

/** ng new limits (1 MB initial bundle, 8 kB per component): above them the budget exists but stops nothing. */
function looseBudgets(budgets) {
  const limits = [['initial', 1_000_000, true], ['anyComponentStyle', 8_000, false]];
  return limits.flatMap(([type, max, required]) => {
    const errors = budgets.filter((b) => b.type === type && b.maximumError).map((b) => b.maximumError);
    if (errors.length === 0) return required ? ['no maximumError for ' + type + '.'] : [];
    return errors.filter((size) => bytes(size) > max).map((size) => type + ' only fails above ' + size + '; the Angular CLI default is ' + max / 1000 + ' kB.');
  });
}

function checkProject() {
  if (KIT) return record('PASS', 'project', 'Running in the kit repository: app checks do not apply.');
  if (!has('package.json')) return record('WARN', 'project', 'No package.json at the root.', 'Run it at the root of an Angular app with the harness installed.');
  if (has('tsconfig.json')) {
    const { compilerOptions: ts = {}, angularCompilerOptions: ng = {} } = readJsonc(at('tsconfig.json'));
    // Off on purpose is a project decision (docs/adoption.md); missing is an incomplete install.
    const required = (options, name) => (options[name] === false ? `${name} turned off.` : !options[name] && `${name} missing.`);
    report('tsconfig', 'TypeScript and templates in strict mode.', [
      ts.strict === false && 'strict turned off.',
      required(ts, 'noUncheckedIndexedAccess'),
      ng.strictTemplates === false && 'strictTemplates turned off.',
      required(ng, 'strictStandalone'),
      ng.extendedDiagnostics?.defaultCategory !== 'error' && 'extendedDiagnostics.defaultCategory is not "error".',
    ].filter(Boolean), '', 'WARN');
  }
  if (has('angular.json')) {
    const apps = Object.entries(readJsonc(at('angular.json')).projects ?? {}).filter(([, p]) => p.projectType === 'application');
    const loose = apps.flatMap(([name, p]) => looseBudgets(p.architect?.build?.configurations?.production?.budgets ?? []).map((problem) => name + ': ' + problem));
    report('budgets', 'Production budgets stop growth.', loose, 'Measure with npm run build:prod and set the limit just above the current size.', 'WARN');
  }
  report('layers', 'The layer rules apply to the project features.', unlayeredApps(harnessConfig(ROOT).features, ROOT), '', 'WARN');
  const configs = [
    ['eslint', 'node_modules/eslint/bin/eslint.js', 'src/main.ts'],
    ['stylelint', 'node_modules/stylelint/bin/stylelint.mjs', 'src/styles.css'],
  ];
  for (const [name, bin, sample] of configs) {
    if (!has(bin)) {
      record('WARN', name, name + ' not installed.', 'Run npm ci.');
      continue;
    }
    const run = spawnSync(process.execPath, [at(bin), '--print-config', sample], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
    record(run.status === 0 ? 'PASS' : 'FAIL', name, run.status === 0 ? 'Configuration loads.' : 'Configuration does not load.', run.status === 0 ? '' : (run.stderr || '').trim().slice(0, 300));
  }
  const ignored = has('.gitignore') ? read('.gitignore') : '';
  report('.gitignore', 'Local files and secrets ignored.', ['.env', '.claude/settings.local.json', 'CLAUDE.local.md'].filter((l) => !ignored.includes(l)).map((l) => l + ' is not in .gitignore.'));
}

function checkPlaceholders() {
  const pending = [];
  if (has('.github/CODEOWNERS') && /@(?:frontend-leads|design-qa)\b/.test(read('.github/CODEOWNERS'))) pending.push('.github/CODEOWNERS still uses example teams: the protection does not hold until they are replaced.');
  // In the kit, the policy is a template: each project defines the owner. <definir> is the wording before 1.4.0.
  if (!KIT && has('docs/ai-data-policy.md') && /<(?:to define|definir)>/.test(read('docs/ai-data-policy.md'))) pending.push('docs/ai-data-policy.md has no owner defined.');
  report('placeholders', 'No adoption placeholder left.', pending, '', 'WARN');
}

function checkClaude() {
  const version = claudeVersion();
  if (!version) return record('WARN', 'claude code', 'claude not found on the PATH; version not checked.', 'Use ' + MIN_CLAUDE + ' or newer.');
  const current = version.localeCompare(MIN_CLAUDE, 'en', { numeric: true }) >= 0;
  record(
    current ? 'PASS' : 'WARN',
    'claude code',
    'Version on the PATH: ' + version + (current ? '.' : '; the hooks rely on ' + MIN_CLAUDE + ' or newer.'),
    current ? '' : 'Run claude update. Before that version, a hook that breaks may let the action through.',
  );
}

function checkPlatform() {
  if (process.platform === 'win32') {
    return record('WARN', 'platform', 'Native Windows has no Claude Code sandbox.', 'Use WSL2 (sudo apt-get install bubblewrap socat) or the Dev Container.');
  }
  if (process.platform !== 'linux') return record('PASS', 'platform', 'Native sandbox available.');
  const missing = ['bwrap', 'socat'].filter((bin) => spawnSync('which', [bin]).status !== 0);
  report('platform', 'bubblewrap and socat found.', missing.map((bin) => bin + ' missing.'), 'sudo apt-get install bubblewrap socat', 'WARN');
}

function checkTests() {
  if (SKIP_TESTS || !has('tests')) return;
  // It must be absent: with the variable set, even empty, node --test exits 0 without running anything.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'tests/**/*.test.mjs'], { cwd: ROOT, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
  const passed = Number(/^# pass (\d+)$/m.exec(run.stdout)?.[1] ?? 0);
  if (run.status === 0 && passed > 0) return record('PASS', 'tests', 'tests/ suites passed: ' + passed + ' tests.');
  const failed = [...new Set((run.stdout.match(/^\s*not ok \d+ - .+$/gm) ?? []).map((l) => l.replace(/^\s*not ok \d+ - /, '')))];
  record('FAIL', 'tests', passed + failed.length === 0 ? 'No test ran in tests/.' : 'tests/ suites failed.', failed.slice(0, 5).join(' | '));
}

for (const check of [checkSettings, checkMcp, checkContext, checkReferences, checkProject, checkPlaceholders, checkClaude, checkPlatform, checkTests]) {
  try {
    check();
  } catch (error) {
    record('FAIL', check.name, 'check aborted: ' + error.message);
  }
}

console.log('\n=== ANGULAR HARNESS DOCTOR (' + ROOT + ') ===\n');
for (const { status, area, message, action } of results) {
  console.log('[' + status + '] ' + area.padEnd(14) + ' ' + message);
  if (action && status !== 'PASS') console.log('       -> ' + action);
}
const count = (status) => results.filter((r) => r.status === status).length;
console.log('\nSummary: ' + count('PASS') + ' PASS | ' + count('WARN') + ' WARN | ' + count('FAIL') + ' FAIL\n');
process.exit(count('FAIL') > 0 ? 1 : 0);
