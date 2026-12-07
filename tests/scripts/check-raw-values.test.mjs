// Cores cruas em .ts/.html, sem confundir entidades, âncoras e números de issue com cores.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runNode, tempProject } from '../helpers.mjs';

const check = (t, name, content) => runNode('scripts/check-raw-values.mjs', [], { cwd: tempProject(t, { [name]: content }) });

test('aponta cores cruas', async (t) => {
  const cases = {
    'literal em TS': ['src/a.ts', "const cor = '#ff0000';"],
    'hex curto em TS': ['src/a.ts', 'const cor = "#fff";'],
    'styles inline': ['src/a.ts', 'styles: `p { color: #ff0000; }`'],
    'rgb em TS': ['src/a.ts', "const cor = 'rgb(0, 0, 0)';"],
    'oklch em TS': ['src/a.ts', "const cor = 'oklch(0.7 0.1 200)';"],
    'style no template': ['src/a.html', '<p style="color: #ff0000">x</p>'],
    'binding de style': ['src/a.html', '<p [style.color]="\'#ff0000\'">x</p>'],
    'atributo de SVG': ['src/a.html', '<path fill="#ff0000" />'],
    'em libs/': ['libs/ui/a.ts', "const cor = '#ff0000';"],
  };
  for (const [name, [file, content]] of Object.entries(cases)) {
    await t.test(name, () => {
      const run = check(t, file, content);
      assert.equal(run.status, 1);
      assert.match(run.stderr, new RegExp(file.replaceAll('/', '\\/') + ':1'));
    });
  }
});

test('não aponta o que não é cor', async (t) => {
  const cases = {
    'entidade HTML': ['src/a.html', '<p>&#8217; &#169;</p>'],
    'âncora hexadecimal': ['src/a.html', '<a href="#facade">x</a> <a routerLink="." fragment="decade">y</a>'],
    'texto com número': ['src/a.html', '<p>Pedido: #123456</p>'],
    'referência de template': ['src/a.html', '<input #add />'],
    'issue em comentário': ['src/a.ts', '// TODO: ver issue #1234\n/* #fff */ const a = 1;'],
    'comentário HTML': ['src/a.html', '<!-- cor antiga: #ff0000 -->'],
    'campo privado': ['src/a.ts', 'class A { #add = 1; get x() { return this.#add; } }'],
    'spec': ['src/a.spec.ts', "const cor = '#ff0000';"],
    gerado: ['src/gen/a.ts', "const cor = '#ff0000';"],
  };
  for (const [name, [file, content]] of Object.entries(cases)) {
    await t.test(name, () => {
      const run = check(t, file, content);
      assert.equal(run.status, 0, run.stderr);
    });
  }
});
