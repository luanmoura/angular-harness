#!/usr/bin/env node
// Diagnóstico do harness (skill /harness-init e npm run harness:doctor). Só usa módulos nativos do Node.
// Verifica se os controles estão LIGADOS, não apenas se os arquivos existem.
// Exit 0: nenhum FAIL (pode haver WARN). Exit 1: algum controle quebrado ou desligado.
// --skip-tests: não executa as suítes de tests/.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { claudeVersion, harnessConfig, readJsonc, sandboxHides, unlayeredApps, walkFiles } from './lib/project.mjs';

const ROOT = resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());
const SKIP_TESTS = process.argv.includes('--skip-tests');
/** onFailure nos hooks exige 2.1.295; matcher "Bash" cobrindo também a ferramenta Monitor exige 2.1.314. */
const MIN_CLAUDE = '2.1.314';
const results = [];

const at = (...parts) => join(ROOT, ...parts);
const has = (rel) => existsSync(at(rel));
/** No repositório do kit, as instruções que o projeto recebe ficam em config/instructions/. */
const KIT = has('kit/install.mjs');
const APP_INSTRUCTIONS = ['config/instructions/AGENTS.md', 'config/instructions/CLAUDE.md'];
const read = (rel) => readFileSync(at(rel), 'utf8');
const record = (status, area, message, action = '') => results.push({ status, area, message, action });
/** PASS quando não há problemas; caso contrário, uma linha por problema. */
const report = (area, ok, problems, action = '', status = 'FAIL') => {
  if (problems.length === 0) record('PASS', area, ok);
  for (const problem of problems) record(status, area, problem, action);
};

function strictJson(rel) {
  try {
    return { data: JSON.parse(read(rel)) };
  } catch (error) {
    return { error: has(rel) ? 'JSON inválido: ' + error.message : 'arquivo não encontrado' };
  }
}

function frontmatter(rel) {
  return /^---\r?\n([\s\S]*?)\r?\n---/.exec(read(rel))?.[1] ?? null;
}
const field = (fm, name) => new RegExp('^' + name + ':\\s*(.+)$', 'm').exec(fm)?.[1].trim() ?? '';

// ------------------------------------------------------------------------------------------------ settings

function checkSettings() {
  const { data: settings, error } = strictJson('.claude/settings.json');
  if (error) return record('FAIL', 'settings', '.claude/settings.json: ' + error, 'Copie o arquivo do kit; não use comentários.');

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
    if (!hook) problems.push(script + ' não está ligado em hooks.' + event + '.');
    else {
      const uncovered = tools.filter((tool) => hook.matcher && hook.matcher !== '*' && !new RegExp('^(?:' + hook.matcher + ')$').test(tool));
      if (uncovered.length) problems.push(script + ' não cobre: ' + uncovered.join(', ') + '.');
    }
    if (!has('.claude/hooks/' + script)) problems.push('.claude/hooks/' + script + ' não existe.');
  }
  const guards = wired('PreToolUse').filter((h) => h.command.includes('guard-pretool.mjs'));
  // Só com letras, dígitos, _, -, vírgula e | o matcher é nome exato: "mcp__" não casa com ferramenta nenhuma.
  const coversMcp = ({ matcher }) => matcher === '' || matcher === '*' || (/[^\w\s,|-]/.test(matcher) && new RegExp(matcher).test('mcp__servidor__ferramenta'));
  if (guards.length && !guards.some(coversMcp)) problems.push('guard-pretool.mjs não cobre ferramentas MCP (matcher "^mcp__.*").');
  if (guards.some((h) => h.onFailure !== 'block')) problems.push('guard-pretool.mjs sem onFailure: "block": se o hook quebrar, a ação passa.');
  report('hooks', 'Os 4 hooks existem e estão ligados às ferramentas certas.', problems, 'Restaure o bloco hooks de .claude/settings.json.');

  const deny = settings.permissions?.deny ?? [];
  const missing = [
    'Read(**/.env)', 'Read(**/.env.*)', 'Read(**/*.pem)', 'Read(**/*.key)', 'Read(**/secrets/**)',
    'Read(~/.ssh/**)', 'Read(~/.aws/**)', 'Read(~/.config/gh/**)', 'Read(~/.npmrc)', 'Read(~/.claude/.credentials.json)',
  ].filter((rule) => !deny.includes(rule));
  report('segredos', 'Leitura de segredos negada em qualquer profundidade.', missing.map((rule) => 'permissions.deny sem ' + rule + '.'));

  const sandbox = settings.sandbox ?? {};
  report('sandbox', 'Sandbox obrigatório e sem válvula de escape.', [
    sandbox.enabled !== true && 'sandbox.enabled não é true.',
    sandbox.failIfUnavailable !== true && 'sandbox.failIfUnavailable não é true: sem sandbox o agente roda sem isolamento, em silêncio.',
    sandbox.allowUnsandboxedCommands !== false && 'sandbox.allowUnsandboxedCommands não é false.',
  ].filter(Boolean));

  const local = has('.claude/settings.local.json') ? strictJson('.claude/settings.local.json') : null;
  const allowRead = [...(sandbox.filesystem?.allowRead ?? []), ...(local?.data?.sandbox?.filesystem?.allowRead ?? [])];
  if (process.platform !== 'win32' && sandboxHides(process.execPath, { ...sandbox.filesystem, allowRead }, { home: homedir(), root: ROOT })) {
    record('WARN', 'sandbox', 'O Node desta máquina (' + process.execPath + ') fica fora do alcance do sandbox: npm e node falhariam para o agente.', 'Inclua a pasta dele em sandbox.filesystem.allowRead de .claude/settings.local.json.');
  }

  if (local) {
    if (local.error) record('FAIL', 'settings.local', local.error);
    else if (local.data.sandbox?.enabled === false || local.data.sandbox?.failIfUnavailable === false) {
      record('WARN', 'settings.local', 'settings.local.json permite rodar SEM sandbox nesta máquina.', 'Use WSL2 ou o Dev Container para código ou conteúdo não confiável.');
    }
  }
}

function checkMcp() {
  if (!has('.mcp.json')) return record('WARN', 'mcp', '.mcp.json não encontrado (opcional).');
  const { data, error } = strictJson('.mcp.json');
  if (error) return record('FAIL', 'mcp', '.mcp.json: ' + error);
  const servers = Object.entries(data.mcpServers ?? {});
  const unpinned = servers.filter(([, s]) => /^(?:npx|bunx|pnpx)$/.test(s.command ?? '') && !(s.args ?? []).some((a) => /@\d+\.\d+\.\d+$/.test(a)));
  report('mcp', servers.length + ' servidor(es) com versão fixada.', unpinned.map(([name]) => name + ' não fixa versão exata (risco de supply chain).'), 'Use pacote@x.y.z.', 'WARN');
  if (servers.length > 3) record('WARN', 'mcp', servers.length + ' servidores MCP ativos.', 'Mantenha de 1 a 3 para não inchar o contexto.');
}

// -------------------------------------------------------------------------------- contexto, skills e agentes

function checkContext() {
  const always = []; // rules sem paths: entram em toda sessão
  let indexes = 0;
  if (has('CLAUDE.md') && has('.claude/CLAUDE.md')) record('WARN', 'memória', 'CLAUDE.md na raiz e em .claude/.', 'Mantenha um só dono.');

  const rules = has('.claude/rules') ? readdirSync(at('.claude/rules')).filter((f) => f.endsWith('.md')) : [];
  const ruleProblems = [];
  for (const file of rules) {
    const fm = frontmatter('.claude/rules/' + file);
    if (fm === null) always.push('.claude/rules/' + file);
    else {
      if (/^globs:/m.test(fm)) ruleProblems.push(file + ': "globs:" é ignorado pelo Claude Code; use "paths:".');
      if (/["']\*\*\/\*\.ts["']/.test(fm)) ruleProblems.push(file + ': "**/*.ts" é amplo demais.');
    }
  }
  report('rules', rules.length + ' rules com escopo válido.', ruleProblems);

  const skillProblems = [];
  const skills = has('.claude/skills') ? readdirSync(at('.claude/skills'), { withFileTypes: true }).filter((d) => d.isDirectory()) : [];
  for (const { name } of skills) {
    const rel = '.claude/skills/' + name + '/SKILL.md';
    const fm = has(rel) ? frontmatter(rel) : null;
    if (fm === null) {
      skillProblems.push(name + ': SKILL.md ausente ou sem frontmatter.');
      continue;
    }
    if (field(fm, 'name') !== name) skillProblems.push(name + ': name difere da pasta.');
    if (/^disable-model-invocation:\s*true/m.test(fm)) continue;
    const size = field(fm, 'description').length + field(fm, 'when_to_use').length;
    indexes += size;
    if (size > 1536) skillProblems.push(name + ': descrição acima de 1536 caracteres.');
  }
  report('skills', skills.length + ' skills válidas.', skillProblems);

  const agentProblems = [];
  const agents = has('.claude/agents') ? readdirSync(at('.claude/agents')).filter((f) => f.endsWith('.md')) : [];
  for (const file of agents) {
    const fm = frontmatter('.claude/agents/' + file);
    if (fm === null) {
      agentProblems.push(file + ': sem frontmatter.');
      continue;
    }
    indexes += field(fm, 'description').length;
    const tools = field(fm, 'tools');
    if (/Bash\(/.test(tools)) agentProblems.push(file + ': Bash(...) não é suportado em tools; use hook PreToolUse.');
    if (/\bBash\b/.test(tools) && !fm.includes('readonly-git.mjs')) agentProblems.push(file + ': subagente com Bash sem o hook readonly-git.mjs.');
    if (fm.includes('readonly-git.mjs') && !/^\s+onFailure: block$/m.test(fm.replaceAll('\r', ''))) agentProblems.push(file + ': hook sem onFailure: block; se ele quebrar, o comando passa.');
    if (!tools) agentProblems.push(file + ': sem "tools:", herdaria todas as ferramentas.');
  }
  report('agents', agents.length + ' subagentes com privilégio mínimo.', agentProblems);

  budget('Contexto fixo', ['AGENTS.md', 'CLAUDE.md', '.claude/CLAUDE.md', ...always], indexes);
  if (KIT) budget('Contexto fixo que o app recebe', [...APP_INSTRUCTIONS, ...always], indexes);
}

function budget(label, files, indexes) {
  const texts = files.filter(has).map((rel) => read(rel).replace(/<!--[\s\S]*?-->/g, ''));
  const lines = texts.reduce((sum, text) => sum + text.split('\n').length, 0);
  const tokens = Math.ceil(texts.reduce((sum, text) => sum + text.length, indexes) / 3.5);
  const heavy = lines > 150 || tokens > 3500;
  record(heavy ? 'WARN' : 'PASS', 'orçamento', label + ': ' + lines + ' linhas (~' + tokens + ' tokens com índices).', heavy ? 'Mova detalhes para rules com paths: ou skills.' : '');
}

/**
 * Caminhos e scripts citados para o agente precisam existir: instrução quebrada vira alucinação.
 * Documento do próprio projeto (plano antigo, ata) pode citar o que já foi apagado: só avisa.
 */
function checkReferences() {
  const own = ['AGENTS.md', 'CLAUDE.md'];
  const docs = [...own, ...(KIT ? APP_INSTRUCTIONS : []), ...walkFiles(ROOT, 'docs'), ...walkFiles(ROOT, '.claude')].filter((f) => f.endsWith('.md') && has(f));
  const delivered = (has('.claude/harness-manifest.json') && strictJson('.claude/harness-manifest.json').data?.files) || {};
  const guides = (doc) => KIT || own.includes(doc) || doc.startsWith('.claude/') || doc in delivered;
  const broken = new Set();
  const stale = new Set();
  // No kit, os templates vivem em config/ (ex.: config/github/workflows) e vão para a posição final na instalação.
  const exists = (path) => has(path) || has('config/' + path.replace(/^\./, ''));
  const folders = 'docs|scripts|tests|\\.claude|\\.github|\\.devcontainer|\\.husky';
  const commands = new Map();
  for (const doc of docs) {
    const text = read(doc);
    const roots = KIT && own.includes(doc) ? folders + '|kit|config|evals|fixtures' : folders;
    for (const [, path] of text.matchAll(new RegExp('[`@]((?:' + roots + ')/[\\w./-]*\\w)', 'g'))) {
      if (!/NNN|settings\.local/.test(path) && !exists(path)) (guides(doc) ? broken : stale).add(doc + ' cita ' + path + ', que não existe.');
    }
    for (const [, name] of text.matchAll(/npm run ([\w:-]*\w)/g)) {
      const key = (KIT && !own.includes(doc) ? 'config/package.scripts.json' : 'package.json') + ' ' + name;
      if (guides(doc) || !commands.has(key)) commands.set(key, doc);
    }
  }
  report('referências', 'Caminhos citados para o agente existem.', [...broken]);
  for (const problem of stale) record('WARN', 'referências', problem);

  if (!has('package.json')) return;
  const missing = [];
  for (const file of KIT ? ['package.json', 'config/package.scripts.json'] : ['package.json']) {
    const { data: pkg, error } = strictJson(file);
    if (error) return record('FAIL', 'package.json', file + ': ' + error);
    for (const [key, doc] of commands) {
      const [owner, name] = key.split(' ');
      if (owner !== file || pkg.scripts?.[name]) continue;
      const problem = 'script ' + name + ' ausente em ' + file + ' (citado em ' + doc + ').';
      if (guides(doc)) missing.push(problem);
      else record('WARN', 'package.json', problem);
    }
  }
  report('package.json', 'Todos os scripts citados para o agente existem.', missing, KIT ? 'Corrija o documento ou o script.' : 'Reinstale os scripts do kit.');
}

// --------------------------------------------------------------------------------------------------- projeto

/** '2 MB' -> 2000000. Percentual e texto que o Angular não aceita viram NaN, que não é maior que nada. */
function bytes(size) {
  const [, number, unit] = /^\s*([\d.]+)\s*([kmg]?)b?\s*$/i.exec(String(size)) ?? [];
  return Number(number) * 1000 ** ['', 'k', 'm', 'g'].indexOf(unit?.toLowerCase());
}

/** Limites do ng new (1 MB no bundle inicial, 8 kB por componente): acima deles o budget existe, mas não barra nada. */
function looseBudgets(budgets) {
  const limits = [['initial', 1_000_000, true], ['anyComponentStyle', 8_000, false]];
  return limits.flatMap(([type, max, required]) => {
    const errors = budgets.filter((b) => b.type === type && b.maximumError).map((b) => b.maximumError);
    if (errors.length === 0) return required ? ['sem maximumError para ' + type + '.'] : [];
    return errors.filter((size) => bytes(size) > max).map((size) => type + ' só reprova acima de ' + size + '; o padrão do Angular CLI é ' + max / 1000 + ' kB.');
  });
}

function checkProject() {
  if (KIT) return record('PASS', 'projeto', 'Repositório do kit: as checagens de app não se aplicam.');
  if (!has('package.json')) return record('WARN', 'projeto', 'Sem package.json na raiz.', 'Rode na raiz de um app Angular com o harness instalado.');
  if (has('tsconfig.json')) {
    const { compilerOptions: ts = {}, angularCompilerOptions: ng = {} } = readJsonc(at('tsconfig.json'));
    // Desligada de propósito é decisão do projeto (docs/adoption.md); ausente é instalação incompleta.
    const required = (options, name) => (options[name] === false ? `${name} desligado.` : !options[name] && `${name} ausente.`);
    report('tsconfig', 'TypeScript e templates em modo estrito.', [
      ts.strict === false && 'strict desligado.',
      required(ts, 'noUncheckedIndexedAccess'),
      ng.strictTemplates === false && 'strictTemplates desligado.',
      required(ng, 'strictStandalone'),
      ng.extendedDiagnostics?.defaultCategory !== 'error' && 'extendedDiagnostics.defaultCategory não é "error".',
    ].filter(Boolean), '', 'WARN');
  }
  if (has('angular.json')) {
    const apps = Object.entries(readJsonc(at('angular.json')).projects ?? {}).filter(([, p]) => p.projectType === 'application');
    const loose = apps.flatMap(([name, p]) => looseBudgets(p.architect?.build?.configurations?.production?.budgets ?? []).map((problem) => name + ': ' + problem));
    report('budgets', 'Budgets de produção barram crescimento.', loose, 'Meça com npm run build:prod e fixe o limite pouco acima do tamanho atual.', 'WARN');
  }
  report('camadas', 'As regras de camadas valem para as features do projeto.', unlayeredApps(harnessConfig(ROOT).features, ROOT), '', 'WARN');
  const configs = [
    ['eslint', 'node_modules/eslint/bin/eslint.js', 'src/main.ts'],
    ['stylelint', 'node_modules/stylelint/bin/stylelint.mjs', 'src/styles.css'],
  ];
  for (const [name, bin, sample] of configs) {
    if (!has(bin)) {
      record('WARN', name, name + ' não instalado.', 'Rode npm ci.');
      continue;
    }
    const run = spawnSync(process.execPath, [at(bin), '--print-config', sample], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
    record(run.status === 0 ? 'PASS' : 'FAIL', name, run.status === 0 ? 'Configuração carrega.' : 'Configuração não carrega.', run.status === 0 ? '' : (run.stderr || '').trim().slice(0, 300));
  }
  const ignored = has('.gitignore') ? read('.gitignore') : '';
  report('.gitignore', 'Arquivos locais e segredos ignorados.', ['.env', '.claude/settings.local.json', 'CLAUDE.local.md'].filter((l) => !ignored.includes(l)).map((l) => l + ' não está no .gitignore.'));
}

function checkPlaceholders() {
  const pending = [];
  if (has('.github/CODEOWNERS') && /@(?:frontend-leads|design-qa)\b/.test(read('.github/CODEOWNERS'))) pending.push('.github/CODEOWNERS ainda usa times de exemplo: a proteção não vale até trocar.');
  // No kit, a política é um modelo: quem define o dono é cada projeto.
  if (!KIT && has('docs/ai-data-policy.md') && read('docs/ai-data-policy.md').includes('<definir>')) pending.push('docs/ai-data-policy.md sem dono definido.');
  report('pendências', 'Nenhum placeholder de adoção.', pending, '', 'WARN');
}

function checkClaude() {
  const version = claudeVersion();
  if (!version) return record('WARN', 'claude code', 'claude não encontrado no PATH; versão não verificada.', 'Use a ' + MIN_CLAUDE + ' ou mais nova.');
  const current = version.localeCompare(MIN_CLAUDE, 'en', { numeric: true }) >= 0;
  record(
    current ? 'PASS' : 'WARN',
    'claude code',
    'Versão do PATH: ' + version + (current ? '.' : '; os hooks contam com a ' + MIN_CLAUDE + ' ou mais nova.'),
    current ? '' : 'Rode claude update. Antes dela, um hook que quebra pode deixar a ação passar.',
  );
}

function checkPlatform() {
  if (process.platform === 'win32') {
    return record('WARN', 'plataforma', 'Windows nativo não tem sandbox do Claude Code.', 'Use WSL2 (sudo apt-get install bubblewrap socat) ou o Dev Container.');
  }
  if (process.platform !== 'linux') return record('PASS', 'plataforma', 'Sandbox nativo disponível.');
  const missing = ['bwrap', 'socat'].filter((bin) => spawnSync('which', [bin]).status !== 0);
  report('plataforma', 'bubblewrap e socat encontrados.', missing.map((bin) => bin + ' ausente.'), 'sudo apt-get install bubblewrap socat', 'WARN');
}

function checkTests() {
  if (SKIP_TESTS || !has('tests')) return;
  // Precisa estar ausente: com a variável definida, mesmo vazia, o node --test sai com 0 sem executar nada.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'tests/**/*.test.mjs'], { cwd: ROOT, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
  const passed = Number(/^# pass (\d+)$/m.exec(run.stdout)?.[1] ?? 0);
  if (run.status === 0 && passed > 0) return record('PASS', 'testes', 'Suítes de tests/ passaram: ' + passed + ' testes.');
  const failed = [...new Set((run.stdout.match(/^\s*not ok \d+ - .+$/gm) ?? []).map((l) => l.replace(/^\s*not ok \d+ - /, '')))];
  record('FAIL', 'testes', passed + failed.length === 0 ? 'Nenhum teste foi executado em tests/.' : 'Suítes de tests/ falharam.', failed.slice(0, 5).join(' | '));
}

for (const check of [checkSettings, checkMcp, checkContext, checkReferences, checkProject, checkPlaceholders, checkClaude, checkPlatform, checkTests]) {
  try {
    check();
  } catch (error) {
    record('FAIL', check.name, 'verificação abortou: ' + error.message);
  }
}

console.log('\n=== ANGULAR HARNESS DOCTOR (' + ROOT + ') ===\n');
for (const { status, area, message, action } of results) {
  console.log('[' + status + '] ' + area.padEnd(14) + ' ' + message);
  if (action && status !== 'PASS') console.log('       -> ' + action);
}
const count = (status) => results.filter((r) => r.status === status).length;
console.log('\nResumo: ' + count('PASS') + ' PASS | ' + count('WARN') + ' WARN | ' + count('FAIL') + ' FAIL\n');
process.exit(count('FAIL') > 0 ? 1 : 0);
