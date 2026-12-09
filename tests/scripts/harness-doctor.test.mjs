// O doctor precisa ficar vermelho quando um controle é desligado, não só quando um arquivo some.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sandboxHides } from '../../scripts/lib/project.mjs';
import { REPO_ROOT, runNode, tempProject, writeFiles } from '../helpers.mjs';

// --skip-tests evita recursão: o doctor roda esta suíte.
function doctor(t, mutate = () => {}, flags = ['--skip-tests'], env = {}) {
  const dir = tempProject(t);
  const items = ['.claude', '.mcp.json', 'AGENTS.md', 'CLAUDE.md', 'docs', 'scripts', 'tests', '.github', '.devcontainer', '.husky', '.gitignore', 'config'];
  for (const item of items) {
    // config/ só existe no kit; num app, os workflows já estão em .github/.
    if (item !== 'config' || existsSync(join(REPO_ROOT, item))) cpSync(join(REPO_ROOT, item), join(dir, item), { recursive: true });
  }
  rmSync(join(dir, '.claude/settings.local.json'), { force: true });
  mutate(dir);
  return runNode('scripts/harness-doctor.mjs', flags, { cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...env } });
}

const editSettings = (change) => (dir) => {
  const file = join(dir, '.claude/settings.json');
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  change(settings);
  writeFileSync(file, JSON.stringify(settings));
};
const append = (file, text) => (dir) => writeFileSync(join(dir, file), readFileSync(join(dir, file), 'utf8') + text);

test('kit íntegro não tem FAIL', (t) => {
  const run = doctor(t);
  assert.equal(run.status, 0, run.stdout);
});

test('cada controle desligado vira FAIL', async (t) => {
  const cases = {
    'hooks removidos do settings': [editSettings((s) => delete s.hooks), /hooks/],
    'guard sem PowerShell': [editSettings((s) => (s.hooks.PreToolUse[0].matcher = 'Edit|Write|Bash')), /PowerShell/],
    'guard sem MCP': [editSettings((s) => s.hooks.PreToolUse.splice(1, 1)), /guard-pretool.*MCP/],
    'guard de MCP com matcher que não casa': [editSettings((s) => (s.hooks.PreToolUse[1].matcher = 'mcp__')), /guard-pretool.*MCP/],
    'guard de MCP que não bloqueia ao falhar': [editSettings((s) => delete s.hooks.PreToolUse[1].hooks[0].onFailure), /onFailure/],
    'Stop hook removido': [editSettings((s) => delete s.hooks.Stop), /stop-verify/],
    'deny de segredos removido': [editSettings((s) => (s.permissions.deny = [])), /\.env/],
    'sandbox desligado': [editSettings((s) => (s.sandbox.enabled = false)), /sandbox/],
    'sandbox opcional': [editSettings((s) => (s.sandbox.failIfUnavailable = false)), /failIfUnavailable/],
    'script de hook apagado': [(dir) => rmSync(join(dir, '.claude/hooks/lint-file.mjs')), /lint-file/],
    'settings com JSON inválido': [append('.claude/settings.json', ','), /JSON/],
    'revisor sem hook somente-leitura': [
      (dir) => {
        const file = join(dir, '.claude/agents/pr-reviewer.md');
        writeFileSync(file, readFileSync(file, 'utf8').replace('readonly-git.mjs', 'outro.mjs'));
      },
      /pr-reviewer/,
    ],
    'revisor cujo hook não bloqueia ao falhar': [
      (dir) => {
        const file = join(dir, '.claude/agents/pr-reviewer.md');
        writeFileSync(file, readFileSync(file, 'utf8').replace(/ *onFailure: block\r?\n/, ''));
      },
      /pr-reviewer.*onFailure/,
    ],
    'guard que não bloqueia ao falhar': [editSettings((s) => delete s.hooks.PreToolUse[0].hooks[0].onFailure), /onFailure/],
    'credencial pessoal legível': [editSettings((s) => (s.permissions.deny = s.permissions.deny.filter((r) => r !== 'Read(~/.npmrc)'))), /npmrc/],
    'rule com globs:': [
      (dir) => writeFileSync(join(dir, '.claude/rules/x.md'), '---\nglobs: "**/*.ts"\n---\nx'),
      /globs/,
    ],
    'link quebrado na documentação': [append('CLAUDE.md', '\nVer `docs/nao-existe.md`.\n'), /nao-existe/],
  };
  for (const [name, [mutate, pattern]] of Object.entries(cases)) {
    await t.test(name, () => {
      const run = doctor(t, mutate);
      assert.equal(run.status, 1, run.stdout);
      const failures = run.stdout.split('\n').filter((l) => l.startsWith('[FAIL]')).join('\n');
      assert.match(failures, pattern);
    });
  }
});

test('executa de verdade as suítes de tests/', async (t) => {
  const only = (content) => (dir) => {
    rmSync(join(dir, 'tests'), { recursive: true });
    writeFiles(dir, { 'tests/hooks/x.test.mjs': content, 'tests/scripts/leia-me.txt': '' });
  };
  const suite = (assertion) => "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('sonda', () => " + assertion + ');\n';
  const cases = {
    'teste vermelho': [only(suite('assert.equal(1, 2)')), /\[FAIL\] testes/],
    'nenhum teste executado': [(dir) => rmSync(join(dir, 'tests'), { recursive: true }) ?? writeFiles(dir, { 'tests/hooks/x.txt': '' }), /\[FAIL\] testes/],
    'teste verde': [only(suite('assert.equal(1, 1)')), /\[PASS\] testes .*\b1\b/],
  };
  for (const [name, [mutate, expected]] of Object.entries(cases)) {
    await t.test(name, () => assert.match(doctor(t, mutate, []).stdout, expected));
  }
});

test('settings.local.json que afrouxa o sandbox vira aviso visível', (t) => {
  const run = doctor(t, (dir) => writeFileSync(join(dir, '.claude/settings.local.json'), '{"sandbox":{"failIfUnavailable":false}}'));
  assert.match(run.stdout, /\[WARN\].*settings\.local/);
});

test('projeto sem os scripts citados no AGENTS.md é FAIL', (t) => {
  const run = doctor(t, (dir) => writeFileSync(join(dir, 'package.json'), '{"scripts":{"verify":"x"}}'));
  assert.equal(run.status, 1);
  assert.match(run.stdout, /\[FAIL\].*verify:fast/);
});

test('versão do Claude Code: avisa quando é antiga demais para os hooks', async (t) => {
  const check = (body) => {
    const fake = tempProject(t, { 'claude.mjs': body });
    return doctor(t, undefined, undefined, { HARNESS_CLAUDE: JSON.stringify([process.execPath, join(fake, 'claude.mjs')]) }).stdout;
  };
  await t.test('antiga', () => assert.match(check("console.log('2.1.285 (Claude Code)')"), /\[WARN\] claude code .*2\.1\.285.*2\.1\.314/));
  await t.test('exatamente a mínima', () => assert.match(check("console.log('2.1.314 (Claude Code)')"), /\[PASS\] claude code/));
  await t.test('compara números, não texto', () => assert.match(check("console.log('2.10.0 (Claude Code)')"), /\[PASS\] claude code/));
  await t.test('ausente não reprova', () => assert.match(check('process.exit(1)'), /\[WARN\] claude code .*não encontrado/));
});

test('sandboxHides: vale a regra mais específica que cobre o caminho', () => {
  const rules = { denyRead: ['~/'], allowRead: ['.', '~/.nvm'] };
  const hides = (path, fs = rules) => sandboxHides(path, fs, { home: '/home/ana', root: '/home/ana/app' });
  assert.equal(hides('/usr/bin/node'), false);
  assert.equal(hides('/home/ana/.nvm/versions/node/v24/bin/node'), false);
  assert.equal(hides('/home/ana/.nvmx/node'), true);
  assert.equal(hides('/home/ana/n/bin/node'), true);
  assert.equal(hides('/home/ana/app/src/a.ts'), false);
  assert.equal(hides('/home/ana/.nvm/x', { denyRead: ['~/', '~/.nvm/x'], allowRead: ['~/.nvm'] }), true);
  assert.equal(hides('/home/ana/x', {}), false);
});

test('documento do projeto com caminho antigo é aviso; instrução do agente continua FAIL', (t) => {
  const run = doctor(t, (dir) => writeFiles(dir, { 'docs/plans/2025-plano.md': 'Criamos `scripts/nao-existe-mais.js`.\n' }));
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /\[WARN\] referências .*2025-plano\.md.*nao-existe-mais/);
});

/** Um app mínimo: sem config/ nem kit/, para o doctor fazer as checagens de projeto. */
const project = (t, files) => doctor(t, (dir) => {
  rmSync(join(dir, 'config'), { recursive: true, force: true });
  const pkg = { scripts: {} };
  writeFiles(dir, { 'package.json': pkg, ...files });
});

test('budgets que não barram nada viram aviso', async (t) => {
  const angular = (...budgets) => ({ projects: { loja: { projectType: 'application', architect: { build: { configurations: { production: { budgets } } } } } } });
  const initial = (maximumError) => ({ type: 'initial', maximumError });
  const cases = [
    ['5MB', angular(initial('5MB')), true],
    ['2000kb', angular(initial('2000kb')), true],
    ['só warning', angular({ type: 'initial', maximumWarning: '300kb' }), true],
    ['sem budget do bundle inicial', angular({ type: 'anyComponentStyle', maximumError: '8kb' }), true],
    ['estilo de componente de 4 MB', angular(initial('500kb'), { type: 'anyComponentStyle', maximumError: '4MB' }), true],
    ['1MB, o padrão do CLI', angular(initial('1MB')), false],
    ['500kb', angular(initial('500kb'), { type: 'anyComponentStyle', maximumError: '8kb' }), false],
  ];
  for (const [name, workspace, warns] of cases) {
    await t.test(name, (t) => {
      const { stdout } = project(t, { 'angular.json': workspace });
      assert.match(stdout, warns ? /\[WARN\] budgets .*loja/ : /\[PASS\] budgets/);
    });
  }
});

test('tsconfig: opção desligada de propósito não é descrita como ausente', async (t) => {
  const strict = { strict: true, noUncheckedIndexedAccess: true };
  const ng = { strictTemplates: true, strictStandalone: true, extendedDiagnostics: { defaultCategory: 'error' } };
  const tsconfig = (ts, angular = ng) => ({ 'tsconfig.json': { compilerOptions: ts, angularCompilerOptions: angular } });
  await t.test('desligada', (t) => {
    const out = project(t, tsconfig({ ...strict, noUncheckedIndexedAccess: false }, { ...ng, strictStandalone: false })).stdout;
    assert.match(out, /\[WARN\] tsconfig .*noUncheckedIndexedAccess desligado/);
    assert.match(out, /strictStandalone desligado/);
    assert.doesNotMatch(out, /\[WARN\] tsconfig .*ausente/);
  });
  await t.test('ausente', (t) => {
    const out = project(t, tsconfig({ strict: true }, { strictTemplates: true, extendedDiagnostics: { defaultCategory: 'error' } })).stdout;
    assert.match(out, /noUncheckedIndexedAccess ausente/);
    assert.match(out, /strictStandalone ausente/);
  });
  await t.test('ligadas', (t) => assert.match(project(t, tsconfig(strict)).stdout, /\[PASS\] tsconfig/));
});

test('camadas: avisa quando nenhuma pasta de features declarada existe', async (t) => {
  const page = { 'src/app/pages/home/home.ts': '' };
  await t.test('código em pages/ sem declarar', (t) => assert.match(project(t, page).stdout, /\[WARN\] camadas .*src\/app\/features/));
  await t.test('declarado', (t) => assert.match(project(t, { ...page, 'harness.config.json': { features: ['pages'] } }).stdout, /\[PASS\] camadas/));
  await t.test('workspace com projects/', (t) => assert.match(project(t, { 'projects/web/src/app/features/a/a.ts': '' }).stdout, /\[PASS\] camadas/));
});

test('harness.config.json inválido é FAIL com o motivo', (t) => {
  const run = project(t, { 'harness.config.json': { feature: ['pages'] } });
  assert.match(run.stdout, /\[FAIL\].*chave desconhecida feature/);
});
