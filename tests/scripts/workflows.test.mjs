// Invariantes de segurança dos workflows, verificados como texto (o kit não tem parser de YAML).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../helpers.mjs';

const workflows = ['.github/workflows', 'config/github/workflows']
  .filter((dir) => existsSync(join(REPO_ROOT, dir)))
  .flatMap((dir) => readdirSync(join(REPO_ROOT, dir)).filter((f) => /\.ya?ml$/.test(f)).map((f) => dir + '/' + f))
  .map((file) => ({ file, text: readFileSync(join(REPO_ROOT, file), 'utf8').replaceAll('\r\n', '\n') }));

/** Corpo de cada `run:` (linha única ou bloco). */
function runBlocks(text) {
  const blocks = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const start = /^(\s*)(?:- )?run:\s*(.*)$/.exec(lines[i]);
    if (!start) continue;
    let body = start[2];
    while (lines[i + 1] !== undefined && (lines[i + 1].trim() === '' || lines[i + 1].search(/\S/) > start[1].length)) {
      if (/^\s*[\w-]+:/.test(lines[i + 1]) && !/^[|>]/.test(start[2])) break;
      body += '\n' + lines[++i];
    }
    blocks.push(body);
  }
  return blocks;
}

const job = (text, name) => new RegExp('^  ' + name + ':\\n((?:(?:    .*)?\\n)*)', 'm').exec(text)?.[1] ?? '';

for (const { file, text } of workflows) {
  test(file, async (t) => {
    await t.test('actions fixadas por SHA', () => {
      const unpinned = [...text.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]).filter((u) => !u.startsWith('./') && !/@[0-9a-f]{40}$/.test(u));
      assert.deepEqual(unpinned, []);
    });
    await t.test('sem pull_request_target e com permissões mínimas no topo', () => {
      assert.doesNotMatch(text, /^\s*pull_request_target:/m);
      assert.match(text, /^permissions:(?: \{\}|\n  contents: read)$/m);
    });
    await t.test('nenhuma expressão ${{ }} dentro de run (injeção de script)', () => {
      const blocks = runBlocks(text);
      assert.ok(blocks.length > 0);
      assert.deepEqual(blocks.filter((b) => b.includes('${{')), []);
    });
    await t.test('checkout não deixa credencial no disco', () => {
      const checkouts = text.split(/uses:\s*actions\/checkout@/).slice(1);
      for (const step of checkouts) assert.match(step.split(/\n\s*- /)[0], /persist-credentials: false/);
    });
  });
}

const agentTask = workflows.find((w) => w.file.endsWith('/agent-task.yml'));
test('agent-task: quem executa o agente não escreve no GitHub, quem escreve não executa o patch', { skip: !agentTask }, () => {
  const agent = job(agentTask.text, 'agent');
  const publish = job(agentTask.text, 'publish');
  assert.match(agent, /ANTHROPIC_API_KEY/);
  assert.match(agent, /permissions:\n      contents: read\n/);
  assert.doesNotMatch(agent, /: write|github\.token|GITHUB_TOKEN|cache: npm/);
  // Pasta nunca aberta de forma interativa não é confiada, e o CLI ignora o permissions.allow do projeto.
  assert.match(agent, /permissions\.allow[\s\S]*--allowedTools/);
  // As dependências já estão instaladas: o registro do npm só serviria para baixar código ou publicar dados.
  assert.match(agent, /--settings '\{"sandbox":\{"network":\{"deniedDomains":\["registry\.npmjs\.org"\]\}\}\}'/);
  assert.match(publish, /contents: write/);
  assert.match(publish, /check-agent-patch\.mjs/);
  assert.doesNotMatch(publish, /ANTHROPIC_API_KEY|npm (?:ci|install|run)|npx /);
});

test('agent-task: o patch sai fora do sandbox sem usar a config do Git que o agente podia alterar', { skip: !agentTask }, () => {
  const agent = job(agentTask.text, 'agent');
  // fsmonitor, filtro clean e diff externo plantados em .git/config ou .gitattributes rodariam aqui, fora do sandbox.
  assert.match(agent, /cp -a \.git "\$RUNNER_TEMP\/git"[\s\S]*claude --print/, 'cópia do .git antes do agente');
  const exported = runBlocks(agent).find((b) => b.includes('agent.patch')) ?? '';
  assert.match(exported, /export GIT_DIR="\$RUNNER_TEMP\/git" GIT_WORK_TREE="\$PWD" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=\/dev\/null\n/);
  const commands = exported.split('\n').map((l) => l.trim()).filter((l) => /^git\b/.test(l));
  assert.ok(commands.length >= 2);
  for (const command of commands) assert.match(command, /^git -c core\.fsmonitor=false /);
  assert.match(exported, /diff --cached --binary --no-ext-diff --no-textconv HEAD/);
  assert.ok(exported.indexOf('export GIT_DIR') < exported.indexOf('git '), 'o ambiente vem antes do primeiro git');
});

const assertions = workflows.find((w) => w.file.endsWith('/assertions.yml'));
test('assertions: a aprovação vale só para o commit em que a label foi aplicada, por outra pessoa', { skip: !assertions }, () => {
  const approved = /ASSERTIONS_APPROVED: >-\n((?: {12}.*\n)+)/.exec(assertions.text)?.[1].replace(/\s+/g, ' ') ?? '';
  // Olhar as labels presentes no PR manteria a aprovação depois de um push novo.
  assert.doesNotMatch(assertions.text, /labels\.\*\.name/);
  assert.match(approved, /github\.event\.action == 'labeled' && github\.event\.label\.name == 'assertions-approved'/);
  assert.match(approved, /github\.event\.sender\.type == 'User'/);
  assert.match(approved, /github\.event\.sender\.login != github\.event\.pull_request\.user\.login/);
  // Um job pulado conta como sucesso no check obrigatório: a condição precisa ficar nos passos.
  assert.doesNotMatch(job(assertions.text, 'assertions'), /^    if:/m);
});

test('todo workflow com check obrigatório responde à merge queue', async (t) => {
  for (const { file, text } of workflows.filter((w) => /\/(?:ci|assertions)\.yml$/.test(w.file))) {
    await t.test(file, () => assert.match(text, /^  merge_group:/m));
  }
});
