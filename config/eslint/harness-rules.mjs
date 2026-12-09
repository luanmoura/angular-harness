// Regras do harness: transformam em erro de lint o que antes era só texto nas rules e ADRs.

import { dirname, resolve } from 'node:path';

const COMPONENT = "ClassDeclaration:has(> Decorator[expression.callee.name=/^(Component|Directive)$/])";
const UI_INJECTABLE = /^(ElementRef|DestroyRef|Injector|Renderer2|ViewContainerRef|TemplateRef|LOCALE_ID|DOCUMENT|NgControl|Dialog|DialogRef|DIALOG_DATA)$/;

/** Código novo de aplicação (fora de legacy/ e de specs). */
export const APP_SYNTAX = [
  {
    selector: `${COMPONENT} CallExpression[callee.property.name='subscribe']:not(:has(CallExpression[callee.name='takeUntilDestroyed']))`,
    message: 'subscribe() sem encerramento em componente. Use toSignal(), resource(), async pipe ou .pipe(takeUntilDestroyed()).',
  },
  {
    // O callback de um ResizeObserver e similares roda depois, com dado do navegador: não é estado copiado de outro signal.
    selector: "CallExpression[callee.name='effect'] CallExpression[callee.property.name=/^(set|update)$/]:not(NewExpression[callee.name=/^(Resize|Intersection|Mutation|Performance)Observer$/] *)",
    message: 'effect() não propaga estado. Use computed() ou linkedSignal() (ADR 0002).',
  },
  {
    selector: "NewExpression[callee.name='BehaviorSubject']",
    message: 'Estado de tela vive na URL, em resource() ou em signal(), não em BehaviorSubject (ADR 0002).',
  },
  {
    selector: "CallExpression[callee.property.name=/^bypassSecurityTrust/]",
    message: 'bypassSecurityTrust* desliga a proteção contra XSS. Exige revisão de segurança.',
  },
  {
    selector: "Decorator[expression.callee.name=/^(HostBinding|HostListener)$/]",
    message: 'Use a propriedade host: {} do decorator no lugar de @HostBinding/@HostListener.',
  },
  {
    selector: "MemberExpression[object.name='ChangeDetectionStrategy'][property.name!='OnPush']",
    message: 'Não relaxe a detecção de mudanças: OnPush é obrigatório (e padrão desde o Angular 22).',
  },
];

/** Componentes de apresentação: só dados por input() e eventos por output(). */
export const UI_SYNTAX = [
  {
    selector: `CallExpression[callee.name='inject'] > Identifier.arguments:not([name=${UI_INJECTABLE}])`,
    message: 'Componente de ui/ não injeta services. Receba dados por input() e emita por output().',
  },
];

export const SPEC_SYNTAX = [
  {
    selector: 'CallExpression[callee.name=/^(xit|xtest|xdescribe|fit|fdescribe)$/]',
    message: 'Testes focados ou pulados são proibidos no repositório.',
  },
  {
    selector: "MemberExpression[object.name=/^(it|test|describe|suite)$/][property.name=/^(skip|only|todo|skipIf|runIf|fails|fixme)$/]",
    message: 'Testes focados, pulados ou marcados para falhar são proibidos no repositório.',
  },
  {
    selector: "CallExpression[callee.name='expect'] > Literal.arguments",
    message: 'expect() sobre um literal sempre passa. Verifique o resultado do código.',
  },
  {
    selector: 'CallExpression[callee.name=/^(it|test|describe|suite)$/] > ObjectExpression.arguments > Property[key.name=/^(skip|only|todo|fails)$/]',
    message: 'Testes focados, pulados ou marcados para falhar são proibidos no repositório.',
  },
  {
    selector: 'CallExpression[callee.object.name=/^(it|test|describe|suite)$/][callee.property.name=/^(each|for)$/] > ArrayExpression.arguments[elements.length=0]',
    message: 'Tabela vazia não executa nenhum teste.',
  },
];

// ---------------------------------------------------------------------------------- fronteiras de camadas

/**
 * 'C:\\x\\src\\app\\features\\invoices\\ui\\table.ts' -> { area: 'features', feature: 'features/invoices', layer: 'ui', file: 'table' }
 * `folders`: pastas de src/app/ que guardam features no projeto (harness.config.json).
 */
function describe(path, folders) {
  const normalized = path.replaceAll('\\', '/');
  const at = normalized.lastIndexOf('/src/app/'); // a última: a própria raiz do projeto pode ser /src/app
  if (at === -1) return null;
  const parts = normalized.slice(at + '/src/app/'.length).split('/');
  const [area, feature, layer] = parts;
  const file = parts.at(-1).replace(/\.ts$/, '');
  if (!folders.includes(area)) return { area: parts.length > 1 ? area : 'app', domain: area === 'core' && feature === 'domain', file };
  // Layout plano (features/orders.ts): os arquivos soltos na raiz da pasta formam uma feature só.
  if (parts.length === 2) return { area: 'features', folder: area, feature: area, layer: 'page', file };
  return { area: 'features', folder: area, feature: area + '/' + feature, layer: parts.length > 3 ? layer : 'page', file };
}

function violation(from, to, source) {
  if (from.domain && !to?.domain) return 'core/domain é TypeScript puro: não importa Angular nem outras camadas.';
  if (source.startsWith('@angular/common/http')) {
    return from.area === 'features' && from.layer !== 'data-access' ? 'HTTP vive apenas em data-access/.' : null;
  }
  if (!to) return null;
  if (to.area === 'legacy' && from.area !== 'legacy' && !from.file.endsWith('.legacy-adapter')) {
    return 'Código novo só acessa legacy/ por um arquivo *.legacy-adapter.ts (Strangler Fig).';
  }
  if (['core', 'shared'].includes(from.area) && to.area === 'features') return from.area + '/ não pode depender de ' + to.folder + '/.';
  if (from.area !== 'features' || to.area !== 'features') return null;
  if (from.feature !== to.feature) return to.file === 'public-api' ? null : 'Uma feature não importa arquivos internos de outra (use public-api.ts).';
  if (from.layer === 'ui' && to.layer === 'data-access' && !to.file.endsWith('.model')) return 'ui/ só importa tipos de *.model.ts, nunca o restante de data-access/.';
  if (from.layer === 'ui' && to.layer === 'page') return 'ui/ não depende da página que a usa.';
  if (from.layer === 'data-access' && to.layer !== 'data-access') return 'data-access/ não depende de ui/ nem de páginas.';
  return null;
}

/**
 * Caminhos para os quais o import pode apontar: relativo, alias de `paths` do tsconfig ou a partir de `baseUrl`.
 * As opções vêm do programa do typescript-eslint, que já resolveu os `extends`.
 */
function candidates(source, context) {
  if (source.startsWith('.')) return [resolve(dirname(context.filename), source)];
  const options = context.sourceCode.parserServices?.program?.getCompilerOptions() ?? {};
  const base = options.baseUrl ?? options.pathsBasePath ?? context.cwd;
  const found = [resolve(options.baseUrl ?? context.cwd, source)];
  for (const [pattern, targets] of Object.entries(options.paths ?? {})) {
    const [prefix, suffix] = pattern.split('*');
    const matches =
      suffix === undefined
        ? source === pattern
        : source.length >= prefix.length + suffix.length && source.startsWith(prefix) && source.endsWith(suffix);
    if (!matches) continue;
    const wildcard = source.slice(prefix.length, source.length - (suffix ?? '').length);
    for (const target of targets) found.push(resolve(base, target.replace('*', () => wildcard)));
  }
  return found;
}

const boundaries = {
  meta: {
    type: 'problem',
    schema: [{ type: 'object', properties: { features: { type: 'array', items: { type: 'string' } } }, additionalProperties: false }],
    messages: { boundary: '{{reason}}' },
  },
  create(context) {
    const folders = context.options[0]?.features ?? ['features'];
    const from = describe(context.filename, folders);
    if (!from) return {};
    const check = (node) => {
      const source = node.source?.value;
      if (typeof source !== 'string') return;
      const to = candidates(source, context).map((path) => describe(path, folders)).find(Boolean) ?? null;
      const reason = violation(from, to, source);
      if (reason) context.report({ node: node.source, messageId: 'boundary', data: { reason } });
    };
    return { ImportDeclaration: check, ExportNamedDeclaration: check, ExportAllDeclaration: check, ImportExpression: check };
  },
};

// --------------------------------------------------------------------------------------------------- timers

const ancestors = function* (node) {
  for (let up = node.parent; up; up = up.parent) yield up;
};
const isComponent = (node) =>
  node.type === 'ClassDeclaration' && node.decorators?.some(({ expression }) => /^(Component|Directive)$/.test(expression.callee?.name ?? ''));
const isFunction = (node) => /^(ArrowFunctionExpression|FunctionExpression|FunctionDeclaration)$/.test(node.type);

/** Roda quando o componente (ou o effect) termina: ngOnDestroy, destroyRef.onDestroy(() => ...) ou onCleanup(() => ...). */
function runsOnDestroy(node) {
  const fn = [...ancestors(node)].find(isFunction);
  const owner = fn?.parent;
  if (owner?.type === 'MethodDefinition') return owner.key.name === 'ngOnDestroy';
  if (owner?.type !== 'CallExpression' || !owner.arguments.includes(fn)) return false;
  return owner.callee.name === 'onCleanup' || owner.callee.property?.name === 'onDestroy';
}

/** Onde o id do timer fica guardado: { name: 'this.timer', scope } ou null. Variável local só vale dentro do próprio bloco. */
function storage(node, component, sourceCode) {
  const { parent } = node;
  if (parent.type === 'PropertyDefinition') return { name: 'this.' + sourceCode.getText(parent.key), scope: component };
  if (parent.type === 'AssignmentExpression' && parent.operator === '=' && parent.right === node) {
    const name = sourceCode.getText(parent.left);
    if (/^this\./.test(name)) return { name, scope: component };
  }
  if (parent.type === 'VariableDeclarator') return { name: sourceCode.getText(parent.id), scope: parent.parent.parent };
  return null;
}

const timers = {
  meta: { type: 'problem', schema: [], messages: { leak: 'Timer cru vaza ao navegar. Use timer()/interval() do RxJS com takeUntilDestroyed(), ou cancele este timer em DestroyRef.onDestroy().' } },
  create(context) {
    const started = [];
    const cleared = [];
    return {
      CallExpression(node) {
        if (/^(setTimeout|setInterval)$/.test(node.callee.name ?? '')) {
          const component = [...ancestors(node)].find(isComponent);
          if (component) started.push({ node, kept: storage(node, component, context.sourceCode) });
        } else if (/^(clearTimeout|clearInterval)$/.test(node.callee.name ?? '') && node.arguments[0] && runsOnDestroy(node)) {
          cleared.push({ node, name: context.sourceCode.getText(node.arguments[0]) });
        }
      },
      'Program:exit'() {
        for (const { node, kept } of started) {
          const safe = kept && cleared.some((clear) => clear.name === kept.name && [...ancestors(clear.node)].includes(kept.scope));
          if (!safe) context.report({ node, messageId: 'leak' });
        }
      },
    };
  },
};

export default { meta: { name: 'harness' }, rules: { boundaries, timers } };
