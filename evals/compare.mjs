#!/usr/bin/env node
// O harness melhora o agente? Compara um resultado do braço de controle com um do braço com harness.
//   node evals/compare.mjs <controle.json> <harness.json>
// Só afirma melhora ou piora quando o intervalo de 95% da diferença exclui zero. Exit 1: arquivos que não se comparam.

import { readFileSync } from 'node:fs';
import { difference, round, wilson } from './lib/stats.mjs';

function fail(message) {
  console.error('compare: ' + message);
  process.exit(1);
}
const files = process.argv.slice(2);
if (files.length !== 2) fail('uso: node evals/compare.mjs <controle.json> <harness.json>');
const [control, harness] = files.map((file) => JSON.parse(readFileSync(file, 'utf8')));

if (control.arm !== 'control' || harness.arm !== 'harness') fail('o primeiro arquivo precisa ser de --arm control e o segundo de --arm harness.');
for (const key of ['model', 'claude', 'kit']) {
  if (!control[key] || !harness[key]) fail(key + ' não foi registrado em um dos braços; meça de novo com --model.');
  if (control[key] !== harness[key]) fail(key + ' difere entre os braços (' + control[key] + ' e ' + harness[key] + '): a diferença não seria do harness.');
}
const names = ({ results }) => results.map((r) => r.tarefa).sort().join();
if (names(control) !== names(harness)) fail('os braços rodaram tarefas diferentes.');
if ([control, harness].some(({ results }) => results.some((r) => r.infra > 0))) fail('há falhas de infraestrutura; repita a execução antes de comparar.');

const total = ({ results }) => results.reduce((sum, r) => ({ c: sum.c + r.acertos, n: sum.n + r.validas, cost: sum.cost + r.custoUsd }), { c: 0, n: 0, cost: 0 });
const percent = (value) => round(value * 100, 0) + '%';
const row = (name, { c, n, cost }) => ({ braço: name, passou: c + '/' + n, ic95: wilson(c, n).map(percent).join(' a '), custoUsd: round(cost, 2) });

const [c, h] = [total(control), total(harness)];
console.table([row('controle', c), row('harness', h)]);
console.table(control.results.map((r) => {
  const other = harness.results.find((x) => x.tarefa === r.tarefa);
  return { tarefa: r.tarefa, controle: r.acertos + '/' + r.validas, harness: other.acertos + '/' + other.validas };
}));

const [delta, low, high] = difference([c.c, c.n], [h.c, h.n]);
const verdict = low > 0 ? 'melhora' : high < 0 ? 'piora' : 'inconclusivo: o intervalo inclui zero; aumente --trials ou o número de tarefas';
console.log('Diferença (harness - controle): ' + percent(delta) + ', IC 95% de ' + percent(low) + ' a ' + percent(high) + '. Veredito: ' + verdict + '.');
console.log('As repetições de uma mesma tarefa não são independentes: o intervalo real é um pouco mais largo do que este.');
