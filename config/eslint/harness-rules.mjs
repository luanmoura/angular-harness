// Harness rules: turn into lint errors what used to be only text in the rules and ADRs.

import { dirname, resolve } from 'node:path';

const COMPONENT = "ClassDeclaration:has(> Decorator[expression.callee.name=/^(Component|Directive)$/])";
const UI_INJECTABLE = /^(ElementRef|DestroyRef|Injector|Renderer2|ViewContainerRef|TemplateRef|LOCALE_ID|DOCUMENT|NgControl|Dialog|DialogRef|DIALOG_DATA)$/;

/** New application code (outside legacy/ and specs). */
export const APP_SYNTAX = [
  {
    selector: `${COMPONENT} CallExpression[callee.property.name='subscribe']:not(:has(CallExpression[callee.name='takeUntilDestroyed']))`,
    message: 'subscribe() without teardown in a component. Use toSignal(), resource(), async pipe or .pipe(takeUntilDestroyed()).',
  },
  {
    // The callback of a ResizeObserver and similar runs later, with browser data: it is not state copied from another signal.
    selector: "CallExpression[callee.name='effect'] CallExpression[callee.property.name=/^(set|update)$/]:not(NewExpression[callee.name=/^(Resize|Intersection|Mutation|Performance)Observer$/] *)",
    message: 'effect() does not propagate state. Use computed() or linkedSignal() (ADR 0002).',
  },
  {
    selector: "NewExpression[callee.name='BehaviorSubject']",
    message: 'Screen state lives in the URL, in resource() or in signal(), not in BehaviorSubject (ADR 0002).',
  },
  {
    selector: "CallExpression[callee.property.name=/^bypassSecurityTrust/]",
    message: 'bypassSecurityTrust* turns off XSS protection. Requires a security review.',
  },
  {
    selector: "Decorator[expression.callee.name=/^(HostBinding|HostListener)$/]",
    message: 'Use the decorator host: {} property instead of @HostBinding/@HostListener.',
  },
  {
    selector: "MemberExpression[object.name='ChangeDetectionStrategy'][property.name!='OnPush']",
    message: 'Do not relax change detection: OnPush is required (and the default since Angular 22).',
  },
];

/** Presentational components: data only through input() and events only through output(). */
export const UI_SYNTAX = [
  {
    selector: `CallExpression[callee.name='inject'] > Identifier.arguments:not([name=${UI_INJECTABLE}])`,
    message: 'A ui/ component does not inject services. Receive data through input() and emit through output().',
  },
];

export const SPEC_SYNTAX = [
  {
    selector: 'CallExpression[callee.name=/^(xit|xtest|xdescribe|fit|fdescribe)$/]',
    message: 'Focused or skipped tests are not allowed in the repository.',
  },
  {
    selector: "MemberExpression[object.name=/^(it|test|describe|suite)$/][property.name=/^(skip|only|todo|skipIf|runIf|fails|fixme)$/]",
    message: 'Focused, skipped or expected-to-fail tests are not allowed in the repository.',
  },
  {
    selector: "CallExpression[callee.name='expect'] > Literal.arguments",
    message: 'expect() on a literal always passes. Check the result of the code.',
  },
  {
    selector: 'CallExpression[callee.name=/^(it|test|describe|suite)$/] > ObjectExpression.arguments > Property[key.name=/^(skip|only|todo|fails)$/]',
    message: 'Focused, skipped or expected-to-fail tests are not allowed in the repository.',
  },
  {
    selector: 'CallExpression[callee.object.name=/^(it|test|describe|suite)$/][callee.property.name=/^(each|for)$/] > ArrayExpression.arguments[elements.length=0]',
    message: 'An empty table runs no test.',
  },
];

// ---------------------------------------------------------------------------------------- layer boundaries

/**
 * 'C:\\x\\src\\app\\features\\invoices\\ui\\table.ts' -> { area: 'features', feature: 'features/invoices', layer: 'ui', file: 'table' }
 * `folders`: folders of src/app/ that hold features in the project (harness.config.json).
 */
function describe(path, folders) {
  const normalized = path.replaceAll('\\', '/');
  const at = normalized.lastIndexOf('/src/app/'); // the last one: the project root itself may be /src/app
  if (at === -1) return null;
  const parts = normalized.slice(at + '/src/app/'.length).split('/');
  const [area, feature, layer] = parts;
  const file = parts.at(-1).replace(/\.ts$/, '');
  if (!folders.includes(area)) return { area: parts.length > 1 ? area : 'app', domain: area === 'core' && feature === 'domain', file };
  // Flat layout (features/orders.ts): loose files at the root of the folder form a single feature.
  if (parts.length === 2) return { area: 'features', folder: area, feature: area, layer: 'page', file };
  return { area: 'features', folder: area, feature: area + '/' + feature, layer: parts.length > 3 ? layer : 'page', file };
}

function violation(from, to, source) {
  if (from.domain && !to?.domain) return 'core/domain is pure TypeScript: it does not import Angular or other layers.';
  if (source.startsWith('@angular/common/http')) {
    return from.area === 'features' && from.layer !== 'data-access' ? 'HTTP lives only in data-access/.' : null;
  }
  if (!to) return null;
  if (to.area === 'legacy' && from.area !== 'legacy' && !from.file.endsWith('.legacy-adapter')) {
    return 'New code only reaches legacy/ through a *.legacy-adapter.ts file (Strangler Fig).';
  }
  if (['core', 'shared'].includes(from.area) && to.area === 'features') return from.area + '/ cannot depend on ' + to.folder + '/.';
  if (from.area !== 'features' || to.area !== 'features') return null;
  if (from.feature !== to.feature) return to.file === 'public-api' ? null : "A feature does not import another feature's internal files (use public-api.ts).";
  if (from.layer === 'ui' && to.layer === 'data-access' && !to.file.endsWith('.model')) return 'ui/ only imports types from *.model.ts, never the rest of data-access/.';
  if (from.layer === 'ui' && to.layer === 'page') return 'ui/ does not depend on the page that uses it.';
  if (from.layer === 'data-access' && to.layer !== 'data-access') return 'data-access/ does not depend on ui/ or on pages.';
  return null;
}

/**
 * Paths the import may point to: relative, a tsconfig `paths` alias, or from `baseUrl`.
 * The options come from the typescript-eslint program, which has already resolved `extends`.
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

/** Runs when the component (or the effect) ends: ngOnDestroy, destroyRef.onDestroy(() => ...) or onCleanup(() => ...). */
function runsOnDestroy(node) {
  const fn = [...ancestors(node)].find(isFunction);
  const owner = fn?.parent;
  if (owner?.type === 'MethodDefinition') return owner.key.name === 'ngOnDestroy';
  if (owner?.type !== 'CallExpression' || !owner.arguments.includes(fn)) return false;
  return owner.callee.name === 'onCleanup' || owner.callee.property?.name === 'onDestroy';
}

/** Where the timer id is kept: { name: 'this.timer', scope } or null. A local variable only counts inside its own block. */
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
  meta: { type: 'problem', schema: [], messages: { leak: 'Raw timer leaks on navigation. Use RxJS timer()/interval() with takeUntilDestroyed(), or cancel this timer in DestroyRef.onDestroy().' } },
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
