// What the project declares in harness.config.json, and how the tools find its tsconfig files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { harnessConfig, tokenPattern, typedProjects } from '../../scripts/lib/project.mjs';
import { tempProject } from '../helpers.mjs';

test('harness.config.json: without the file the defaults apply; what the project declares replaces only that key', (t) => {
  const defaults = harnessConfig(tempProject(t));
  assert.deepEqual(defaults.features, ['features']);
  assert.ok(defaults.tokens.color.includes('color-text-*'));
  assert.deepEqual(defaults.rawColors, []);

  const own = harnessConfig(tempProject(t, { 'harness.config.json': { features: ['pages'], tokens: { space: ['sp-*'] } } }));
  assert.deepEqual(own.features, ['pages']);
  assert.deepEqual(own.tokens.space, ['sp-*']);
  assert.deepEqual(own.tokens.color, defaults.tokens.color);
});

test('harness.config.json: a typo does not become silently ignored configuration', async (t) => {
  const cases = {
    'unknown key': [{ feature: ['pages'] }, /feature/],
    'unknown token family': [{ tokens: { spacing: ['sp-*'] } }, /tokens\.spacing/],
    'text instead of a list': [{ features: 'pages' }, /features/],
    'token that allows any value': [{ tokens: { color: ['*'] } }, /tokens\.color/],
    'token with a regular expression': [{ tokens: { color: ['(.*)'] } }, /tokens\.color/],
    'raw color allowed in the whole project': [{ rawColors: ['src/'] }, /rawColors/],
  };
  for (const [name, [config, pattern]] of Object.entries(cases)) {
    await t.test(name, (t) => assert.throws(() => harnessConfig(tempProject(t, { 'harness.config.json': config })), pattern));
  }
  await t.test('invalid JSON', (t) => assert.throws(() => harnessConfig(tempProject(t, { 'harness.config.json': '{' })), /harness\.config\.json/));
});

test('tokenPattern: the wildcard runs to the end of the name, and an empty list matches nothing', () => {
  const matches = (names, token) => new RegExp('^' + tokenPattern(names) + '$').test(token);
  assert.ok(matches(['sp-*', 'text'], 'sp-2') && matches(['sp-*', 'text'], 'text'));
  assert.ok(!matches(['sp-*', 'text'], 'space-2') && !matches(['sp-*', 'text'], 'text-muted'));
  assert.ok(!new RegExp('--' + tokenPattern([])).test('1px solid var(--line)'));
});

test('typedProjects: a root tsconfig without references would leave the specs without the Vitest types', async (t) => {
  const files = { 'tsconfig.app.json': '{}', 'tsconfig.spec.json': '{}' };
  await t.test('current CLI layout: projectService already finds each project', (t) => {
    const dir = tempProject(t, { ...files, 'tsconfig.json': '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }' });
    assert.equal(typedProjects(dir), null);
  });
  await t.test('old layout: app and spec before the root, which takes whatever is left', (t) => {
    const dir = tempProject(t, { ...files, 'tsconfig.json': '{ "compilerOptions": {} }', 'projects/ui/tsconfig.lib.json': '{}' });
    assert.deepEqual(typedProjects(dir), ['tsconfig.app.json', 'tsconfig.spec.json', 'projects/ui/tsconfig.lib.json', 'tsconfig.json']);
  });
  await t.test('nothing but the root: nothing to choose', (t) => {
    assert.equal(typedProjects(tempProject(t, { 'tsconfig.json': '{}' })), null);
  });
});
