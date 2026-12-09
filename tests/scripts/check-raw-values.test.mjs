// Raw colors in .ts/.html, without mistaking entities, anchors and issue numbers for colors.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runNode, tempProject } from '../helpers.mjs';

const check = (t, name, content) => runNode('scripts/check-raw-values.mjs', [], { cwd: tempProject(t, { [name]: content }) });

test('flags raw colors', async (t) => {
  const cases = {
    'literal in TS': ['src/a.ts', "const color = '#ff0000';"],
    'short hex in TS': ['src/a.ts', 'const color = "#fff";'],
    'styles inline': ['src/a.ts', 'styles: `p { color: #ff0000; }`'],
    'rgb in TS': ['src/a.ts', "const color = 'rgb(0, 0, 0)';"],
    'oklch in TS': ['src/a.ts', "const color = 'oklch(0.7 0.1 200)';"],
    'style in the template': ['src/a.html', '<p style="color: #ff0000">x</p>'],
    'style binding': ['src/a.html', '<p [style.color]="\'#ff0000\'">x</p>'],
    'SVG attribute': ['src/a.html', '<path fill="#ff0000" />'],
    'an unrelated meta does not hide the line': ['src/a.html', '<meta name="theme-color" content="#fff" /><p style="color: #ff0000">x</p>'],
    'in libs/': ['libs/ui/a.ts', "const color = '#ff0000';"],
  };
  for (const [name, [file, content]] of Object.entries(cases)) {
    await t.test(name, () => {
      const run = check(t, file, content);
      assert.equal(run.status, 1);
      assert.match(run.stderr, new RegExp(file.replaceAll('/', '\\/') + ':1'));
    });
  }
});

test('does not flag what is not a color', async (t) => {
  const cases = {
    'HTML entity': ['src/a.html', '<p>&#8217; &#169;</p>'],
    'hexadecimal anchor': ['src/a.html', '<a href="#facade">x</a> <a routerLink="." fragment="decade">y</a>'],
    'text with a number': ['src/a.html', '<p>Order: #123456</p>'],
    'theme-color, which does not accept var()': ['src/index.html', '<meta name="theme-color" content="#15243b" />'],
    'template reference': ['src/a.html', '<input #add />'],
    'issue in a comment': ['src/a.ts', '// TODO: see issue #1234\n/* #fff */ const a = 1;'],
    'HTML comment': ['src/a.html', '<!-- old color: #ff0000 -->'],
    'private field': ['src/a.ts', 'class A { #add = 1; get x() { return this.#add; } }'],
    'spec': ['src/a.spec.ts', "const color = '#ff0000';"],
    generated: ['src/gen/a.ts', "const color = '#ff0000';"],
  };
  for (const [name, [file, content]] of Object.entries(cases)) {
    await t.test(name, () => {
      const run = check(t, file, content);
      assert.equal(run.status, 0, run.stderr);
    });
  }
});

test('rawColors allows only the declared file or folder', async (t) => {
  const files = { 'src/app/kindle/page.ts': "const color = '#fff';", 'src/app/menu.ts': "const color = '#fff';" };
  const run = (t, rawColors) => runNode('scripts/check-raw-values.mjs', [], { cwd: tempProject(t, { ...files, 'harness.config.json': { rawColors } }) });
  for (const entry of ['src/app/kindle/page.ts', 'src/app/kindle/']) {
    await t.test(entry, (t) => {
      const r = run(t, [entry]);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /src\/app\/menu\.ts/);
      assert.doesNotMatch(r.stderr, /kindle/);
    });
  }
  await t.test('a partial name prefix is an error', (t) => assert.match(run(t, ['src/app/kin']).stderr, /rawColors.*src\/app\/kin/));
});
