// typecheck: must check every real project. `tsc --noEmit` on the Angular root tsconfig (files: []) checks nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runNode, tempProject } from '../helpers.mjs';

const NGC = 'node_modules/@angular/compiler-cli/bundles/src/bin/ngc.js';
const TSC = 'node_modules/typescript/bin/tsc';
const tool = (name, failOn = '-') => `
const args = process.argv.slice(2).join(' ').replaceAll('\\\\', '/');
console.log('${name} ' + args);
process.exit(args.includes('${failOn}') ? 1 : 0);`;

const run = (t, files) => runNode('scripts/typecheck.mjs', [], { cwd: tempProject(t, files) });
const solution = '/* Angular CLI comment */\n{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.spec.json" }], }';

test('checks each root tsconfig reference with ngc (types and templates)', (t) => {
  const r = run(t, { 'tsconfig.json': solution, 'tsconfig.app.json': '{}', 'tsconfig.spec.json': '{}', [NGC]: tool('ngc', 'nothing') });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ngc -p tsconfig\.app\.json --noEmit/);
  assert.match(r.stdout, /ngc -p tsconfig\.spec\.json --noEmit/);
});

test('fails if any project fails', (t) => {
  const r = run(t, { 'tsconfig.json': solution, 'tsconfig.app.json': '{}', 'tsconfig.spec.json': '{}', [NGC]: tool('ngc', 'spec') });
  assert.equal(r.status, 1);
});

test('finds projects without references, monorepos included, and e2e with tsc', (t) => {
  const r = run(t, {
    'tsconfig.json': '{}',
    'tsconfig.app.json': '{}',
    'projects/ui/tsconfig.lib.json': '{}',
    'e2e/tsconfig.json': '{}',
    [NGC]: tool('ngc', 'nothing'),
    [TSC]: tool('tsc', 'nothing'),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ngc -p tsconfig\.app\.json/);
  assert.match(r.stdout, /ngc -p projects\/ui\/tsconfig\.lib\.json/);
  assert.match(r.stdout, /tsc -p e2e\/tsconfig\.json/);
});

test('no project found is an error, never a silent success', (t) => {
  const r = run(t, { 'tsconfig.json': '{ "files": [] }', [NGC]: tool('ngc', 'nothing') });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no project found/i);
});

test('a missing compiler is an error', (t) => {
  const r = run(t, { 'tsconfig.json': solution, 'tsconfig.app.json': '{}', 'tsconfig.spec.json': '{}' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /npm ci/);
});
