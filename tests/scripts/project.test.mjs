// O que o projeto declara em harness.config.json, e como as ferramentas descobrem os tsconfig dele.
import test from 'node:test';
import assert from 'node:assert/strict';
import { harnessConfig, tokenPattern, typedProjects } from '../../scripts/lib/project.mjs';
import { tempProject } from '../helpers.mjs';

test('harness.config.json: sem arquivo valem os padrões; o que o projeto declara substitui só aquela chave', (t) => {
  const defaults = harnessConfig(tempProject(t));
  assert.deepEqual(defaults.features, ['features']);
  assert.ok(defaults.tokens.color.includes('color-text-*'));
  assert.deepEqual(defaults.rawColors, []);

  const own = harnessConfig(tempProject(t, { 'harness.config.json': { features: ['pages'], tokens: { space: ['sp-*'] } } }));
  assert.deepEqual(own.features, ['pages']);
  assert.deepEqual(own.tokens.space, ['sp-*']);
  assert.deepEqual(own.tokens.color, defaults.tokens.color);
});

test('harness.config.json: erro de digitação não vira configuração ignorada em silêncio', async (t) => {
  const cases = {
    'chave desconhecida': [{ feature: ['pages'] }, /feature/],
    'família de token desconhecida': [{ tokens: { spacing: ['sp-*'] } }, /tokens\.spacing/],
    'texto no lugar de lista': [{ features: 'pages' }, /features/],
    'token que libera qualquer valor': [{ tokens: { color: ['*'] } }, /tokens\.color/],
    'token com expressão regular': [{ tokens: { color: ['(.*)'] } }, /tokens\.color/],
    'cor crua liberada no projeto inteiro': [{ rawColors: ['src/'] }, /rawColors/],
  };
  for (const [name, [config, pattern]] of Object.entries(cases)) {
    await t.test(name, (t) => assert.throws(() => harnessConfig(tempProject(t, { 'harness.config.json': config })), pattern));
  }
  await t.test('JSON inválido', (t) => assert.throws(() => harnessConfig(tempProject(t, { 'harness.config.json': '{' })), /harness\.config\.json/));
});

test('tokenPattern: o curinga vai até o fim do nome, e lista vazia não casa com nada', () => {
  const matches = (names, token) => new RegExp('^' + tokenPattern(names) + '$').test(token);
  assert.ok(matches(['sp-*', 'text'], 'sp-2') && matches(['sp-*', 'text'], 'text'));
  assert.ok(!matches(['sp-*', 'text'], 'space-2') && !matches(['sp-*', 'text'], 'text-muted'));
  assert.ok(!new RegExp('--' + tokenPattern([])).test('1px solid var(--line)'));
});

test('typedProjects: tsconfig raiz sem references deixaria os specs sem os tipos do Vitest', async (t) => {
  const files = { 'tsconfig.app.json': '{}', 'tsconfig.spec.json': '{}' };
  await t.test('formato atual do CLI: o projectService já encontra cada projeto', (t) => {
    const dir = tempProject(t, { ...files, 'tsconfig.json': '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }' });
    assert.equal(typedProjects(dir), null);
  });
  await t.test('formato antigo: app e spec antes da raiz, que pega o que sobrar', (t) => {
    const dir = tempProject(t, { ...files, 'tsconfig.json': '{ "compilerOptions": {} }', 'projects/ui/tsconfig.lib.json': '{}' });
    assert.deepEqual(typedProjects(dir), ['tsconfig.app.json', 'tsconfig.spec.json', 'projects/ui/tsconfig.lib.json', 'tsconfig.json']);
  });
  await t.test('nada além da raiz: não há o que escolher', (t) => {
    assert.equal(typedProjects(tempProject(t, { 'tsconfig.json': '{}' })), null);
  });
});
