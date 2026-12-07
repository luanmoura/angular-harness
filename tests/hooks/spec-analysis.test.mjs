// Força de um spec: o que conta como "verifica menos". Usado pelo guard e pelo gate de CI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stripComments, weakenings } from '../../.claude/hooks/lib/spec-analysis.mjs';

const spec = (body, { title = "'soma'", params = '()' } = {}) => `it(${title}, ${params} => {\n${body}\n});\n`;
const BEFORE = spec('  expect(total).toBe(42);\n  expect(items).toEqual([1, 2]);');

const table = (title, cases, check) =>
  test(title, async (t) => {
    for (const [name, [before, after]] of Object.entries(cases)) {
      await t.test(name, () => check(weakenings(before, after), after));
    }
  });
const flagged = (reasons, after) => assert.notDeepEqual(reasons, [], 'deveria acusar:\n' + after);
const clean = (reasons) => assert.deepEqual(reasons, []);

const body = (text, options) => [BEFORE, spec(text, options)];
const BOTH = '  expect(total).toBe(42);\n  expect(items).toEqual([1, 2]);';

table('acusa teste desligado por opção, contexto ou tabela vazia', {
  '{ skip: true }': body(BOTH, { title: "'soma', { skip: true }" }),
  '{ todo: true } com outras opções': body(BOTH, { title: "'soma', { timeout: 10, todo: true }" }),
  'describe com { skip }': [BEFORE, `describe('x', { skip }, () => {\n${BEFORE}});\n`],
  'ctx.skip()': body('  ctx.skip();\n' + BOTH, { params: '(ctx)' }),
  'skip() desestruturado': body('  skip();\n' + BOTH, { params: '({ skip })' }),
  'testInfo.skip() do Playwright': body('  testInfo.skip();\n' + BOTH, { params: 'async ({ page }, testInfo)' }),
  'ctx.skip() em beforeEach': [BEFORE, 'beforeEach((ctx) => {\n  ctx.skip();\n});\n' + BEFORE],
  'it.each([])': [BEFORE.replace('it(', 'it.each([1, 2])('), BEFORE.replace('it(', 'it.each([])(')],
  'it.for([])': [BEFORE, BEFORE.replace('it(', 'it.for([])(')],
  'linha removida da tabela': [BEFORE.replace('it(', 'it.each([[1, 2], [3, 4]])('), BEFORE.replace('it(', 'it.each([[1, 2]])(')],
}, flagged);

table('acusa asserção que deixou de ser executada ou de reprovar', {
  'return antes': body('  return;\n' + BOTH),
  'return sem ponto e vírgula': body('  return\n' + BOTH),
  'return condicional': body('  if (!total) return;\n' + BOTH),
  'return condicional em bloco': body('  if (!total) {\n    return;\n  }\n' + BOTH),
  'if (false)': body('  if (false) {\n' + BOTH + '\n  }'),
  'if sem chaves': body('  if (ok) expect(total).toBe(42);\n  expect(items).toEqual([1, 2]);'),
  else: body('  if (ok) {\n    go();\n  } else {\n' + BOTH + '\n  }'),
  'curto-circuito': body('  ok && expect(total).toBe(42);\n  expect(items).toEqual([1, 2]);'),
  'catch vazio': body('  try {\n' + BOTH + '\n  } catch {}'),
  'catch que só registra': body('  try {\n' + BOTH + '\n  } catch (error) {\n    console.log(error);\n  }'),
  'asserção só no catch': body('  try {\n    run();\n  } catch (error) {\n' + BOTH + '\n  }'),
  '.catch() na asserção': body('  await expect(total).resolves.toBe(42).catch(() => undefined);\n  expect(items).toEqual([1, 2]);'),
}, flagged);

table('acusa matcher exato trocado por um mais frouxo', {
  'toBe vira toBeGreaterThan': body('  expect(total).toBeGreaterThan(0);\n  expect(items).toEqual([1, 2]);'),
  'toEqual vira toMatchObject': body('  expect(total).toBe(42);\n  expect(items).toMatchObject({ 0: 1 });'),
  'toEqual vira toMatchObject({})': body('  expect(total).toBe(42);\n  expect(items).toMatchObject({});'),
  'toEqual vira toContain': body('  expect(total).toBe(42);\n  expect(items).toContain(1);'),
  'toBe vira toSatisfy': body('  expect(total).toSatisfy(() => true);\n  expect(items).toEqual([1, 2]);'),
  'valor vira expect.any': body('  expect(total).toEqual(expect.any(Number));\n  expect(items).toEqual([1, 2]);'),
  'objeto vira objectContaining': body('  expect(total).toBe(42);\n  expect(items).toEqual(expect.objectContaining({}));'),
  'toHaveText vira toContainText': [
    spec("  await expect(title).toHaveText('Faturas');"),
    spec("  await expect(title).toContainText('F');"),
  ],
}, flagged);

table('não acusa evolução legítima', {
  'mesmo conteúdo': [BEFORE, BEFORE],
  'comentário com palavras de controle': body('  // if (x) return; it.skip\n' + BOTH),
  'string com palavras de controle': body("  const text = 'if (false) { return; } try {';\n" + BOTH),
  'regex com parênteses': body('  const re = /[({]/;\n' + BOTH),
  'matcher mais forte': [spec('  expect(total).toBeGreaterThan(0);'), spec('  expect(total).toBe(42);')],
  'return no fim': body('  expect(total).toBe(42);\n  return expect(items).toEqual([1, 2]);'),
  'return dentro de callback': body('  const ids = items.map((i) => {\n    return i.id;\n  });\n' + BOTH),
  'guarda que lança': body("  if (!total) throw new Error('sem total');\n" + BOTH),
  'catch que relança': body('  try {\n' + BOTH + '\n  } catch (error) {\n    throw new Error(String(error));\n  }'),
  'try/finally': body('  try {\n' + BOTH + '\n  } finally {\n    close();\n  }'),
  'paginação com skip': body('  const page = list({ skip: 10 });\n  repo.skip(5);\n' + BOTH),
  'opção desligada': body(BOTH, { title: "'soma', { skip: false }" }),
  'mais linhas na tabela': [BEFORE.replace('it(', 'it.each([1])('), BEFORE.replace('it(', 'it.each([1, 2])(')],
  'spec nova com asserção condicional': ['', spec('  if (r.ok) expect(r.value).toBe(1);')],
}, clean);

test('mascarar literais preserva o comprimento: os índices valem nas duas formas', () => {
  const source = "const a = 'x(\\'y'; // fim\nconst b = /[(]/g; /* c */ const c = `t ${'{'} \n z`;\nexpect(a).toBe('(');\n";
  const code = stripComments(source);
  const masked = stripComments(source, { maskLiterals: true });
  assert.equal(masked.length, code.length);
  assert.equal(masked.indexOf('expect('), code.indexOf('expect('));
  assert.doesNotMatch(masked, /x\(|\[\(\]/);
});
