// typecheck: precisa checar cada projeto real. `tsc --noEmit` no tsconfig raiz do Angular (files: []) não checa nada.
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
const solution = '/* comentário do Angular CLI */\n{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.spec.json" }], }';

test('checa cada referência do tsconfig raiz com ngc (tipos e templates)', (t) => {
  const r = run(t, { 'tsconfig.json': solution, 'tsconfig.app.json': '{}', 'tsconfig.spec.json': '{}', [NGC]: tool('ngc', 'nada') });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ngc -p tsconfig\.app\.json --noEmit/);
  assert.match(r.stdout, /ngc -p tsconfig\.spec\.json --noEmit/);
});

test('reprova se qualquer projeto reprovar', (t) => {
  const r = run(t, { 'tsconfig.json': solution, 'tsconfig.app.json': '{}', 'tsconfig.spec.json': '{}', [NGC]: tool('ngc', 'spec') });
  assert.equal(r.status, 1);
});

test('encontra projetos sem references, inclusive em monorepo, e o e2e com tsc', (t) => {
  const r = run(t, {
    'tsconfig.json': '{}',
    'tsconfig.app.json': '{}',
    'projects/ui/tsconfig.lib.json': '{}',
    'e2e/tsconfig.json': '{}',
    [NGC]: tool('ngc', 'nada'),
    [TSC]: tool('tsc', 'nada'),
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ngc -p tsconfig\.app\.json/);
  assert.match(r.stdout, /ngc -p projects\/ui\/tsconfig\.lib\.json/);
  assert.match(r.stdout, /tsc -p e2e\/tsconfig\.json/);
});

test('nenhum projeto encontrado é erro, nunca sucesso silencioso', (t) => {
  const r = run(t, { 'tsconfig.json': '{ "files": [] }', [NGC]: tool('ngc', 'nada') });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /nenhum projeto/i);
});

test('compilador ausente é erro', (t) => {
  const r = run(t, { 'tsconfig.json': solution, 'tsconfig.app.json': '{}', 'tsconfig.spec.json': '{}' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /npm ci/);
});
