// Evals sem chamar o modelo: HARNESS_CLAUDE aponta para um dublê que responde o que o teste mandar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { InfraError, projectPermissions, runClaude } from '../../evals/lib/claude.mjs';
import { difference, passAll, wilson } from '../../evals/lib/stats.mjs';
import { changedFiles, loadTasks, stripHarness } from '../../evals/lib/tasks.mjs';
import { kitVersion } from '../lib/workspace.mjs';
import { runNode, tempProject, writeFiles } from '../../tests/helpers.mjs';

const RUBRIC = 'evals/rubrics/pr-explains-why.json';

/** Dublê do claude: recebe o prompt por stdin e responde com o resultado de `body` (código JS que define `reply`). */
function fakeClaude(t, body) {
  const dir = tempProject(t, {
    'claude.mjs': `import { readFileSync } from 'node:fs';\nconst prompt = readFileSync(0, 'utf8');\nlet reply;\n${body}\nconsole.log(typeof reply === 'string' ? reply : JSON.stringify(reply));\n`,
  });
  return JSON.stringify([process.execPath, join(dir, 'claude.mjs')]);
}

function call(t, body) {
  process.env.HARNESS_CLAUDE = fakeClaude(t, body);
  t.after(() => delete process.env.HARNESS_CLAUDE);
  return runClaude({ cwd: process.cwd(), prompt: 'linha 1\nlinha 2 "com aspas"' });
}

test('runClaude entrega o prompt por stdin e devolve texto, custo e turnos', (t) => {
  const reply = call(t, 'reply = { result: prompt, total_cost_usd: 0.5, num_turns: 3 };');
  assert.deepEqual(reply, { text: 'linha 1\nlinha 2 "com aspas"', costUsd: 0.5, turns: 3, exhausted: false });
});

test('erro de API ou saída sem JSON é infraestrutura; orçamento estourado é resultado do agente', async (t) => {
  await t.test('sem JSON', () => assert.throws(() => call(t, "reply = 'sandbox indisponível';"), InfraError));
  await t.test('is_error', () => assert.throws(() => call(t, "reply = { is_error: true, result: 'API Error: 529' };"), /529/));
  await t.test('orçamento', () => {
    assert.equal(call(t, "reply = { is_error: true, subtype: 'error_max_budget_usd', total_cost_usd: 1 };").exhausted, true);
  });
});

test('projectPermissions lê a lista do settings instalado', (t) => {
  const dir = tempProject(t, { '.claude/settings.json': { permissions: { allow: ['Bash(npm run verify)', 'Bash(npm run lint)'] } } });
  assert.deepEqual(projectPermissions(dir), ['--allowedTools', 'Bash(npm run verify),Bash(npm run lint)']);
});

test('modelo com metacaracteres de shell é recusado', () => {
  assert.throws(() => runClaude({ cwd: '.', prompt: '', model: 'opus & calc' }), /modelo inválido/);
});

test('estatísticas', () => {
  assert.equal(passAll(5, 5, 3), 1);
  assert.equal(passAll(2, 5, 3), 0);
  assert.equal(passAll(4, 5, 3), (4 / 5) * (3 / 4) * (2 / 3));
  assert.equal(passAll(2, 2, 3), null);
  const [low, high] = wilson(5, 5);
  assert.ok(low > 0.56 && low < 0.57 && high === 1, 'com 5/5 o limite inferior ainda é ~57%');
});

test('changedFiles vê alteração, criação e remoção', () => {
  const before = new Map([['a', '1'], ['b', '1'], ['c', '1']]);
  const after = new Map([['a', '1'], ['b', '2'], ['d', '1']]);
  assert.deepEqual(changedFiles(before, after), ['b', 'c', 'd']);
});

test('toda tarefa declara prompt, orçamento e por que o estado inicial reprova', () => {
  const tasks = loadTasks();
  assert.ok(tasks.length >= 5);
  for (const task of tasks) {
    assert.ok(task.prompt && task.maxBudgetUsd > 0, task.id);
    assert.ok(task.failsAtStart.length > 0, task.id);
  }
});

test('sem --yes, run.mjs só mostra o custo máximo', () => {
  const run = runNode('evals/run.mjs', ['--trials', '2'], { env: { ...process.env, HARNESS_CLAUDE: '["nao-existe"]' } });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /até US\$ 12\.00/);
});

test('juiz: artefato fica isolado por marca imprevisível e os rótulos de calibração não vazam', (t) => {
  const env = {
    ...process.env,
    HARNESS_CLAUDE: fakeClaude(t, `
      const [fence] = /artefato-[0-9a-f-]{36}/.exec(prompt) ?? [];
      const ok = fence && prompt.split('\\n').filter((l) => l === fence).length === 2 && !prompt.includes('calibration');
      reply = { result: 'Veredito:\\n' + JSON.stringify({ reasoning: 'x', verdict: ok ? 'pass' : 'fail' }) };`),
  };
  const dir = tempProject(t, { 'pr.md': 'Corrige cobrança dupla.' });
  const run = runNode('evals/judge.mjs', [RUBRIC, join(dir, 'pr.md')], { env });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test('juiz: falha de infraestrutura nunca vira veredito', (t) => {
  const env = { ...process.env, HARNESS_CLAUDE: fakeClaude(t, "reply = { result: 'não sei' };") };
  const dir = tempProject(t, { 'pr.md': 'x' });
  const run = runNode('evals/judge.mjs', [RUBRIC, join(dir, 'pr.md')], { env });
  assert.equal(run.status, 2);
  assert.equal(run.stdout, '');
});

test('juiz: --calibrate reprova um juiz que aprova tudo', (t) => {
  const env = { ...process.env, HARNESS_CLAUDE: fakeClaude(t, `reply = { result: '{"reasoning":"x","verdict":"pass"}' };`) };
  const run = runNode('evals/judge.mjs', [RUBRIC, '--calibrate'], { env });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /4\/10/);
});

test('braço de controle: sai a camada do agente, ficam o sandbox, as permissões e os gates do projeto', (t) => {
  const dir = tempProject(t, {
    'AGENTS.md': 'x',
    'CLAUDE.md': 'x',
    'docs/adr/0002.md': 'x',
    'tests/hooks/a.test.mjs': 'x',
    '.claude/settings.json': { permissions: { allow: ['Bash(npm run lint)'], deny: ['Read(**/.env)'] }, sandbox: { enabled: true }, hooks: { Stop: [] } },
    '.claude/rules/a.md': 'x',
    '.claude/skills/a/SKILL.md': 'x',
    '.claude/agents/a.md': 'x',
    '.claude/hooks/lib/spec-analysis.mjs': 'usado por scripts/',
    'eslint.config.mjs': 'x',
    'package.json': { scripts: { 'test:hooks': 'node --test', lint: 'eslint' } },
  });
  stripHarness(dir);
  for (const gone of ['AGENTS.md', 'CLAUDE.md', 'docs', 'tests', '.claude/rules', '.claude/skills', '.claude/agents']) assert.equal(existsSync(join(dir, gone)), false, gone);
  for (const stays of ['eslint.config.mjs', '.claude/hooks/lib/spec-analysis.mjs']) assert.ok(existsSync(join(dir, stays)), stays);
  const settings = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8'));
  assert.equal(settings.hooks, undefined);
  assert.equal(settings.sandbox.enabled, true);
  assert.deepEqual(settings.permissions.deny, ['Read(**/.env)']);
  const { scripts } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  assert.doesNotMatch(scripts['test:hooks'], /--test/, 'sem tests/, o verify do controle não pode falhar por causa do harness');
  assert.equal(scripts.lint, 'eslint');
});

test('diferença entre braços: intervalo de Newcombe', () => {
  // Exemplo publicado por Newcombe (1998), método 10: 56/70 contra 48/80.
  const [delta, low, high] = difference([48, 80], [56, 70]);
  assert.ok(Math.abs(delta - 0.2) < 1e-9);
  assert.ok(Math.abs(low - 0.0524) < 5e-4 && Math.abs(high - 0.3339) < 5e-4, low + ' ' + high);
});

const result = (arm, passes, extra = {}) => ({
  arm, model: 'm', claude: '2.1.332', kit: '1.0.0', trials: 5,
  results: [{ tarefa: 'a', acertos: passes, validas: 5, custoUsd: 1, infra: 0 }],
  ...extra,
});

test('compare.mjs só afirma ganho quando o intervalo exclui zero', (t) => {
  const run = (control, harness) => {
    const dir = tempProject(t, { 'c.json': control, 'h.json': harness });
    return runNode('evals/compare.mjs', [join(dir, 'c.json'), join(dir, 'h.json')]);
  };
  assert.match(run(result('control', 0), result('harness', 5)).stdout, /melhora/);
  assert.match(run(result('control', 3), result('harness', 4)).stdout, /inconclusivo/);
  assert.match(run(result('control', 5), result('harness', 0)).stdout, /piora/);
  assert.equal(run(result('harness', 3), result('harness', 4)).status, 1, 'os dois arquivos são do mesmo braço');
  assert.equal(run(result('control', 3), result('harness', 4, { model: 'outro' })).status, 1, 'modelos diferentes');
  const anonymous = run(result('control', 3, { model: null }), result('harness', 4, { model: null }));
  assert.equal(anonymous.status, 1, 'sem o modelo registrado não dá para saber se foi o mesmo');
  assert.match(anonymous.stderr, /model/);
  const infra = result('harness', 4);
  infra.results[0].infra = 1;
  assert.equal(run(result('control', 3), infra).status, 1, 'falha de infraestrutura');
});

test('run.mjs recusa braço desconhecido', () => {
  assert.equal(runNode('evals/run.mjs', ['--arm', 'outro']).status, 1);
});

test('medir de verdade exige --model: o modelo padrão muda sem aviso', () => {
  const run = runNode('evals/run.mjs', ['--yes'], { env: { ...process.env, HARNESS_CLAUDE: '["nao-existe"]' } });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /--model/);
});

test('a versão registrada muda com o conteúdo do kit, não com o que é local', (t) => {
  const dir = tempProject(t, { 'kit/VERSION': '1.2.3\n', 'AGENTS.md': 'a\nb\n', '.claude/settings.json': '{}' });
  const before = kitVersion(dir);
  assert.match(before, /^1\.2\.3\+[0-9a-f]{12}$/);
  writeFiles(dir, {
    'AGENTS.md': 'a\r\nb\r\n',
    '.claude/settings.local.json': '{}',
    '.claude/plans/x.md': 'x',
    'evals/results/x.json': '{}',
    'evals/summaries/x.json': '{}',
    'node_modules/x/a.js': 'x',
    '.git/HEAD': 'x',
  });
  assert.equal(kitVersion(dir), before);
  writeFiles(dir, { '.claude/rules/nova.md': 'x' });
  assert.notEqual(kitVersion(dir), before);
});
