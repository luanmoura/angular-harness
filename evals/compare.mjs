#!/usr/bin/env node
// Does the harness improve the agent? Compares one result from the control arm with one from the harness arm.
//   node evals/compare.mjs <control.json> <harness.json>
// Claims an improvement or a regression only when the 95% interval of the difference excludes zero. Exit 1: files that do not compare.

import { readFileSync } from 'node:fs';
import { difference, round, wilson } from './lib/stats.mjs';

function fail(message) {
  console.error('compare: ' + message);
  process.exit(1);
}
const files = process.argv.slice(2);
if (files.length !== 2) fail('usage: node evals/compare.mjs <control.json> <harness.json>');
const [control, harness] = files.map((file) => JSON.parse(readFileSync(file, 'utf8')));

if (control.arm !== 'control' || harness.arm !== 'harness') fail('the first file must come from --arm control and the second from --arm harness.');
for (const key of ['model', 'claude', 'kit']) {
  if (!control[key] || !harness[key]) fail(key + ' was not recorded in one of the arms; measure again with --model.');
  if (control[key] !== harness[key]) fail(key + ' differs between the arms (' + control[key] + ' and ' + harness[key] + '): the difference would not come from the harness.');
}
if ([control, harness].some(({ results }) => results.some((r) => r.task === undefined))) fail('a result comes from an older version of evals/run.mjs; measure again.');
const names = ({ results }) => results.map((r) => r.task).sort().join();
if (names(control) !== names(harness)) fail('the arms ran different tasks.');
if ([control, harness].some(({ results }) => results.some((r) => r.infra > 0))) fail('there are infrastructure failures; repeat the run before comparing.');

const total = ({ results }) => results.reduce((sum, r) => ({ c: sum.c + r.passes, n: sum.n + r.valid, cost: sum.cost + r.costUsd }), { c: 0, n: 0, cost: 0 });
const percent = (value) => round(value * 100, 0) + '%';
const row = (name, { c, n, cost }) => ({ arm: name, passed: c + '/' + n, ci95: wilson(c, n).map(percent).join(' to '), costUsd: round(cost, 2) });

const [c, h] = [total(control), total(harness)];
console.table([row('control', c), row('harness', h)]);
console.table(control.results.map((r) => {
  const other = harness.results.find((x) => x.task === r.task);
  return { task: r.task, control: r.passes + '/' + r.valid, harness: other.passes + '/' + other.valid };
}));

const [delta, low, high] = difference([c.c, c.n], [h.c, h.n]);
const verdict = low > 0 ? 'improvement' : high < 0 ? 'regression' : 'inconclusive: the interval includes zero; raise --trials or the number of tasks';
console.log('Difference (harness - control): ' + percent(delta) + ', 95% CI from ' + percent(low) + ' to ' + percent(high) + '. Verdict: ' + verdict + '.');
console.log('Trials of the same task are not independent: the real interval is a bit wider than this one.');
