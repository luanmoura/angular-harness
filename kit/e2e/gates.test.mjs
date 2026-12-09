// Prova do harness contra as ferramentas reais (ESLint, Stylelint, ngc, Vitest, ng build):
// o app de referência passa, e cada violação que a documentação promete barrar é barrada.
//   node --test kit/e2e/gates.test.mjs
// HARNESS_WORKSPACE=<pasta> reaproveita o node_modules entre execuções.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { harnessConfig } from '../../scripts/lib/project.mjs';
import { assemble, npm, withFiles } from '../lib/workspace.mjs';

const reuse = process.env.HARNESS_WORKSPACE;
let dir;
before(() => {
  dir = assemble(reuse ?? mkdtempSync(join(tmpdir(), 'harness-fixture-')));
});
after(() => {
  if (!reuse && dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const gate = (name) => npm(dir, ['run', '--silent', name]);
const output = (run) => run.stdout + run.stderr;

test('o app de referência passa em npm run verify', () => {
  const run = npm(dir, ['run', 'verify']);
  assert.equal(run.status, 0, output(run).slice(-4000));
});

test('o doctor aprova o projeto instalado', () => {
  const run = spawnSync(process.execPath, ['scripts/harness-doctor.mjs', '--skip-tests'], { cwd: dir, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout);
});

// ---------------------------------------------------------------------------------------------------- ESLint

const component = (body, { imports = '', meta = "template: ''" } = {}) =>
  `import { Component } from '@angular/core';\n${imports}\n@Component({ selector: 'app-probe', ${meta} })\nexport class Probe {\n${body}\n}\n`;
const FEATURE = 'src/app/features/invoices/';

/** arquivo -> [conteúdo, regra esperada, trecho da mensagem]. Sem regra: código correto, não pode ter nenhum erro. */
const TS_PROBES = {
  [FEATURE + 'probe-subscribe.ts']: [
    component('  constructor() {\n    of(1).subscribe();\n  }', { imports: "import { of } from 'rxjs';" }),
    'no-restricted-syntax', /subscribe\(\) sem encerramento/,
  ],
  [FEATURE + 'probe-timer.ts']: [
    component('  constructor() {\n    setTimeout(() => undefined, 1);\n  }'),
    'harness/timers', /Timer cru/,
  ],
  [FEATURE + 'probe-timer-restart.ts']: [
    component(
      '  private timer: ReturnType<typeof setTimeout> | undefined;\n  later(): void {\n    clearTimeout(this.timer);\n    this.timer = setTimeout(() => undefined, 1);\n  }',
    ),
    'harness/timers', /Timer cru/,
  ],
  [FEATURE + 'probe-timer-other.ts']: [
    component(
      '  private a: ReturnType<typeof setTimeout> | undefined;\n  private b: ReturnType<typeof setTimeout> | undefined;\n  constructor() {\n    inject(DestroyRef).onDestroy(() => {\n      clearTimeout(this.b);\n    });\n  }\n  later(): void {\n    clearTimeout(this.a);\n    this.a = setTimeout(() => undefined, 1);\n    this.b = undefined;\n  }',
      { imports: "import { DestroyRef, inject } from '@angular/core';" },
    ),
    'harness/timers', /Timer cru/,
  ],
  [FEATURE + 'probe-ok-timer-destroy-ref.ts']: [
    component(
      '  private timer: ReturnType<typeof setTimeout> | undefined;\n  constructor() {\n    inject(DestroyRef).onDestroy(() => {\n      clearTimeout(this.timer);\n    });\n  }\n  later(): void {\n    this.timer = setTimeout(() => undefined, 1);\n  }',
      { imports: "import { DestroyRef, inject } from '@angular/core';" },
    ),
  ],
  [FEATURE + 'probe-ok-timer-on-destroy.ts']: [
    "import { Component, OnDestroy } from '@angular/core';\n@Component({ selector: 'app-probe', template: '' })\nexport class Probe implements OnDestroy {\n  private readonly timer = setInterval(() => undefined, 1);\n  ngOnDestroy(): void {\n    clearInterval(this.timer);\n  }\n}\n",
  ],
  [FEATURE + 'probe-ok-timer-cleanup.ts']: [
    component(
      '  constructor() {\n    effect((onCleanup) => {\n      const id = setTimeout(() => undefined, 1);\n      onCleanup(() => {\n        clearTimeout(id);\n      });\n    });\n  }',
      { imports: "import { effect } from '@angular/core';" },
    ),
  ],
  [FEATURE + 'probe-ok-effect-observer.ts']: [
    component(
      '  readonly width = signal(0);\n  constructor() {\n    effect((onCleanup) => {\n      const observer = new ResizeObserver((entries) => {\n        this.width.set(entries.length);\n      });\n      observer.observe(document.body);\n      onCleanup(() => {\n        observer.disconnect();\n      });\n    });\n  }',
      { imports: "import { effect, signal } from '@angular/core';" },
    ),
  ],
  [FEATURE + 'probe-effect.ts']: [
    component('  readonly a = signal(1);\n  readonly b = signal(1);\n  constructor() {\n    effect(() => {\n      this.b.set(this.a());\n    });\n  }', {
      imports: "import { effect, signal } from '@angular/core';",
    }),
    'no-restricted-syntax', /effect\(\) não propaga estado/,
  ],
  [FEATURE + 'data-access/probe-subject.ts']: [
    "import { BehaviorSubject } from 'rxjs';\nexport const filter = new BehaviorSubject('');\n",
    'no-restricted-syntax', /BehaviorSubject/,
  ],
  [FEATURE + 'probe-bypass.ts']: [
    component("  private readonly dom = inject(DomSanitizer);\n  readonly html = this.dom.bypassSecurityTrustHtml('<b>x</b>');", {
      imports: "import { inject } from '@angular/core';\nimport { DomSanitizer } from '@angular/platform-browser';",
    }),
    'no-restricted-syntax', /bypassSecurityTrust/,
  ],
  [FEATURE + 'probe-eager.ts']: [
    component('', {
      imports: "import { ChangeDetectionStrategy } from '@angular/core';",
      meta: "template: '', changeDetection: ChangeDetectionStrategy.Eager",
    }),
    'no-restricted-syntax', /OnPush é obrigatório/,
  ],
  [FEATURE + 'probe-input-decorator.ts']: [
    component("  @Input() name = '';", { imports: "import { Input } from '@angular/core';" }),
    '@angular-eslint/prefer-signals', /./,
  ],
  [FEATURE + 'probe-inner-html.ts']: [
    component("  readonly html = '';", { meta: "template: '<p [innerHTML]=\"html\"></p>'" }),
    'no-restricted-syntax', /innerHTML/,
  ],
  [FEATURE + 'probe-click-div.ts']: [
    component('  done = false;\n  go(): void {\n    this.done = true;\n  }', { meta: "template: '<div (click)=\"go()\">x</div>'" }),
    '@angular-eslint/template/click-events-have-key-events', /./,
  ],
  [FEATURE + 'ui/probe-ui-service.ts']: [
    component('  readonly router = inject(Router);', {
      imports: "import { inject } from '@angular/core';\nimport { Router } from '@angular/router';",
    }),
    'no-restricted-syntax', /ui\/ não injeta services/,
  ],
  [FEATURE + 'ui/probe-ui-api.ts']: [
    "export { InvoicesApi } from '../data-access/invoices.api';\n",
    'harness/boundaries', /ui\/ só importa tipos/,
  ],
  [FEATURE + 'probe-http.ts']: ["export { HttpClient } from '@angular/common/http';\n", 'harness/boundaries', /HTTP vive apenas/],
  'src/app/features/other/probe-cross.ts': [
    "export { toInvoiceStatus } from '../invoices/data-access/invoice.model';\n",
    'harness/boundaries', /arquivos internos de outra/,
  ],
  [FEATURE + 'ui/probe-ui-api-alias.ts']: [
    "export { InvoicesApi } from '@app/features/invoices/data-access/invoices.api';\n",
    'harness/boundaries', /ui\/ só importa tipos/,
  ],
  'src/app/features/other/probe-cross-alias.ts': [
    "export { toInvoiceStatus } from '@app/features/invoices/data-access/invoice.model';\n",
    'harness/boundaries', /arquivos internos de outra/,
  ],
  [FEATURE + 'ui/probe-ok-alias.ts']: ["export type { InvoiceStatus } from '@app/features/invoices/data-access/invoice.model';\n"],
  'projects/admin/src/app/core/probe-project.ts': [
    "export { page } from '../features/users/page';\n",
    'harness/boundaries', /não pode depender de features/,
  ],
  'projects/admin/src/app/features/users/probe-project-subject.ts': [
    "import { BehaviorSubject } from 'rxjs';\nexport const filter = new BehaviorSubject('');\n",
    'no-restricted-syntax', /BehaviorSubject/,
  ],
  'src/app/core/domain/probe-domain.ts': ["export { signal } from '@angular/core';\n", 'harness/boundaries', /TypeScript puro/],
  'src/app/core/probe-core.ts': [
    "export { InvoiceList } from '../features/invoices/invoice-list';\n",
    'harness/boundaries', /não pode depender de features/,
  ],
  'src/app/core/probe-ts-ignore.ts': ["// @ts-ignore\nexport const n: number = 'x';\n", '@typescript-eslint/ban-ts-comment', /./],
  'src/app/core/probe-any.ts': [
    'export const parse = (value: any): string => String(value);\n',
    '@typescript-eslint/no-explicit-any', /./,
  ],
  'src/app/core/probe-skip.spec.ts': [
    "it.skip('x', () => {\n  expect(1 + 1).toBe(2);\n});\n",
    'no-restricted-syntax', /pulados/,
  ],
  'src/app/core/probe-literal.spec.ts': [
    "it('x', () => {\n  expect(true).toBe(true);\n});\n",
    'no-restricted-syntax', /literal sempre passa/,
  ],
  'src/app/core/probe-skip-option.spec.ts': [
    "it('x', { skip: true }, () => {\n  expect(1 + 1).toBe(2);\n});\n",
    'no-restricted-syntax', /pulados/,
  ],
  'src/app/core/probe-empty-table.spec.ts': [
    "it.each([])('x', () => {\n  expect(1 + 1).toBe(2);\n});\n",
    'no-restricted-syntax', /Tabela vazia/,
  ],
  [FEATURE + 'probe-ok-subscribe.ts']: [
    component(
      '  protected readonly count = signal(0);\n  constructor() {\n    interval(1000)\n      .pipe(takeUntilDestroyed())\n      .subscribe((n) => {\n        this.count.set(n);\n      });\n  }',
      {
        imports:
          "import { signal } from '@angular/core';\nimport { takeUntilDestroyed } from '@angular/core/rxjs-interop';\nimport { interval } from 'rxjs';",
      },
    ),
  ],
  // Validators.required é estático: não depende de this.
  [FEATURE + 'probe-ok-validators.ts']: ["import { Validators } from '@angular/forms';\nexport const rules = [Validators.required, Validators.email];\n"],
  [FEATURE + 'probe-unbound.ts']: [
    'class Counter {\n  count = 0;\n  increment(): void {\n    this.count++;\n  }\n}\nexport const increment = new Counter().increment;\n',
    '@typescript-eslint/unbound-method', /scoping of `this`/,
  ],
  // Material e CDK tipam as opções de open() como classe (MatSnackBarConfig) e documentam o literal.
  [FEATURE + 'probe-ok-class-config.ts']: [
    'class SnackConfig {\n  duration = 0;\n}\nconst open = (config: SnackConfig): number => config.duration;\nexport const opened = open({ duration: 1 });\n',
  ],
  [FEATURE + 'ui/probe-ok-ui.ts']: [
    component(
      '  readonly status = input<InvoiceStatus>();\n  readonly picked = output();\n  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);\n  focus(): void {\n    this.host.nativeElement.focus();\n  }',
      {
        imports:
          "import { ElementRef, inject, input, output } from '@angular/core';\nimport { InvoiceStatus } from '../data-access/invoice.model';",
      },
    ),
  ],
};

test('ESLint barra cada violação prometida e aceita o código correto', async (t) => {
  const files = Object.fromEntries(Object.entries(TS_PROBES).map(([name, [content]]) => [name, content]));
  // Alias no tsconfig e um segundo projeto no workspace, que o app de referência não tem.
  const support = {
    'tsconfig.json': readFileSync(join(dir, 'tsconfig.json'), 'utf8').replace('"compilerOptions": {', '"compilerOptions": { "paths": { "@app/*": ["./src/app/*"] },'),
    'projects/admin/tsconfig.json': '{ "extends": "../../tsconfig.json", "files": [], "include": ["src/**/*.ts"], "references": [] }',
    'projects/admin/src/app/features/users/page.ts': 'export const page = 1;\n',
  };
  const run = withFiles(dir, { ...files, ...support }, () => {
    assert.notEqual(gate('lint:ts').status, 0, 'npm run lint:ts deveria falhar');
    const args = ['node_modules/eslint/bin/eslint.js', '--format', 'json', ...Object.keys(files)];
    return spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  });
  assert.ok(run.stdout.startsWith('['), output(run));
  const results = JSON.parse(run.stdout);
  for (const [name, [, rule, message]] of Object.entries(TS_PROBES)) {
    await t.test(name, () => {
      // Templates inline saem como resultado do mesmo arquivo.
      const messages = results.filter((r) => r.filePath.replaceAll('\\', '/').includes(name)).flatMap((r) => r.messages);
      const found = messages.map((m) => m.ruleId + ': ' + m.message);
      if (!rule) return assert.deepEqual(found, []);
      const hit = messages.some((m) => m.severity === 2 && m.ruleId === rule && message.test(m.message));
      assert.ok(hit, 'esperava ' + rule + ' ' + message + ', veio: ' + (found.join(' | ') || 'nada'));
    });
  }
});

test('baseline do ESLint aceita as violações antigas, barra as novas e só encolhe', async (t) => {
  const old = 'src/app/legacy/old.ts';
  const violation = (name) => `export const ${name} = (value: any): string => String(value);\n`;
  // withFiles restaura o projeto ao sair, então as execuções são feitas aqui e conferidas depois.
  const runs = withFiles(dir, { [old]: violation('a') + violation('b'), 'eslint-suppressions.json': '{}' }, () => ({
    baseline: gate('lint:baseline'),
    lint: gate('lint:ts'),
    sameFile: withFiles(dir, { [old]: violation('a') + violation('b') + violation('c') }, () => gate('lint:ts')),
    otherFile: withFiles(dir, { 'src/app/legacy/other.ts': violation('c') }, () => gate('lint:ts')),
    ...withFiles(dir, { [old]: violation('a') }, () => ({ stale: gate('lint:ts'), prune: gate('lint:prune'), pruned: gate('lint:ts') })),
    regrown: gate('lint:ts'),
  }));
  const expected = {
    baseline: ['gera a baseline', true],
    lint: ['violação antiga passa', true],
    sameFile: ['violação nova no mesmo arquivo reprova', false],
    otherFile: ['violação nova em outro arquivo reprova', false],
    stale: ['corrigir uma obriga a encolher a baseline', false],
    prune: ['lint:prune encolhe', true],
    pruned: ['depois de encolher, passa', true],
    regrown: ['a violação corrigida não pode voltar', false],
  };
  for (const [key, [name, passes]] of Object.entries(expected)) {
    await t.test(name, () => assert.equal(runs[key].status === 0, passes, output(runs[key])));
  }
});

test('projeto que não nasceu com o kit: o lint não acusa o que não é violação', async (t) => {
  const tsconfig = JSON.parse(readFileSync(join(dir, 'tsconfig.json'), 'utf8').replace(/\/\*.*?\*\//g, ''));
  const old = { ...tsconfig, files: undefined, references: undefined };
  const oldFormat = { 'tsconfig.json': JSON.stringify(old) };

  await t.test('tsconfig sem references: os specs do app de referência continuam limpos', () => {
    const run = withFiles(dir, oldFormat, () => gate('lint:ts'));
    assert.equal(run.status, 0, output(run).slice(-3000));
  });
  await t.test('tsconfig sem references: violação em código e em spec ainda reprova', () => {
    const bad = 'export const parse = (value: any): string => String(value);\n';
    const run = withFiles(dir, { ...oldFormat, 'src/app/probe.ts': bad, 'src/app/probe.spec.ts': bad }, () => gate('lint:ts'));
    assert.notEqual(run.status, 0);
    assert.match(output(run), /probe\.ts/);
    assert.match(output(run), /probe\.spec\.ts/);
    assert.doesNotMatch(output(run), /Parsing error/);
  });
  await t.test('HTML que não é template Angular (e-mail do Supabase) fica fora', () => {
    const run = withFiles(dir, { 'supabase/templates/confirm.html': '<p onclick="x()">{{ .Email }}</p>\n' }, () => gate('lint:ts'));
    assert.equal(run.status, 0, output(run).slice(-3000));
  });
  await t.test('código fora do app segue as regras de TypeScript, não as do Angular', () => {
    const files = {
      'worker/tsconfig.json': '{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "preserve", "types": [] }, "include": ["**/*.ts"] }',
      // Gerado por `wrangler types`, com eslint-disable que a baseline não aceita suprimir.
      'worker/worker-configuration.d.ts': '/* eslint-disable */\ninterface Env {\n  KEY: string;\n}\n',
      'worker/ok.ts': 'export const ok = (value: string): string => value;\n',
    };
    const good = withFiles(dir, files, () => gate('lint:ts'));
    assert.equal(good.status, 0, output(good).slice(-3000));
    const bad = withFiles(dir, { ...files, 'worker/bad.ts': 'export const parse = (value: any): string => String(value);\n' }, () => gate('lint:ts'));
    assert.match(output(bad), /no-explicit-any/);
    // Quem tem tsconfig continua com as regras que dependem de tipos.
    const floating = withFiles(dir, { ...files, 'worker/floating.ts': 'const later = async (): Promise<void> => undefined;\nexport const go = (): void => {\n  later();\n};\n' }, () => gate('lint:ts'));
    assert.match(output(floating), /no-floating-promises/);
  });
  await t.test('TS que nenhum tsconfig inclui (Deno do Supabase, script solto) segue as regras sem tipos', () => {
    const files = {
      'supabase/functions/hello/index.ts': 'Deno.serve((req: Request) => new Response(req.url));\n',
      'scripts/seed.ts': 'export const seed = (rows: number): number => rows * 2;\n',
    };
    const good = withFiles(dir, files, () => gate('lint:ts'));
    assert.equal(good.status, 0, output(good).slice(-3000));
    const bad = withFiles(dir, { ...files, 'scripts/bad.ts': 'export const parse = (value: any): string => String(value);\n' }, () => gate('lint:ts'));
    assert.match(output(bad), /no-explicit-any/);
    assert.doesNotMatch(output(bad), /Parsing error/);
  });
  await t.test('features em pages/: a fronteira vale quando o projeto declara a pasta', () => {
    const files = { 'src/app/pages/a/a.ts': 'export const a = 1;\n', 'src/app/pages/b/b.ts': "export { a } from '../a/a';\n" };
    const silent = withFiles(dir, files, () => gate('lint:ts'));
    assert.equal(silent.status, 0, output(silent).slice(-3000));
    const declared = withFiles(dir, { ...files, 'harness.config.json': '{ "features": ["pages"] }' }, () => gate('lint:ts'));
    assert.match(output(declared), /harness\/boundaries/);
  });
  await t.test('e2e que importa de outra pasta passa no typecheck', () => {
    const outDir = { ...tsconfig, compilerOptions: { ...tsconfig.compilerOptions, outDir: './dist/out-tsc' } };
    const files = { 'tsconfig.json': JSON.stringify(outDir), 'worker/limits.ts': 'export const LIMIT = 3;\n', 'e2e/probe.spec.ts': "import { LIMIT } from '../worker/limits';\nexport const twice = LIMIT * 2;\n" };
    const run = withFiles(dir, files, () => gate('typecheck'));
    assert.equal(run.status, 0, output(run).slice(-3000));
  });
  await t.test('CRLF do checkout no Windows não é erro de formatação', () => {
    const run = withFiles(dir, { 'src/app/probe.ts': 'export const a = 1;\r\nexport const b = 2;\r\n' }, () => gate('format:check'));
    assert.equal(run.status, 0, output(run));
  });
});

// ------------------------------------------------------------------------------------------------- Stylelint

const CSS_PROBES = {
  'cor hexadecimal': ['color: #ff0000;', /color-no-hex/],
  'cor nomeada': ['color: red;', /color-named/],
  'função de cor': ['background: rgb(0 0 0 / 50%);', /function-disallowed-list/],
  'token primitivo em color': ['color: var(--color-blue-600);', /allowed-list/],
  'token primitivo em shorthand': ['border: 1px solid var(--color-neutral-200);', /disallowed-list/],
  'px solto em padding': ['padding: 13px;', /allowed-list/],
  'tokens semânticos': [
    'margin: 0 auto;\n  padding: var(--space-2) var(--space-4);\n  border: 1px solid var(--color-border-subtle);\n  color: var(--color-text-default);',
    null,
  ],
};

test('Stylelint barra valores crus e tokens primitivos, e aceita os semânticos', async (t) => {
  for (const [name, [declaration, rule]] of Object.entries(CSS_PROBES)) {
    await t.test(name, () => {
      const run = withFiles(dir, { 'src/app/probe.css': `.probe {\n  ${declaration}\n}\n` }, () => gate('lint:css'));
      if (rule) assert.match(output(run), rule);
      assert.equal(run.status === 0, rule === null, output(run));
    });
  }
});

test('Stylelint usa os tokens que o projeto declara em harness.config.json', async (t) => {
  // Soma aos padrões, porque o CSS do app de referência usa os tokens do kit.
  const { tokens, tokenFiles } = harnessConfig(dir);
  const own = { tokens: { color: [...tokens.color, 'text', 'text-*'], space: [...tokens.space, 'sp-*'] }, tokenFiles: [...tokenFiles, 'src/styles/theme.css'] };
  const config = { 'harness.config.json': JSON.stringify(own) };
  const css = (declaration) => ({ ...config, 'src/app/probe.css': `.probe {\n  ${declaration}\n}\n` });
  for (const [declaration, passes] of [
    ['padding: var(--sp-2) var(--sp-4);', true],
    ['color: var(--text);', true],
    ['color: var(--text-muted);', true],
    ['color: var(--textual);', false],
    ['padding: var(--gap-2);', false],
    ['padding: 13px;', false],
  ]) {
    await t.test(declaration, () => {
      const run = withFiles(dir, css(declaration), () => gate('lint:css'));
      assert.equal(run.status === 0, passes, output(run));
    });
  }
  await t.test('o arquivo que define os tokens pode ter cor crua', () => {
    const run = withFiles(dir, { ...config, 'src/styles/theme.css': ':root {\n  --text: #112233;\n}\n' }, () => gate('lint:css'));
    assert.equal(run.status, 0, output(run));
  });
});

test('Stylelint aceita classe em kebab-case e em BEM, e barra as demais', async (t) => {
  for (const [name, passes] of [['card-title', true], ['btn--ink', true], ['card__title', true], ['card__title--big', true], ['cardTitle', false], ['Card', false], ['card__', false]]) {
    await t.test('.' + name, () => {
      const run = withFiles(dir, { 'src/app/probe.css': `.${name} {\n  display: block;\n}\n` }, () => gate('lint:css'));
      assert.equal(run.status === 0, passes, output(run));
    });
  }
});

test('baseline do Stylelint aceita as violações antigas e barra as novas', async (t) => {
  const old = 'src/app/legacy/old.css';
  const rule = (name) => `.${name} {\n  color: #ff0000;\n}\n`;
  const runs = withFiles(dir, { [old]: rule('a'), 'stylelint-suppressions.json': '{}', 'eslint-suppressions.json': '{}' }, () => ({
    baseline: gate('lint:baseline'),
    lint: gate('lint:css'),
    sameFile: withFiles(dir, { [old]: rule('a') + '\n' + rule('b') }, () => gate('lint:css')),
    otherFile: withFiles(dir, { 'src/app/legacy/other.css': rule('b') }, () => gate('lint:css')),
  }));
  for (const [key, passes] of Object.entries({ baseline: true, lint: true, sameFile: false, otherFile: false })) {
    await t.test(key, () => assert.equal(runs[key].status === 0, passes, output(runs[key])));
  }
});

// -------------------------------------------------------------------------------------------- código gerado

test('código gerado fica fora do lint em qualquer projeto; o mesmo código fora de src/gen reprova', async (t) => {
  const bad = {
    'lint:ts': ['api.ts', 'export const parse = (value: any): string => String(value);\n'],
    'lint:css': ['api.css', '.probe {\n  color: #ff0000;\n}\n'],
    'format:check': ['api.ts', 'export const a   = 1\n'],
  };
  // O format:check também lê este arquivo: ele precisa estar no formato do Prettier.
  const tsconfig = `{
  "extends": "../../tsconfig.json",
  "files": [],
  "include": ["src/**/*.ts"],
  "references": []
}
`;
  const support = { 'projects/admin/tsconfig.json': tsconfig };
  for (const [script, [file, content]] of Object.entries(bad)) {
    for (const root of ['src/', 'projects/admin/src/']) {
      const run = (folder) => withFiles(dir, { ...support, [root + folder + file]: content }, () => gate(script));
      await t.test(script + ': ' + root + 'gen/', () => {
        const generated = run('gen/');
        assert.equal(generated.status, 0, output(generated));
        const handwritten = run('app/');
        assert.notEqual(handwritten.status, 0, 'o controle precisa reprovar');
        assert.match(output(handwritten), /api\.(ts|css)/);
      });
    }
  }
});

// ---------------------------------------------------------------------------------------------- demais gates

const INVALID = {
  'formatação fora do padrão': ['format:check', { 'src/app/probe.ts': 'export const a   = 1\n' }, /probe\.ts/],
  'cor crua em template': ['lint:raw', { 'src/app/probe.html': '<p style="color: #123456">x</p>\n' }, /probe\.html/],
  'erro de tipo': ['typecheck', { 'src/app/probe.ts': "export const n: number = 'x';\n" }, /probe\.ts/],
  'índice sem checagem': ['typecheck', { 'src/app/probe.ts': 'export const f = (a: string[]): string => a[0];\n' }, /probe\.ts/],
  'erro de tipo em spec': ['typecheck', { 'src/app/probe.spec.ts': "export const n: number = 'x';\n" }, /probe\.spec\.ts/],
  'erro de tipo em template': [
    'typecheck',
    { 'src/app/probe.ts': component('  readonly name = 1;', { meta: "template: '{{ name.foo }}'" }) },
    /foo/,
  ],
  'teste vermelho': ['test:ci', { 'src/app/probe.spec.ts': "it('x', () => {\n  expect([1].length).toBe(2);\n});\n" }, /probe\.spec\.ts/],
};

test('os demais gates reprovam', async (t) => {
  for (const [name, [script, files, pattern]] of Object.entries(INVALID)) {
    await t.test(script + ': ' + name, () => {
      const run = withFiles(dir, files, () => gate(script));
      assert.notEqual(run.status, 0, output(run));
      assert.match(output(run), pattern);
    });
  }
  await t.test('build:prod: CSS de componente acima do budget', () => {
    const css = FEATURE + 'ui/invoice-table.css';
    const bulk = Array.from({ length: 400 }, (_, i) => `.bulk-${i} { inline-size: ${i}px; }`).join('\n');
    const run = withFiles(dir, { [css]: readFileSync(join(dir, css), 'utf8') + bulk }, () => gate('build:prod'));
    assert.notEqual(run.status, 0, output(run));
    assert.match(output(run), /budget/i);
  });
});
