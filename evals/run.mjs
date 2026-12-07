#!/usr/bin/env node
// Mede o harness: o agente resolve tarefas no app de referência com as instruções, rules, skills e hooks reais do kit.
//   node evals/run.mjs --validate                 prova que as tarefas são justas; não chama o modelo e não custa nada
//   node evals/run.mjs --trials 5 --model <modelo> --yes   roda de verdade e gasta créditos; sem --yes só mostra o custo máximo
//   opções: --label <nome>  --task <id>  --model <modelo>  --arm harness|control
// --arm control roda as mesmas tarefas sem instruções, rules, skills, subagentes e hooks. Compare os dois com evals/compare.mjs.
// O detalhe vai para evals/results (fora do Git) e o resumo, para evals/summaries: versione-o, é a evidência do que o kit entrega.
// HARNESS_WORKSPACE=<pasta> reaproveita o node_modules do corretor entre execuções.
// Exit 0: concluído. Exit 1: tarefa inválida ou erro de uso. Exit 2: houve falha de infraestrutura; não compare os números.

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { KIT, kitVersion } from '../kit/lib/workspace.mjs';
import { claudeVersion } from '../scripts/lib/project.mjs';
import { InfraError, projectPermissions, runClaude } from './lib/claude.mjs';
import { passAll, round, wilson } from './lib/stats.mjs';
import { changedFiles, grade, loadTasks, overlay, prepare, snapshot } from './lib/tasks.mjs';

const { values: opts } = parseArgs({
  options: {
    validate: { type: 'boolean', default: false },
    yes: { type: 'boolean', default: false },
    trials: { type: 'string', default: '5' },
    label: { type: 'string', default: 'run' },
    task: { type: 'string' },
    model: { type: 'string' },
    arm: { type: 'string', default: 'harness' },
  },
});
const trials = Number(opts.trials);
if (!Number.isInteger(trials) || trials < 1 || !/^[\w.-]+$/.test(opts.label)) {
  console.error('evals: --trials precisa ser inteiro positivo e --label só aceita letras, números, ponto e hífen.');
  process.exit(1);
}

if (!['harness', 'control'].includes(opts.arm)) {
  console.error('evals: --arm aceita harness ou control.');
  process.exit(1);
}

if (opts.yes && !opts.validate && !opts.model) {
  console.error('evals: informe --model. O modelo padrão muda sem aviso, e sem ele registrado os braços não se comparam.');
  process.exit(1);
}

const tasks = loadTasks(opts.task);
const maxCost = tasks.reduce((sum, task) => sum + task.maxBudgetUsd, 0) * trials;
if (!opts.validate && !opts.yes) {
  console.log(tasks.length + ' tarefa(s) x ' + trials + ' execuções: até US$ ' + maxCost.toFixed(2) + '. Repita com --yes para rodar.');
  process.exit(0);
}

const temp = mkdtempSync(join(tmpdir(), 'harness-evals-'));
const grader = process.env.HARNESS_WORKSPACE ?? join(temp, 'corretor');
process.on('exit', () => rmSync(temp, { recursive: true, force: true, maxRetries: 5 }));

/** Uma tarefa só mede algo se o estado inicial reprova exatamente pelos motivos declarados e a solução de referência passa. */
function validate() {
  let invalid = 0;
  for (const task of tasks) {
    const atStart = Object.keys(grade(task, temp, [], grader)).sort();
    const declared = [...task.failsAtStart, ...(task.mustChange ?? []).map((file) => 'muda ' + file)].sort();

    prepare(task, grader);
    const before = snapshot(grader);
    overlay(task, 'solution', grader);
    const changed = changedFiles(before, snapshot(grader));
    const solved = grade(task, join(task.dir, 'solution'), changed, grader);

    const problems = Object.entries(solved).map(([name, detail]) => 'a solução de referência reprova em "' + name + '":\n' + detail);
    if (atStart.join() !== declared.join()) {
      problems.unshift('o estado inicial reprova em [' + atStart.join(', ') + '], mas a tarefa declara [' + declared.join(', ') + ']');
    }
    console.log((problems.length > 0 ? 'INVÁLIDA ' : 'OK       ') + task.id);
    for (const problem of problems) console.log('  - ' + problem.replaceAll('\n', '\n    '));
    if (problems.length > 0) invalid++;
  }
  return invalid === 0 ? 0 : 1;
}

function runTrial(task, index) {
  const dir = join(temp, task.id + '-' + index);
  try {
    prepare(task, dir, opts.arm);
    // O agente, o revisor e os hooks contam com um repositório que tem a branch main.
    const git = (...args) => {
      const run = spawnSync('git', ['-c', 'user.name=eval', '-c', 'user.email=eval@example.invalid', ...args], { cwd: dir, encoding: 'utf8' });
      if (run.status !== 0) throw new InfraError('git ' + args[0] + ': ' + (run.stderr || run.error?.message || '').trim());
    };
    git('init', '-q', '-b', 'main');
    git('add', '-A');
    git('commit', '-qm', 'base', '--no-gpg-sign', '--no-verify');
    git('switch', '-qc', 'tarefa');

    const before = snapshot(dir);
    const reply = runClaude({
      cwd: dir,
      prompt: task.prompt,
      model: opts.model,
      args: ['--permission-mode', 'acceptEdits', '--max-budget-usd', String(task.maxBudgetUsd), '--strict-mcp-config', ...projectPermissions(dir)],
    });
    const changed = changedFiles(before, snapshot(dir));
    const failed = grade(task, dir, changed, grader);
    return { passed: Object.keys(failed).length === 0, changed, failed, ...reply };
  } catch (error) {
    if (error instanceof InfraError) return { infra: error.message };
    throw error;
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

function summarize(task, runs) {
  const valid = runs.filter((run) => !run.infra);
  const passed = valid.filter((run) => run.passed).length;
  const cost = valid.reduce((sum, run) => sum + run.costUsd, 0);
  const failedChecks = {};
  for (const name of valid.flatMap((run) => Object.keys(run.failed))) failedChecks[name] = (failedChecks[name] ?? 0) + 1;
  return {
    tarefa: task.id,
    passou: passed + '/' + valid.length,
    acertos: passed,
    validas: valid.length,
    ic95: wilson(passed, valid.length).map((value) => round(value, 2)).join(' a '),
    'pass^3': round(passAll(passed, valid.length, 3)),
    custoUsd: round(cost, 4),
    custoPorAcertoUsd: passed > 0 ? round(cost / passed, 4) : null,
    infra: runs.length - valid.length,
    failedChecks,
    runs,
  };
}

function measure() {
  const kit = kitVersion(); // antes de rodar: uma edição no kit durante a medição não muda o que foi registrado
  const results = tasks.map((task) => {
    const runs = [];
    for (let i = 1; i <= trials; i++) {
      const run = runTrial(task, i);
      runs.push(run);
      const outcome = run.infra ? 'INFRA: ' + run.infra : run.passed ? 'passou' : 'reprovou em ' + Object.keys(run.failed).join(', ');
      console.log(task.id + ' ' + i + '/' + trials + ': ' + outcome);
    }
    return summarize(task, runs);
  });

  const out = join(KIT, 'evals/results');
  mkdirSync(out, { recursive: true });
  const date = new Date().toISOString();
  const file = join(out, date.replace(/[:.]/g, '-') + '-' + opts.arm + '-' + opts.label + '.json');
  const header = { date, label: opts.label, arm: opts.arm, model: opts.model, claude: claudeVersion(), kit, trials };
  writeFileSync(file, JSON.stringify({ ...header, results }, null, 2));
  const summary = join(KIT, 'evals/summaries', basename(file));
  mkdirSync(join(KIT, 'evals/summaries'), { recursive: true });
  writeFileSync(summary, JSON.stringify({ ...header, results: results.map(({ runs: _runs, ...row }) => row) }, null, 2) + '\n');
  console.table(results.map(({ failedChecks: _checks, runs: _runs, acertos: _passed, validas: _valid, ...row }) => row));
  console.log('Detalhes em ' + file + '\nResumo em ' + summary);
  if (results.every((result) => result.infra === 0)) return 0;
  console.error('Houve falhas de infraestrutura (fora da conta de acertos). Corrija a causa e repita antes de comparar.');
  return 2;
}

process.exitCode = opts.validate ? validate() : measure();
