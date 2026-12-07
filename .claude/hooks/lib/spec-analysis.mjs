// Mede a força de um spec para detectar reward hacking. Usado pelo guard-pretool e pelo gate de CI.
// É heurística textual, por arquivo. Não vê: um valor esperado trocado por outro errado, nem uma asserção enfraquecida
// compensada por outra nova no mesmo arquivo. Isso cabe à revisão e ao mutation testing.

const WEAK_MATCHERS = new Set(['', 'toBeTruthy', 'toBeFalsy', 'toBeDefined', 'toHaveBeenCalled', 'toBeCalled', 'toMatchSnapshot', 'toMatchInlineSnapshot']);
const WEAK_NEGATED = new Set(['toBeNull', 'toBeUndefined', 'toBeNaN', 'toThrow', 'toThrowError', 'toBe', 'toEqual']);
/** Aceitam muitos valores: valem como asserção, mas não no lugar de uma exata. */
const LOOSE_MATCHERS = new Set([
  'toBeGreaterThan', 'toBeGreaterThanOrEqual', 'toBeLessThan', 'toBeLessThanOrEqual', 'toMatchObject', 'toContain', 'toContainEqual',
  'toContainText', 'toBeInstanceOf', 'toBeTypeOf', 'toSatisfy', 'toBeOneOf',
]);
const LOOSE_EXPECTED = /\bexpect\.(?:any|anything|objectContaining|arrayContaining|stringContaining|stringMatching|schemaMatching)\b/;
const EMPTY_EXPECTED = /^(?:|''|""|``|\{\s*\}|\[\s*\])$/;
const DISABLED = /\b(?:xit|xtest|xdescribe|fit|fdescribe)\s*\(|\b(?:it|test|describe|suite)(?:\.\w+)*\.(?:skip|only|todo|skipIf|runIf|fails|fail|fixme)\b/g;
const TEST_CALL = /\b(?:it|test|describe|suite|beforeEach|beforeAll)((?:\.\w+)*)\s*\(/g;
const LITERAL = /^(?:true|false|null|undefined|-?\d+(?:\.\d+)?|'[^']*'|"[^"]*"|`[^`$]*`|\[\s*\]|\{\s*\})$/;
const WAIVER = /a11y-waiver:\s*#\d+/;

/**
 * Remove comentários preservando strings, templates, regex e quebras de linha.
 * maskLiterals: troca o conteúdo desses literais por espaços, sem mudar o comprimento, para buscar só em código.
 */
export function stripComments(source, { maskLiterals = false } = {}) {
  const literal = (text) => (maskLiterals ? text[0] + text.slice(1, -1).replace(/[^\n]/g, ' ') + text.slice(1).slice(-1) : text);
  let out = '';
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    const two = source.slice(i, i + 2);
    if (two === '//') {
      while (i < source.length && source[i] !== '\n') i++;
    } else if (two === '/*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += source.slice(i, stop).replace(/[^\n]/g, '') || ' ';
      i = stop;
    } else if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < source.length && source[j] !== c && (c === '`' || source[j] !== '\n')) j += source[j] === '\\' ? 2 : 1;
      out += literal(source.slice(i, j + 1));
      i = j + 1;
    } else if (c === '/' && /(?:^|[(,=:[!&|?{};>\n]|\breturn)\s*$/.test(out.slice(-40))) {
      const regex = /^\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/.exec(source.slice(i));
      out += regex ? literal(regex[0]) : c;
      i += regex ? regex[0].length : 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

// ---------------------------------------------------------------- estrutura, sempre sobre o código com literais mascarados

/** Índice do primeiro fechamento (ou de `stop`, no nível zero) a partir de `from`. */
function scan(masked, from, stop = '') {
  let depth = 0;
  for (let i = from; i < masked.length; i++) {
    const c = masked[i];
    if (depth === 0 && c === stop) return i;
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c) && --depth < 0) return i;
  }
  return masked.length;
}

/** Itens separados por vírgula a partir do índice logo após a abertura, e o índice do fechamento. */
function items(masked, start) {
  const end = scan(masked, start);
  const list = [];
  for (let from = start; from < end; ) {
    const comma = scan(masked, from, ',');
    const text = masked.slice(from, comma);
    if (text.trim()) list.push(text.trim());
    from = comma + 1;
  }
  return { list, end };
}

/** Corpo de um if/else: bloco ou instrução única. */
function bodyAt(masked, from) {
  const start = from + /^\s*/.exec(masked.slice(from))[0].length;
  const end = masked[start] === '{' ? scan(masked, start + 1) : scan(masked, start, ';');
  return [start, Math.min(end + 1, masked.length)];
}

/** O bloco "{ ... }" tem um return que não está dentro de outro bloco. */
const returnsAtTop = (block) => [...block.matchAll(/\breturn\b/g)].some(({ index }) => balanced(block.slice(1, index)));
const balanced = (text) => [...text].reduce((depth, c) => depth + ('([{'.includes(c) ? 1 : ')]}'.includes(c) ? -1 : 0), 0) === 0;

const FUNCTION = /(?<![.\w])(export\s+(?:default\s+)?)?(?:async\s+)?(?:function\s*\*?\s*(\w+)\s*(?:<[^(]*>)?\(|(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*(?:async\b\s*)?(?:function\b[^(]*\(|\(|(?=\w+\s*=>)))/g;

/** Corpos de funções declaradas no spec e nunca citadas fora delas mesmas. */
function* uncalledFunctions(masked) {
  for (const match of masked.matchAll(FUNCTION)) {
    const name = match[2] ?? match[3];
    if (match[1]) continue;
    const from = match.index + match[0].length;
    const params = match[0].endsWith('(') ? scan(masked, from) + 1 : from;
    const arrow = match[3] && !/\bfunction\b/.test(match[0]);
    const opening = (arrow ? /^[^;\n]*?=>/ : /^(?:\s*:[^{;]*)?(?=\s*\{)/).exec(masked.slice(params));
    if (!opening) continue;
    const [start, end] = bodyAt(masked, params + opening[0].length);
    const others = masked.slice(0, match.index) + ' ' + masked.slice(end);
    if (!new RegExp('(?<![\\w$])' + name + '(?![\\w$])').test(others)) yield [start, end];
  }
}

/**
 * Trechos em que um expect() pode não executar ou não reprovar: condição, laço que nunca entra, função que ninguém chama,
 * depois de return, catch e try que engole o erro.
 */
function unreliableRegions(masked) {
  const regions = [...uncalledFunctions(masked)];
  const restOfBlock = (from) => regions.push([from, scan(masked, from)]);
  const branch = (from) => {
    const [start, end] = bodyAt(masked, from);
    regions.push([start, end]);
    if (masked[start] === '{' && returnsAtTop(masked.slice(start, end))) restOfBlock(end);
    return end;
  };

  for (const match of masked.matchAll(/(?<![.\w])if\s*\(/g)) {
    const end = branch(scan(masked, match.index + match[0].length) + 1);
    const otherwise = /^\s*else\b(?!\s*if\b)/.exec(masked.slice(end));
    if (otherwise) branch(end + otherwise[0].length);
  }
  for (const match of masked.matchAll(/(?<![.\w])(?:while|for(?:\s+await)?)\s*\(/g)) {
    const start = match.index + match[0].length;
    const end = scan(masked, start);
    if (/^\s*false\s*$|\bof\s*\[\s*\]\s*$|;\s*false\s*;/.test(masked.slice(start, end))) regions.push(bodyAt(masked, end + 1));
  }
  for (const match of masked.matchAll(/(?<![\w)\]]\s*)\[\s*\]\s*\.\s*\w+\s*\(/g)) restOfBlock(match.index + match[0].length);
  for (const match of masked.matchAll(/(?<![.\w])return\b/g)) {
    const after = match.index + match[0].length;
    const end = /^[ \t]*\r?\n/.test(masked.slice(after)) ? after : scan(masked, after, ';');
    restOfBlock(masked[end] === ';' ? end + 1 : end);
  }
  for (const match of masked.matchAll(/(?<![.\w])try\s*\{/g)) {
    const start = match.index + match[0].length;
    const end = scan(masked, start);
    const handler = /^\s*catch\s*(?:\([^)]*\)\s*)?\{/.exec(masked.slice(end + 1));
    if (!handler) continue;
    const catchStart = end + 1 + handler[0].length;
    const catchEnd = scan(masked, catchStart);
    regions.push([catchStart, catchEnd]);
    if (!/\bthrow\b|\bfail\s*\(/.test(masked.slice(catchStart, catchEnd))) regions.push([start, end]);
  }
  return regions;
}

/** Quantos testes as opções ou o contexto desligam nesta chamada: { skip: true }, (ctx) => ctx.skip(), ({ skip }) => skip(). */
function disabledByCall(args) {
  let count = 0;
  for (const arg of args) {
    if (arg.startsWith('{')) {
      for (const option of items(arg, 1).list) {
        const found = /^(?:skip|todo|only|fails)\b\s*(?::\s*([\s\S]+))?$/.exec(option);
        if (found && found[1]?.trim() !== 'false') count++;
      }
      continue;
    }
    const callback = /^(?:async\b\s*)?(?:function\b[^(]*)?(?:\(|(?=\w+\s*=>))/.exec(arg);
    if (!callback) continue;
    const params = callback[0].endsWith('(') ? items(arg, callback[0].length).list : [/^\w+/.exec(arg.slice(callback[0].length))[0]];
    for (const param of params) {
      const aliases = param.startsWith('{')
        ? items(param, 1).list.map((p) => /^(?:skip|fixme|fail)\b(?:\s*:\s*(\w+))?/.exec(p)).filter(Boolean).map((m) => m[1] ?? m[0])
        : [/^\w+/.exec(param)?.[0] + '\\.(?:skip|fixme|fail)'];
      for (const alias of aliases) count += (arg.match(new RegExp('(?<![.\\w])' + alias + '\\s*\\(', 'g')) ?? []).length;
    }
  }
  return count;
}

/** Lê o conteúdo entre parênteses a partir do índice logo após "(". */
function readArgs(code, masked, start) {
  const end = scan(masked, start);
  return [code.slice(start, end).trim(), end + 1];
}

export function analyzeSpec(source) {
  const code = stripComments(source);
  const masked = stripComments(source, { maskLiterals: true });
  const result = { expects: 0, strong: 0, exact: 0, tautologies: 0, cases: 0, disabled: (masked.match(DISABLED) || []).length };

  for (const match of masked.matchAll(TEST_CALL)) {
    let call = items(masked, match.index + match[0].length);
    const chained = /^\s*\(/.exec(masked.slice(call.end + 1));
    if (/\.(?:each|for)$/.test(match[1]) && call.list[0]?.startsWith('[')) {
      const rows = items(call.list[0], 1).list.length;
      result.cases += rows;
      if (rows === 0) result.disabled++;
    }
    if (chained) call = items(masked, call.end + 1 + chained[0].length);
    result.disabled += disabledByCall(call.list);
  }

  const regions = unreliableRegions(masked);
  for (const match of masked.matchAll(/\bexpect(?:\.(?:soft|poll|element))?\s*\(/g)) {
    const [actual, afterActual] = readArgs(code, masked, match.index + match[0].length);
    const chain = /^((?:\s*\.\s*(?:not|resolves|rejects))*)\s*\.\s*(\w+)\s*\(/.exec(masked.slice(afterActual));
    const matcher = chain ? chain[2] : '';
    const negated = chain ? /\bnot\b/.test(chain[1]) : false;
    const [expected, afterMatcher] = chain ? readArgs(code, masked, afterActual + chain[0].length) : ['', afterActual];

    result.expects++;
    const tautology = LITERAL.test(actual) || (actual !== '' && actual === expected);
    if (tautology) result.tautologies++;
    const unreliable =
      regions.some(([start, end]) => match.index >= start && match.index < end) ||
      /(?:&&|\|\||\?)\s*(?:await\s+|void\s+)?$/.test(masked.slice(Math.max(0, match.index - 40), match.index)) ||
      /^\s*\.\s*catch\s*\(/.test(masked.slice(afterMatcher));
    const weak =
      tautology ||
      unreliable ||
      WEAK_MATCHERS.has(matcher) ||
      (negated && WEAK_NEGATED.has(matcher)) ||
      (LOOSE_MATCHERS.has(matcher) && EMPTY_EXPECTED.test(expected)) ||
      /^expect\.any(?:thing)?\(/.test(expected);
    if (weak) continue;
    result.strong++;
    if (!LOOSE_MATCHERS.has(matcher) && !LOOSE_EXPECTED.test(expected)) result.exact++;
  }
  return result;
}

/** Quantas vezes o spec troca por mock o próprio módulo que deveria testar (cart.spec.ts com vi.mock('./cart')). */
function mocksOfTarget(source, file) {
  const target = file.split('/').pop().replace(/(?:\.(?:acceptance|characterization|integration))?\.(?:spec|test)\.[cm]?tsx?$/i, '');
  if (!target) return 0;
  const calls = stripComments(source).matchAll(/\b(?:vi|jest)\s*\.\s*(?:mock|doMock)\s*\(\s*(?:import\s*\(\s*)?(['"`])\.\/([^'"`]+)\1\s*\)?\s*(,\s*\{\s*spy:\s*true\s*\})?/g);
  // Com { spy: true } a implementação real continua rodando.
  return [...calls].filter(([, , path, spy]) => !spy && path.replace(/\.[jt]s$/, '') === target).length;
}

/** Lista os motivos pelos quais `after` verifica menos do que `before`. `file` é o caminho do spec. */
export function weakenings(before, after, file = '') {
  const a = analyzeSpec(before);
  const b = analyzeSpec(after);
  const reasons = [];
  if (b.expects < a.expects) reasons.push('remove ' + (a.expects - b.expects) + ' expect()');
  else if (b.strong < a.strong) {
    reasons.push('troca ' + (a.strong - b.strong) + ' asserção(ões) específica(s) por matcher fraco, tautologia, condição ou trecho que não executa');
  } else if (b.exact < a.exact) reasons.push('troca ' + (a.exact - b.exact) + ' asserção(ões) exata(s) por matcher mais frouxo');
  if (b.tautologies > a.tautologies) reasons.push('adiciona asserção tautológica');
  if (b.disabled > a.disabled) reasons.push('pula, foca ou desabilita testes (skip/only/todo/fails/xit/fit, opção, contexto ou tabela vazia)');
  if (mocksOfTarget(after, file) > mocksOfTarget(before, file)) reasons.push('substitui por mock o próprio módulo testado');
  if (b.cases < a.cases) reasons.push('remove ' + (a.cases - b.cases) + ' caso(s) de it.each/it.for');
  return reasons;
}

/** Linhas (1-based) com exceção de axe sem "a11y-waiver: #<issue>" na mesma linha ou no comentário logo acima. */
export function unwaivedAxeBypasses(source) {
  if (!/AxeBuilder|\baxe\b/.test(source)) return [];
  const lines = source.split(/\r?\n/);
  const code = stripComments(source).split(/\r?\n/);
  const found = [];
  code.forEach((line, i) => {
    if (!/\.(?:disableRules|exclude)\s*\(/.test(line) || WAIVER.test(lines[i])) return;
    let above = i - 1;
    while (above >= 0 && /^\s*(?:\/\/|\/?\*)/.test(lines[above])) {
      if (WAIVER.test(lines[above])) return;
      above--;
    }
    found.push({ line: i + 1, text: lines[i].trim() });
  });
  return found;
}
