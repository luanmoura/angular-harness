// Proof of the harness against the real tools (ESLint, Stylelint, ngc, Vitest, ng build):
// the reference app passes, and every violation the documentation promises to block is blocked.
//   node --test kit/e2e/gates.test.mjs
// HARNESS_WORKSPACE=<folder> reuses node_modules between runs.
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

test('the reference app passes npm run verify', () => {
  const run = npm(dir, ['run', 'verify']);
  assert.equal(run.status, 0, output(run).slice(-4000));
});

test('the doctor approves the installed project', () => {
  const run = spawnSync(process.execPath, ['scripts/harness-doctor.mjs', '--skip-tests'], { cwd: dir, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout);
});

// ---------------------------------------------------------------------------------------------------- ESLint

const component = (body, { imports = '', meta = "template: ''" } = {}) =>
  `import { Component } from '@angular/core';\n${imports}\n@Component({ selector: 'app-probe', ${meta} })\nexport class Probe {\n${body}\n}\n`;
const FEATURE = 'src/app/features/invoices/';

/** file -> [content, expected rule, message excerpt]. No rule: correct code, must have no error at all. */
const TS_PROBES = {
  [FEATURE + 'probe-subscribe.ts']: [
    component('  constructor() {\n    of(1).subscribe();\n  }', { imports: "import { of } from 'rxjs';" }),
    'no-restricted-syntax', /subscribe\(\) without teardown/,
  ],
  [FEATURE + 'probe-timer.ts']: [
    component('  constructor() {\n    setTimeout(() => undefined, 1);\n  }'),
    'harness/timers', /Raw timer/,
  ],
  [FEATURE + 'probe-timer-restart.ts']: [
    component(
      '  private timer: ReturnType<typeof setTimeout> | undefined;\n  later(): void {\n    clearTimeout(this.timer);\n    this.timer = setTimeout(() => undefined, 1);\n  }',
    ),
    'harness/timers', /Raw timer/,
  ],
  [FEATURE + 'probe-timer-other.ts']: [
    component(
      '  private a: ReturnType<typeof setTimeout> | undefined;\n  private b: ReturnType<typeof setTimeout> | undefined;\n  constructor() {\n    inject(DestroyRef).onDestroy(() => {\n      clearTimeout(this.b);\n    });\n  }\n  later(): void {\n    clearTimeout(this.a);\n    this.a = setTimeout(() => undefined, 1);\n    this.b = undefined;\n  }',
      { imports: "import { DestroyRef, inject } from '@angular/core';" },
    ),
    'harness/timers', /Raw timer/,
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
    'no-restricted-syntax', /effect\(\) does not propagate state/,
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
    'no-restricted-syntax', /OnPush is required/,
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
    'no-restricted-syntax', /ui\/ component does not inject services/,
  ],
  [FEATURE + 'ui/probe-ui-api.ts']: [
    "export { InvoicesApi } from '../data-access/invoices.api';\n",
    'harness/boundaries', /ui\/ only imports types/,
  ],
  [FEATURE + 'probe-http.ts']: ["export { HttpClient } from '@angular/common/http';\n", 'harness/boundaries', /HTTP lives only/],
  'src/app/features/other/probe-cross.ts': [
    "export { toInvoiceStatus } from '../invoices/data-access/invoice.model';\n",
    'harness/boundaries', /another feature's internal files/,
  ],
  [FEATURE + 'ui/probe-ui-api-alias.ts']: [
    "export { InvoicesApi } from '@app/features/invoices/data-access/invoices.api';\n",
    'harness/boundaries', /ui\/ only imports types/,
  ],
  'src/app/features/other/probe-cross-alias.ts': [
    "export { toInvoiceStatus } from '@app/features/invoices/data-access/invoice.model';\n",
    'harness/boundaries', /another feature's internal files/,
  ],
  [FEATURE + 'ui/probe-ok-alias.ts']: ["export type { InvoiceStatus } from '@app/features/invoices/data-access/invoice.model';\n"],
  'projects/admin/src/app/core/probe-project.ts': [
    "export { page } from '../features/users/page';\n",
    'harness/boundaries', /cannot depend on features/,
  ],
  'projects/admin/src/app/features/users/probe-project-subject.ts': [
    "import { BehaviorSubject } from 'rxjs';\nexport const filter = new BehaviorSubject('');\n",
    'no-restricted-syntax', /BehaviorSubject/,
  ],
  'src/app/core/domain/probe-domain.ts': ["export { signal } from '@angular/core';\n", 'harness/boundaries', /pure TypeScript/],
  'src/app/core/probe-core.ts': [
    "export { InvoiceList } from '../features/invoices/invoice-list';\n",
    'harness/boundaries', /cannot depend on features/,
  ],
  'src/app/core/probe-ts-ignore.ts': ["// @ts-ignore\nexport const n: number = 'x';\n", '@typescript-eslint/ban-ts-comment', /./],
  'src/app/core/probe-any.ts': [
    'export const parse = (value: any): string => String(value);\n',
    '@typescript-eslint/no-explicit-any', /./,
  ],
  'src/app/core/probe-skip.spec.ts': [
    "it.skip('x', () => {\n  expect(1 + 1).toBe(2);\n});\n",
    'no-restricted-syntax', /skipped/,
  ],
  'src/app/core/probe-literal.spec.ts': [
    "it('x', () => {\n  expect(true).toBe(true);\n});\n",
    'no-restricted-syntax', /literal always passes/,
  ],
  'src/app/core/probe-skip-option.spec.ts': [
    "it('x', { skip: true }, () => {\n  expect(1 + 1).toBe(2);\n});\n",
    'no-restricted-syntax', /skipped/,
  ],
  'src/app/core/probe-empty-table.spec.ts': [
    "it.each([])('x', () => {\n  expect(1 + 1).toBe(2);\n});\n",
    'no-restricted-syntax', /An empty table/,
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
  // Validators.required is static: it does not depend on this.
  [FEATURE + 'probe-ok-validators.ts']: ["import { Validators } from '@angular/forms';\nexport const rules = [Validators.required, Validators.email];\n"],
  [FEATURE + 'probe-unbound.ts']: [
    'class Counter {\n  count = 0;\n  increment(): void {\n    this.count++;\n  }\n}\nexport const increment = new Counter().increment;\n',
    '@typescript-eslint/unbound-method', /scoping of `this`/,
  ],
  // Material and CDK type the open() options as a class (MatSnackBarConfig) and document the literal.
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

test('ESLint blocks every promised violation and accepts the correct code', async (t) => {
  const files = Object.fromEntries(Object.entries(TS_PROBES).map(([name, [content]]) => [name, content]));
  // A tsconfig alias and a second project in the workspace, which the reference app does not have.
  const support = {
    'tsconfig.json': readFileSync(join(dir, 'tsconfig.json'), 'utf8').replace('"compilerOptions": {', '"compilerOptions": { "paths": { "@app/*": ["./src/app/*"] },'),
    'projects/admin/tsconfig.json': '{ "extends": "../../tsconfig.json", "files": [], "include": ["src/**/*.ts"], "references": [] }',
    'projects/admin/src/app/features/users/page.ts': 'export const page = 1;\n',
  };
  const run = withFiles(dir, { ...files, ...support }, () => {
    assert.notEqual(gate('lint:ts').status, 0, 'npm run lint:ts should fail');
    const args = ['node_modules/eslint/bin/eslint.js', '--format', 'json', ...Object.keys(files)];
    return spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  });
  assert.ok(run.stdout.startsWith('['), output(run));
  const results = JSON.parse(run.stdout);
  for (const [name, [, rule, message]] of Object.entries(TS_PROBES)) {
    await t.test(name, () => {
      // Inline templates come out as results of the same file.
      const messages = results.filter((r) => r.filePath.replaceAll('\\', '/').includes(name)).flatMap((r) => r.messages);
      const found = messages.map((m) => m.ruleId + ': ' + m.message);
      if (!rule) return assert.deepEqual(found, []);
      const hit = messages.some((m) => m.severity === 2 && m.ruleId === rule && message.test(m.message));
      assert.ok(hit, 'expected ' + rule + ' ' + message + ', got: ' + (found.join(' | ') || 'nothing'));
    });
  }
});

test('the ESLint baseline accepts old violations, blocks new ones and only shrinks', async (t) => {
  const old = 'src/app/legacy/old.ts';
  const violation = (name) => `export const ${name} = (value: any): string => String(value);\n`;
  // withFiles restores the project on exit, so the runs happen here and are checked afterwards.
  const runs = withFiles(dir, { [old]: violation('a') + violation('b'), 'eslint-suppressions.json': '{}' }, () => ({
    baseline: gate('lint:baseline'),
    lint: gate('lint:ts'),
    sameFile: withFiles(dir, { [old]: violation('a') + violation('b') + violation('c') }, () => gate('lint:ts')),
    otherFile: withFiles(dir, { 'src/app/legacy/other.ts': violation('c') }, () => gate('lint:ts')),
    ...withFiles(dir, { [old]: violation('a') }, () => ({ stale: gate('lint:ts'), prune: gate('lint:prune'), pruned: gate('lint:ts') })),
    regrown: gate('lint:ts'),
  }));
  const expected = {
    baseline: ['generates the baseline', true],
    lint: ['an old violation passes', true],
    sameFile: ['a new violation in the same file fails', false],
    otherFile: ['a new violation in another file fails', false],
    stale: ['fixing one forces the baseline to shrink', false],
    prune: ['lint:prune shrinks it', true],
    pruned: ['after shrinking, it passes', true],
    regrown: ['the fixed violation cannot come back', false],
  };
  for (const [key, [name, passes]] of Object.entries(expected)) {
    await t.test(name, () => assert.equal(runs[key].status === 0, passes, output(runs[key])));
  }
});

test('a project that did not start with the harness: lint does not flag what is not a violation', async (t) => {
  const tsconfig = JSON.parse(readFileSync(join(dir, 'tsconfig.json'), 'utf8').replace(/\/\*.*?\*\//g, ''));
  const old = { ...tsconfig, files: undefined, references: undefined };
  const oldFormat = { 'tsconfig.json': JSON.stringify(old) };

  await t.test('tsconfig without references: the reference app specs stay clean', () => {
    const run = withFiles(dir, oldFormat, () => gate('lint:ts'));
    assert.equal(run.status, 0, output(run).slice(-3000));
  });
  await t.test('tsconfig without references: a violation in code and in a spec still fails', () => {
    const bad = 'export const parse = (value: any): string => String(value);\n';
    const run = withFiles(dir, { ...oldFormat, 'src/app/probe.ts': bad, 'src/app/probe.spec.ts': bad }, () => gate('lint:ts'));
    assert.notEqual(run.status, 0);
    assert.match(output(run), /probe\.ts/);
    assert.match(output(run), /probe\.spec\.ts/);
    assert.doesNotMatch(output(run), /Parsing error/);
  });
  await t.test('HTML that is not an Angular template (Supabase e-mail) stays out', () => {
    const run = withFiles(dir, { 'supabase/templates/confirm.html': '<p onclick="x()">{{ .Email }}</p>\n' }, () => gate('lint:ts'));
    assert.equal(run.status, 0, output(run).slice(-3000));
  });
  await t.test('code outside the app follows the TypeScript rules, not the Angular ones', () => {
    const files = {
      'worker/tsconfig.json': '{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "preserve", "types": [] }, "include": ["**/*.ts"] }',
      // Generated by `wrangler types`, with an eslint-disable the baseline does not accept suppressing.
      'worker/worker-configuration.d.ts': '/* eslint-disable */\ninterface Env {\n  KEY: string;\n}\n',
      'worker/ok.ts': 'export const ok = (value: string): string => value;\n',
    };
    const good = withFiles(dir, files, () => gate('lint:ts'));
    assert.equal(good.status, 0, output(good).slice(-3000));
    const bad = withFiles(dir, { ...files, 'worker/bad.ts': 'export const parse = (value: any): string => String(value);\n' }, () => gate('lint:ts'));
    assert.match(output(bad), /no-explicit-any/);
    // Code with a tsconfig keeps the rules that depend on types.
    const floating = withFiles(dir, { ...files, 'worker/floating.ts': 'const later = async (): Promise<void> => undefined;\nexport const go = (): void => {\n  later();\n};\n' }, () => gate('lint:ts'));
    assert.match(output(floating), /no-floating-promises/);
  });
  await t.test('TS that no tsconfig includes (Supabase Deno, loose script) follows the rules without types', () => {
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
  await t.test('features in pages/: the boundary applies when the project declares the folder', () => {
    const files = { 'src/app/pages/a/a.ts': 'export const a = 1;\n', 'src/app/pages/b/b.ts': "export { a } from '../a/a';\n" };
    const silent = withFiles(dir, files, () => gate('lint:ts'));
    assert.equal(silent.status, 0, output(silent).slice(-3000));
    const declared = withFiles(dir, { ...files, 'harness.config.json': '{ "features": ["pages"] }' }, () => gate('lint:ts'));
    assert.match(output(declared), /harness\/boundaries/);
  });
  await t.test('e2e importing from another folder passes typecheck', () => {
    const outDir = { ...tsconfig, compilerOptions: { ...tsconfig.compilerOptions, outDir: './dist/out-tsc' } };
    const files = { 'tsconfig.json': JSON.stringify(outDir), 'worker/limits.ts': 'export const LIMIT = 3;\n', 'e2e/probe.spec.ts': "import { LIMIT } from '../worker/limits';\nexport const twice = LIMIT * 2;\n" };
    const run = withFiles(dir, files, () => gate('typecheck'));
    assert.equal(run.status, 0, output(run).slice(-3000));
  });
  await t.test('CRLF from a Windows checkout is not a formatting error', () => {
    const run = withFiles(dir, { 'src/app/probe.ts': 'export const a = 1;\r\nexport const b = 2;\r\n' }, () => gate('format:check'));
    assert.equal(run.status, 0, output(run));
  });
});

// ------------------------------------------------------------------------------------------------- Stylelint

const CSS_PROBES = {
  'hex color': ['color: #ff0000;', /color-no-hex/],
  'named color': ['color: red;', /color-named/],
  'color function': ['background: rgb(0 0 0 / 50%);', /function-disallowed-list/],
  'primitive token in color': ['color: var(--color-blue-600);', /allowed-list/],
  'primitive token in shorthand': ['border: 1px solid var(--color-neutral-200);', /disallowed-list/],
  'loose px in padding': ['padding: 13px;', /allowed-list/],
  'semantic tokens': [
    'margin: 0 auto;\n  padding: var(--space-2) var(--space-4);\n  border: 1px solid var(--color-border-subtle);\n  color: var(--color-text-default);',
    null,
  ],
};

test('Stylelint blocks raw values and primitive tokens, and accepts semantic ones', async (t) => {
  for (const [name, [declaration, rule]] of Object.entries(CSS_PROBES)) {
    await t.test(name, () => {
      const run = withFiles(dir, { 'src/app/probe.css': `.probe {\n  ${declaration}\n}\n` }, () => gate('lint:css'));
      if (rule) assert.match(output(run), rule);
      assert.equal(run.status === 0, rule === null, output(run));
    });
  }
});

test('Stylelint uses the tokens the project declares in harness.config.json', async (t) => {
  // Adds to the defaults, because the reference app CSS uses the harness tokens.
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
  await t.test('the file that defines the tokens may have a raw color', () => {
    const run = withFiles(dir, { ...config, 'src/styles/theme.css': ':root {\n  --text: #112233;\n}\n' }, () => gate('lint:css'));
    assert.equal(run.status, 0, output(run));
  });
});

test('Stylelint accepts kebab-case and BEM classes, and blocks the rest', async (t) => {
  for (const [name, passes] of [['card-title', true], ['btn--ink', true], ['card__title', true], ['card__title--big', true], ['cardTitle', false], ['Card', false], ['card__', false]]) {
    await t.test('.' + name, () => {
      const run = withFiles(dir, { 'src/app/probe.css': `.${name} {\n  display: block;\n}\n` }, () => gate('lint:css'));
      assert.equal(run.status === 0, passes, output(run));
    });
  }
});

test('the Stylelint baseline accepts old violations and blocks new ones', async (t) => {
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

// -------------------------------------------------------------------------------------------- generated code

test('generated code stays out of lint in any project; the same code outside src/gen fails', async (t) => {
  const bad = {
    'lint:ts': ['api.ts', 'export const parse = (value: any): string => String(value);\n'],
    'lint:css': ['api.css', '.probe {\n  color: #ff0000;\n}\n'],
    'format:check': ['api.ts', 'export const a   = 1\n'],
  };
  // format:check also reads this file: it must be in Prettier format.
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
        assert.notEqual(handwritten.status, 0, 'the control must fail');
        assert.match(output(handwritten), /api\.(ts|css)/);
      });
    }
  }
});

// ---------------------------------------------------------------------------------------------- other gates

const INVALID = {
  'non-standard formatting': ['format:check', { 'src/app/probe.ts': 'export const a   = 1\n' }, /probe\.ts/],
  'raw color in a template': ['lint:raw', { 'src/app/probe.html': '<p style="color: #123456">x</p>\n' }, /probe\.html/],
  'type error': ['typecheck', { 'src/app/probe.ts': "export const n: number = 'x';\n" }, /probe\.ts/],
  'unchecked index': ['typecheck', { 'src/app/probe.ts': 'export const f = (a: string[]): string => a[0];\n' }, /probe\.ts/],
  'type error in a spec': ['typecheck', { 'src/app/probe.spec.ts': "export const n: number = 'x';\n" }, /probe\.spec\.ts/],
  'type error in a template': [
    'typecheck',
    { 'src/app/probe.ts': component('  readonly name = 1;', { meta: "template: '{{ name.foo }}'" }) },
    /foo/,
  ],
  'red test': ['test:ci', { 'src/app/probe.spec.ts': "it('x', () => {\n  expect([1].length).toBe(2);\n});\n" }, /probe\.spec\.ts/],
};

test('the other gates fail', async (t) => {
  for (const [name, [script, files, pattern]] of Object.entries(INVALID)) {
    await t.test(script + ': ' + name, () => {
      const run = withFiles(dir, files, () => gate(script));
      assert.notEqual(run.status, 0, output(run));
      assert.match(output(run), pattern);
    });
  }
  await t.test('build:prod: component CSS over budget', () => {
    const css = FEATURE + 'ui/invoice-table.css';
    const bulk = Array.from({ length: 400 }, (_, i) => `.bulk-${i} { inline-size: ${i}px; }`).join('\n');
    const run = withFiles(dir, { [css]: readFileSync(join(dir, css), 'utf8') + bulk }, () => gate('build:prod'));
    assert.notEqual(run.status, 0, output(run));
    assert.match(output(run), /budget/i);
  });
});
