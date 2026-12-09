// Atualização: uma versão nova do kit chega ao que o projeto não mexeu, e nunca por cima do que ele personalizou.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, tempProject, writeFiles } from '../../tests/helpers.mjs';

const KIT_ITEMS = ['.mcp.json', '.claude', '.github', '.husky', '.devcontainer', 'docs', 'e2e', 'scripts', 'tests', 'config', 'kit'];
const HOOK = '.claude/hooks/lib/policy.mjs';
const MANIFEST = '.claude/harness-manifest.json';

const read = (dir, file) => readFileSync(join(dir, file), 'utf8');
const json = (dir, file) => JSON.parse(read(dir, file));
const append = (dir, file, text) => writeFileSync(join(dir, file), read(dir, file) + text);
const install = (kit, dir, ...flags) => spawnSync(process.execPath, [join(kit, 'kit/install.mjs'), dir, ...flags], { encoding: 'utf8' });

/** App com o kit atual instalado, e uma cópia do kit para receber as mudanças da "versão 2". */
function installed(t, overrides = {}) {
  const app = tempProject(t);
  cpSync(join(REPO_ROOT, 'fixtures/app'), app, { recursive: true, filter: (src) => !/node_modules|dist|\.angular/.test(src) });
  writeFiles(app, overrides);
  const first = install(REPO_ROOT, app, '--apply');
  const kit = tempProject(t);
  for (const item of KIT_ITEMS) cpSync(join(REPO_ROOT, item), join(kit, item), { recursive: true });
  return { app, kit, first };
}

test('correção do kit chega a arquivo que o projeto não mexeu', (t) => {
  const { app, kit } = installed(t);
  append(kit, HOOK, '// correção de segurança\n');
  writeFileSync(join(kit, 'kit/VERSION'), '99.0.0\n');

  const plan = install(kit, app);
  assert.match(plan.stdout, /ATUALIZAR +\.claude\/hooks\/lib\/policy\.mjs/);
  assert.doesNotMatch(read(app, HOOK), /correção de segurança/, 'sem --apply não escreve');

  const run = install(kit, app, '--apply');
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /99\.0\.0/);
  assert.match(read(app, HOOK), /correção de segurança/);
  assert.equal(json(app, MANIFEST).version, '99.0.0');
  assert.match(install(kit, app).stdout, /Nada a fazer/);
});

test('arquivo personalizado que não mudou no kit fica como está, sem virar conflito', (t) => {
  const { app, kit } = installed(t);
  append(app, '.github/CODEOWNERS', '# times reais\n');
  append(kit, HOOK, '// v2\n');
  const run = install(kit, app, '--apply');
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /MANTIDO +\.github\/CODEOWNERS/);
  assert.match(read(app, '.github/CODEOWNERS'), /times reais/);
});

test('arquivo que mudou dos dois lados é conflito e não é tocado', (t) => {
  const { app, kit } = installed(t);
  append(app, HOOK, '// local\n');
  append(kit, HOOK, '// v2\n');
  const run = install(kit, app, '--apply');
  assert.equal(run.status, 2);
  assert.match(run.stdout, /CONFLITO +\.claude\/hooks\/lib\/policy\.mjs/);
  assert.match(read(app, HOOK), /local/);
  assert.doesNotMatch(read(app, HOOK), /v2/);
  assert.doesNotMatch(run.stdout, /Nada a fazer/);
});

test('conflito continua aparecendo até ser mesclado ou aceito', (t) => {
  const { app, kit } = installed(t);
  append(app, HOOK, '// local\n');
  append(kit, HOOK, '// v2\n');
  install(kit, app, '--apply');
  assert.equal(install(kit, app, '--apply').status, 2, 'rodar de novo não pode esconder uma correção pendente');

  const accepted = install(kit, app, '--apply', '--accept-conflicts');
  assert.equal(accepted.status, 0, accepted.stdout);
  assert.match(read(app, HOOK), /local/);
  assert.equal(install(kit, app).status, 0);
});

test('arquivo do kit apagado de propósito não volta', (t) => {
  const { app, kit } = installed(t);
  rmSync(join(app, '.github/workflows/agent-task.yml'));
  append(kit, 'config/github/workflows/agent-task.yml', '# v2\n');
  const run = install(kit, app, '--apply');
  assert.equal(run.status, 0, run.stdout);
  assert.equal(existsSync(join(app, '.github/workflows/agent-task.yml')), false);
  assert.match(run.stdout, /MANTIDO +\.github\/workflows\/agent-task\.yml.*removido/);
});

test('Prettier do projeto sem endOfLine: o aviso diz que o format falha em checkout CRLF', async (t) => {
  await t.test('sem endOfLine, a nota pede "auto"', () => {
    const { first } = installed(t, { '.prettierrc': '{ "singleQuote": true }\n' });
    assert.match(first.stdout, /NOTA +\.prettierrc já configura esta ferramenta.*endOfLine.*auto/);
  });
  await t.test('com endOfLine, a nota fica só no "compare"', () => {
    const { first } = installed(t, { '.prettierrc': '{ "singleQuote": true, "endOfLine": "lf" }\n' });
    assert.match(first.stdout, /NOTA +\.prettierrc já configura/);
    assert.doesNotMatch(first.stdout, /endOfLine/);
  });
});

test('atualização com baseline do ESLint: os próximos passos podam o que a versão nova deixou de apontar', async (t) => {
  const upgrade = (t, files) => {
    const { app, kit } = installed(t, files);
    append(kit, HOOK, '// v2\n');
    const run = install(kit, app, '--apply');
    assert.equal(run.status, 0, run.stdout + run.stderr);
    return run.stdout;
  };
  await t.test('com baseline', (t) => {
    const steps = upgrade(t, { 'eslint-suppressions.json': {} }).split('Próximos passos')[1] ?? '';
    assert.match(steps, /npm install.*npm run lint:prune.*npm run verify/s);
  });
  await t.test('sem baseline', (t) => assert.doesNotMatch(upgrade(t, {}), /lint:prune/));
});

test('arquivo que saiu do kit é avisado, não apagado', (t) => {
  const { app, kit } = installed(t);
  rmSync(join(kit, 'scripts/ds-metrics.mjs'));
  const run = install(kit, app, '--apply');
  assert.match(run.stdout, /NOTA +scripts\/ds-metrics\.mjs/);
  assert.ok(existsSync(join(app, 'scripts/ds-metrics.mjs')));
});

test('scripts e versões do package.json: atualiza os intocados e mantém os do projeto', (t) => {
  const { app, kit } = installed(t);
  const pkg = json(app, 'package.json');
  pkg.scripts['verify:fast'] = 'meu verify';
  writeFiles(app, { 'package.json': pkg });
  const wanted = json(kit, 'config/package.scripts.json');
  wanted.scripts.lint = 'npm run lint:novo';
  wanted.devDependencies.eslint = '10.99.0';
  wanted.devDependencies.prettier = '3.99.0';
  writeFiles(kit, { 'config/package.scripts.json': wanted });

  const run = install(kit, app, '--apply');
  assert.equal(run.status, 0, run.stdout);
  const after = json(app, 'package.json');
  assert.equal(after.scripts.lint, 'npm run lint:novo');
  assert.equal(after.devDependencies.eslint, '10.99.0');
  assert.equal(after.devDependencies.prettier, '^3.8.1', 'versão que já era do projeto');
  assert.equal(after.scripts['verify:fast'], 'meu verify');
});

test('instalação sem manifesto: diferença vira conflito e a saída não diz que está tudo certo', (t) => {
  const { app, kit } = installed(t);
  rmSync(join(app, MANIFEST));
  append(kit, HOOK, '// v2\n');
  const run = install(kit, app, '--apply');
  assert.equal(run.status, 2);
  assert.match(run.stdout, /CONFLITO +\.claude\/hooks\/lib\/policy\.mjs/);
  assert.doesNotMatch(run.stdout, /Nada a fazer/);
});

test('opção do tsconfig que muda no kit fica pendente até alguém decidir', (t) => {
  const { app, kit } = installed(t);
  const strict = json(kit, 'config/tsconfig.strict.json');
  strict.angularCompilerOptions.extendedDiagnostics.defaultCategory = 'warning';
  writeFiles(kit, { 'config/tsconfig.strict.json': strict });
  for (const attempt of [1, 2]) assert.equal(install(kit, app, '--apply').status, 2, 'execução ' + attempt);
  assert.match(read(app, 'tsconfig.json'), /"defaultCategory": "error"/);
  assert.equal(install(kit, app, '--apply', '--accept-conflicts').status, 0);
  assert.equal(install(kit, app).status, 0);
});

const TSCONFIG = `/* Comentário do time */
{
  "compilerOptions": {
    // desligado até migrar o módulo de relatórios
    "strict": false,
    "target": "ES2022", /* fim */
  },
  "files": [],
  "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.spec.json" }]
}
`;

test('tsconfig: acrescenta o que falta, mantém o que o projeto decidiu e preserva comentários', (t) => {
  const { app, first } = installed(t, { 'tsconfig.json': TSCONFIG });
  assert.equal(first.status, 2);
  assert.match(first.stdout, /CONFLITO +tsconfig\.json: compilerOptions\.strict/);
  const text = read(app, 'tsconfig.json');
  assert.match(text, /Comentário do time/);
  assert.match(text, /desligado até migrar/);
  assert.match(text, /"strict": false/);

  const check = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { readJsonc } from ${JSON.stringify(new URL('../../scripts/lib/project.mjs', import.meta.url).href)};
    console.log(JSON.stringify(readJsonc(process.argv[1])));`, join(app, 'tsconfig.json')], { encoding: 'utf8' });
  const ts = JSON.parse(check.stdout);
  assert.equal(ts.compilerOptions.noUncheckedIndexedAccess, true);
  assert.equal(ts.compilerOptions.target, 'ES2022');
  assert.equal(ts.angularCompilerOptions.strictTemplates, true);
  assert.equal(ts.angularCompilerOptions.extendedDiagnostics.defaultCategory, 'error');
  assert.equal(ts.references.length, 2);
});
