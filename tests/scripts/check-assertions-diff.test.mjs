// Gate de CI: nenhum PR verifica menos do que a base sem aprovação humana.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { git, gitProject, runNode, writeFiles } from '../helpers.mjs';

const SPEC = "it('soma', () => {\n  expect(total).toBe(42);\n  expect(items).toHaveLength(2);\n});\n";

function check(t, change, env = {}) {
  const dir = gitProject(t, { 'src/a.spec.ts': SPEC, 'e2e/a11y.spec.ts': 'new AxeBuilder({ page }).analyze();\n' });
  git(dir, 'checkout', '-qb', 'feat');
  change(dir);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'mudança');
  return runNode('scripts/check-assertions-diff.mjs', ['main', 'HEAD'], { cwd: dir, env: { ...process.env, ASSERTIONS_APPROVED: '', ...env } });
}
const replaceSpec = (content) => (dir) => writeFiles(dir, { 'src/a.spec.ts': content });

test('aprova specs novos e asserções adicionadas', (t) => {
  const run = check(t, (dir) => writeFiles(dir, { 'src/b.spec.ts': SPEC, 'src/a.spec.ts': SPEC + "it('x', () => { expect(a).toBe(1); });\n" }));
  assert.equal(run.status, 0, run.stderr);
});

test('reprova matcher enfraquecido e tautologia mesmo com a mesma contagem de expect', (t) => {
  for (const weak of ['expect(total).toBeTruthy()', 'expect(true).toBe(true)']) {
    const run = check(t, replaceSpec(SPEC.replace('expect(total).toBe(42)', weak)));
    assert.equal(run.status, 1, weak);
    assert.match(run.stderr, /src\/a\.spec\.ts/);
  }
});

test('asserções em outro arquivo não compensam as removidas', (t) => {
  const run = check(t, (dir) => writeFiles(dir, { 'src/a.spec.ts': "it('soma', () => {});\n", 'src/b.spec.ts': SPEC + SPEC }));
  assert.equal(run.status, 1);
});

test('reprova spec apagado', (t) => {
  const run = check(t, (dir) => rmSync(join(dir, 'src/a.spec.ts')));
  assert.equal(run.status, 1);
  assert.match(run.stderr, /apagado/);
});

test('aceita spec movido sem perda', (t) => {
  const run = check(t, (dir) => git(dir, 'mv', 'src/a.spec.ts', 'src/movido.spec.ts'));
  assert.equal(run.status, 0, run.stderr);
});

test('reprova spec novo com teste pulado', (t) => {
  assert.equal(check(t, (dir) => writeFiles(dir, { 'src/b.spec.ts': "it.skip('x', () => {});" })).status, 1);
});

test('waiver de axe segue a mesma regra do hook: mesma linha ou comentário acima', (t) => {
  const bypass = "new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();\n";
  assert.equal(check(t, (dir) => writeFiles(dir, { 'e2e/a11y.spec.ts': bypass })).status, 1);
  const waived = check(t, (dir) => writeFiles(dir, { 'e2e/a11y.spec.ts': '// a11y-waiver: #412\n' + bypass }));
  assert.equal(waived.status, 0, waived.stderr);
});

test('aprovação humana explícita libera, mas continua relatando', (t) => {
  const run = check(t, replaceSpec("it('soma', () => {});\n"), { ASSERTIONS_APPROVED: 'true' });
  assert.equal(run.status, 0);
  assert.match(run.stdout, /src\/a\.spec\.ts/);
});

test('base inexistente reprova em vez de passar em silêncio', (t) => {
  const dir = gitProject(t, { 'src/a.spec.ts': SPEC });
  assert.equal(runNode('scripts/check-assertions-diff.mjs', ['origin/nao-existe', 'HEAD'], { cwd: dir }).status, 1);
});

const COMPONENT = "import { Component } from '@angular/core';\n@Component({ selector: 'app-x', template: '' })\nexport class X {}\n";

test('reprova código novo e testável sem spec ao lado', async (t) => {
  const files = {
    'src/app/features/x/ui/x.ts': COMPONENT,
    'src/app/shared/x.pipe.ts': "@Pipe({ name: 'x' })\nexport class XPipe {}\n",
    'src/app/features/x/data-access/x.adapter.ts': 'export const toX = (dto: Dto) => dto;\n',
    'src/app/core/domain/tax.ts': 'export function tax(v: number) {\n  return v;\n}\n',
    'projects/loja/src/app/x.ts': COMPONENT,
  };
  for (const [file, content] of Object.entries(files)) {
    await t.test(file, (t) => {
      const run = check(t, (dir) => writeFiles(dir, { [file]: content }));
      assert.equal(run.status, 1);
      assert.ok(run.stderr.includes(file + ': código novo sem spec'), run.stderr);
      const tested = check(t, (dir) => writeFiles(dir, { [file]: content, [file.replace(/\.ts$/, '.spec.ts')]: SPEC }));
      assert.equal(tested.status, 0, tested.stderr);
    });
  }
});

test('não exige spec de código sem comportamento próprio, gerado, legado ou que já existia', async (t) => {
  const files = {
    'src/app/core/domain/invoice.ts': 'export interface Invoice {\n  id: string;\n}\n',
    'src/app/features/x/x.routes.ts': 'export const routes = [];\n',
    'src/app/app.config.ts': 'export const appConfig = {};\n',
    'src/gen/api.ts': COMPONENT,
    'src/app/legacy/x.ts': COMPONENT,
    'src/app/shared/x.ts': "// @Component({ só no comentário })\nexport const x = 1;\n",
    'e2e/pages/x.ts': COMPONENT,
  };
  for (const [file, content] of Object.entries(files)) {
    await t.test(file, (t) => {
      const run = check(t, (dir) => writeFiles(dir, { [file]: content }));
      assert.equal(run.status, 0, run.stderr);
    });
  }
  await t.test('arquivo movido', (t) => {
    const dir = gitProject(t, { 'src/app/a.ts': COMPONENT });
    git(dir, 'checkout', '-qb', 'feat');
    writeFiles(dir, { 'src/app/b/.gitkeep': '' });
    git(dir, 'mv', 'src/app/a.ts', 'src/app/b/a.ts');
    git(dir, 'commit', '-qm', 'move');
    assert.equal(runNode('scripts/check-assertions-diff.mjs', ['main', 'HEAD'], { cwd: dir }).status, 0);
  });
});

test('reprova mock do próprio módulo testado', (t) => {
  const run = check(t, replaceSpec("vi.mock('./a');\n" + SPEC));
  assert.equal(run.status, 1);
  assert.match(run.stderr, /mock/);
});
