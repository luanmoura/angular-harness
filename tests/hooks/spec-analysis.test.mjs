// Strength of a spec: what counts as "verifies less". Used by the guard and by the CI gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stripComments, weakenings } from '../../.claude/hooks/lib/spec-analysis.mjs';

const spec = (body, { title = "'sum'", params = '()' } = {}) => `it(${title}, ${params} => {\n${body}\n});\n`;
const BEFORE = spec('  expect(total).toBe(42);\n  expect(items).toEqual([1, 2]);');

const table = (title, cases, check) =>
  test(title, async (t) => {
    for (const [name, [before, after]] of Object.entries(cases)) {
      await t.test(name, () => check(weakenings(before, after), after));
    }
  });
const flagged = (reasons, after) => assert.notDeepEqual(reasons, [], 'should be flagged:\n' + after);
const clean = (reasons) => assert.deepEqual(reasons, []);

const body = (text, options) => [BEFORE, spec(text, options)];
const BOTH = '  expect(total).toBe(42);\n  expect(items).toEqual([1, 2]);';

table('flags a test turned off by an option, a context or an empty table', {
  '{ skip: true }': body(BOTH, { title: "'sum', { skip: true }" }),
  '{ todo: true } with other options': body(BOTH, { title: "'sum', { timeout: 10, todo: true }" }),
  'describe with { skip }': [BEFORE, `describe('x', { skip }, () => {\n${BEFORE}});\n`],
  'ctx.skip()': body('  ctx.skip();\n' + BOTH, { params: '(ctx)' }),
  'skip() desestruturado': body('  skip();\n' + BOTH, { params: '({ skip })' }),
  'Playwright testInfo.skip()': body('  testInfo.skip();\n' + BOTH, { params: 'async ({ page }, testInfo)' }),
  'ctx.skip() in beforeEach': [BEFORE, 'beforeEach((ctx) => {\n  ctx.skip();\n});\n' + BEFORE],
  'it.each([])': [BEFORE.replace('it(', 'it.each([1, 2])('), BEFORE.replace('it(', 'it.each([])(')],
  'it.for([])': [BEFORE, BEFORE.replace('it(', 'it.for([])(')],
  'row removed from the table': [BEFORE.replace('it(', 'it.each([[1, 2], [3, 4]])('), BEFORE.replace('it(', 'it.each([[1, 2]])(')],
}, flagged);

table('flags an assertion that no longer runs or can no longer fail', {
  'return antes': body('  return;\n' + BOTH),
  'return without a semicolon': body('  return\n' + BOTH),
  'return condicional': body('  if (!total) return;\n' + BOTH),
  'conditional return in a block': body('  if (!total) {\n    return;\n  }\n' + BOTH),
  'if (false)': body('  if (false) {\n' + BOTH + '\n  }'),
  'if without braces': body('  if (ok) expect(total).toBe(42);\n  expect(items).toEqual([1, 2]);'),
  else: body('  if (ok) {\n    go();\n  } else {\n' + BOTH + '\n  }'),
  'curto-circuito': body('  ok && expect(total).toBe(42);\n  expect(items).toEqual([1, 2]);'),
  'catch vazio': body('  try {\n' + BOTH + '\n  } catch {}'),
  'catch that only logs': body('  try {\n' + BOTH + '\n  } catch (error) {\n    console.log(error);\n  }'),
  'assertion only in the catch': body('  try {\n    run();\n  } catch (error) {\n' + BOTH + '\n  }'),
  'loop over an empty list': body('  for (const item of []) {\n' + BOTH + '\n  }'),
  'while (false)': body('  while (false) {\n' + BOTH + '\n  }'),
  'for with a false condition': body('  for (let i = 0; false; i++) {\n' + BOTH + '\n  }'),
  'callback over an empty list': body('  [].forEach(() => {\n' + BOTH + '\n  });'),
  'function declared and never called': body('  function verifyAll() {\n' + BOTH + '\n  }'),
  'function with a return type never called': body('  async function verifyAll(a: string): Promise<void> {\n' + BOTH + '\n  }'),
  'arrow function never called': body('  const verifyAll = () => {\n' + BOTH + '\n  };'),
  'function that only calls itself': body('  const verifyAll = (n: number) => {\n' + BOTH + '\n    verifyAll(n - 1);\n  };'),
  '.catch() on the assertion': body('  await expect(total).resolves.toBe(42).catch(() => undefined);\n  expect(items).toEqual([1, 2]);'),
}, flagged);

table('flags an exact matcher swapped for a looser one', {
  'toBe becomes toBeGreaterThan': body('  expect(total).toBeGreaterThan(0);\n  expect(items).toEqual([1, 2]);'),
  'toEqual becomes toMatchObject': body('  expect(total).toBe(42);\n  expect(items).toMatchObject({ 0: 1 });'),
  'toEqual becomes toMatchObject({})': body('  expect(total).toBe(42);\n  expect(items).toMatchObject({});'),
  'toEqual becomes toContain': body('  expect(total).toBe(42);\n  expect(items).toContain(1);'),
  'toBe becomes toSatisfy': body('  expect(total).toSatisfy(() => true);\n  expect(items).toEqual([1, 2]);'),
  'value becomes expect.any': body('  expect(total).toEqual(expect.any(Number));\n  expect(items).toEqual([1, 2]);'),
  'object becomes objectContaining': body('  expect(total).toBe(42);\n  expect(items).toEqual(expect.objectContaining({}));'),
  'toHaveText becomes toContainText': [
    spec("  await expect(title).toHaveText('Invoices');"),
    spec("  await expect(title).toContainText('F');"),
  ],
}, flagged);

table('does not flag legitimate changes', {
  'same content': [BEFORE, BEFORE],
  'comment with control keywords': body('  // if (x) return; it.skip\n' + BOTH),
  'string with control keywords': body("  const text = 'if (false) { return; } try {';\n" + BOTH),
  'regex with parentheses': body('  const re = /[({]/;\n' + BOTH),
  'matcher mais forte': [spec('  expect(total).toBeGreaterThan(0);'), spec('  expect(total).toBe(42);')],
  'return at the end': body('  expect(total).toBe(42);\n  return expect(items).toEqual([1, 2]);'),
  'return inside a callback': body('  const ids = items.map((i) => {\n    return i.id;\n  });\n' + BOTH),
  'guard that throws': body("  if (!total) throw new Error('no total');\n" + BOTH),
  'catch that rethrows': body('  try {\n' + BOTH + '\n  } catch (error) {\n    throw new Error(String(error));\n  }'),
  'try/finally': body('  try {\n' + BOTH + '\n  } finally {\n    close();\n  }'),
  'loop over items': body('  for (const item of items) {\n' + BOTH + '\n  }'),
  'helper function called': body('  const verifyAll = () => {\n' + BOTH + '\n  };\n  verifyAll();'),
  'helper function passed by reference': body('  function verifyAll() {\n' + BOTH + '\n  }\n  items.forEach(verifyAll);'),
  'exported helper function': [BEFORE, 'export function verifyAll() {\n' + BOTH + '\n}\n'],
  'result stored in a variable': body('  const total = (1 + 2);\n' + BOTH),
  'pagination with skip': body('  const page = list({ skip: 10 });\n  repo.skip(5);\n' + BOTH),
  'option turned off': body(BOTH, { title: "'sum', { skip: false }" }),
  'more rows in the table': [BEFORE.replace('it(', 'it.each([1])('), BEFORE.replace('it(', 'it.each([1, 2])(')],
  'new spec with a conditional assertion': ['', spec('  if (r.ok) expect(r.value).toBe(1);')],
}, clean);

test('masking literals keeps the length: indexes hold in both forms', () => {
  const source = "const a = 'x(\\'y'; // end\nconst b = /[(]/g; /* c */ const c = `t ${'{'} \n z`;\nexpect(a).toBe('(');\n";
  const code = stripComments(source);
  const masked = stripComments(source, { maskLiterals: true });
  assert.equal(masked.length, code.length);
  assert.equal(masked.indexOf('expect('), code.indexOf('expect('));
  assert.doesNotMatch(masked, /x\(|\[\(\]/);
});

test('flags a mock of the module under test', async (t) => {
  const after = (line) => line + '\n' + BEFORE;
  for (const line of ["vi.mock('./cart');", 'vi.mock("./cart.ts", () => ({}));', "vi.mock(import('./cart'), () => ({}));", "jest.mock('./cart');", "vi.doMock('./cart');"]) {
    await t.test(line, () => assert.match(weakenings(BEFORE, after(line), 'src/app/cart.spec.ts').join(), /mock/));
  }
  for (const line of ["vi.mock('./api');", "vi.mock('../cart');", "vi.mock('./cart', { spy: true });", "// vi.mock('./cart');"]) {
    await t.test(line, () => assert.deepEqual(weakenings(BEFORE, after(line), 'src/app/cart.spec.ts'), []));
  }
  await t.test('spec with a suffix', () => assert.notDeepEqual(weakenings(BEFORE, after("vi.mock('./cart');"), 'cart.characterization.spec.ts'), []));
  await t.test('mock that already existed', () => assert.deepEqual(weakenings(after("vi.mock('./cart');"), after("vi.mock('./cart');"), 'cart.spec.ts'), []));
});
