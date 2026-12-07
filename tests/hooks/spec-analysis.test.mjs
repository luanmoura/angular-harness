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
  'laço sobre lista vazia': body('  for (const item of []) {\n' + BOTH + '\n  }'),
  'while (false)': body('  while (false) {\n' + BOTH + '\n  }'),
  'for com condição falsa': body('  for (let i = 0; false; i++) {\n' + BOTH + '\n  }'),
  'callback de lista vazia': body('  [].forEach(() => {\n' + BOTH + '\n  });'),
  'função declarada e nunca chamada': body('  function verifica() {\n' + BOTH + '\n  }'),
  'função com tipo de retorno nunca chamada': body('  async function verifica(a: string): Promise<void> {\n' + BOTH + '\n  }'),
  'arrow function nunca chamada': body('  const verifica = () => {\n' + BOTH + '\n  };'),
  'função que só chama a si mesma': body('  const verifica = (n: number) => {\n' + BOTH + '\n    verifica(n - 1);\n  };'),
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
  'laço sobre itens': body('  for (const item of items) {\n' + BOTH + '\n  }'),
  'função auxiliar chamada': body('  const verifica = () => {\n' + BOTH + '\n  };\n  verifica();'),
  'função auxiliar passada como referência': body('  function verifica() {\n' + BOTH + '\n  }\n  items.forEach(verifica);'),
  'função auxiliar exportada': [BEFORE, 'export function verifica() {\n' + BOTH + '\n}\n'],
  'resultado guardado em variável': body('  const total = (1 + 2);\n' + BOTH),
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

test('acusa mock do próprio módulo testado', async (t) => {
  const after = (line) => line + '\n' + BEFORE;
  for (const line of ["vi.mock('./cart');", 'vi.mock("./cart.ts", () => ({}));', "vi.mock(import('./cart'), () => ({}));", "jest.mock('./cart');", "vi.doMock('./cart');"]) {
    await t.test(line, () => assert.match(weakenings(BEFORE, after(line), 'src/app/cart.spec.ts').join(), /mock/));
  }
  for (const line of ["vi.mock('./api');", "vi.mock('../cart');", "vi.mock('./cart', { spy: true });", "// vi.mock('./cart');"]) {
    await t.test(line, () => assert.deepEqual(weakenings(BEFORE, after(line), 'src/app/cart.spec.ts'), []));
  }
  await t.test('spec com sufixo', () => assert.notDeepEqual(weakenings(BEFORE, after("vi.mock('./cart');"), 'cart.characterization.spec.ts'), []));
  await t.test('mock que já existia', () => assert.deepEqual(weakenings(after("vi.mock('./cart');"), after("vi.mock('./cart');"), 'cart.spec.ts'), []));
});
