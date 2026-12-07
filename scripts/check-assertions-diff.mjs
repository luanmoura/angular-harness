#!/usr/bin/env node
// Gate de CI anti-reward-hacking. Compara CADA spec entre a base do PR e o head e reprova se algum passou a verificar
// menos: expect() removido, enfraquecido ou que não executa, tautologia, teste pulado, spec apagado ou axe sem waiver.
// Asserções novas em um arquivo não compensam as removidas de outro.
// Reprova também código novo com comportamento (componente, diretiva, pipe, adapter, domínio) sem spec ao lado.
// Mudança legítima: outra pessoa aplica a label "assertions-approved", que vale só para o commit atual (assertions.yml).
// Uso: node scripts/check-assertions-diff.mjs origin/main HEAD

import { spawnSync } from 'node:child_process';
import { stripComments, unwaivedAxeBypasses, weakenings } from '../.claude/hooks/lib/spec-analysis.mjs';

const [base = 'origin/main', head = 'HEAD'] = process.argv.slice(2);

function git(...args) {
  const run = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) {
    console.error('check-assertions-diff: git ' + args.join(' ') + ' falhou: ' + (run.stderr || run.error?.message || '').trim());
    process.exit(1);
  }
  return run.stdout;
}

const ancestor = git('merge-base', base, head).trim();
const changes = git('diff', '--name-status', '-M', '-z', ancestor, head, '--', '*.spec.ts', '*.test.ts').split('\0').filter(Boolean);

const violations = [];
let checked = 0;
while (changes.length > 0) {
  const status = changes.shift();
  const oldPath = changes.shift();
  const newPath = /^[RC]/.test(status) ? changes.shift() : oldPath;
  checked++;

  const before = status === 'A' ? '' : git('show', ancestor + ':' + oldPath);
  if (status === 'D') {
    violations.push(oldPath + ': spec apagado');
    continue;
  }
  const after = git('show', head + ':' + newPath);
  for (const reason of weakenings(before, after, newPath)) violations.push(newPath + ': ' + reason);

  const known = unwaivedAxeBypasses(before).map((b) => b.text);
  for (const { line, text } of unwaivedAxeBypasses(after)) {
    if (!known.includes(text)) violations.push(newPath + ':' + line + ': exceção de axe sem "// a11y-waiver: #<issue>"');
  }
}

const NO_SPEC_NEEDED = /(?:^|\/)(?:gen|legacy|environments|testing)\/|\.(?:spec|test|d|model|routes|config|stories)\.ts$/i;
const testable = (file, code) =>
  /@(?:Component|Directive|Pipe)\s*\(/.test(code) || /\.adapter\.ts$/i.test(file) || (/(?:^|\/)core\/domain\//i.test(file) && /\bfunction\b|\bclass\b|=>/.test(code));

const added = git('diff', '--name-only', '--diff-filter=A', '-M', '-z', ancestor, head, '--', '*.ts').split('\0').filter(Boolean);
const candidates = added.filter((file) => /^(?:src|libs|projects|apps)\//.test(file) && !NO_SPEC_NEEDED.test(file));
const specs = candidates.length ? git('ls-tree', '-r', '--name-only', '-z', head).split('\0').filter((file) => /\.(?:spec|test)\.ts$/.test(file)) : [];
for (const file of candidates) {
  const stem = file.replace(/ts$/, '');
  if (specs.some((spec) => spec.startsWith(stem))) continue;
  if (testable(file, stripComments(git('show', head + ':' + file), { maskLiterals: true }))) violations.push(file + ': código novo sem spec ao lado (' + stem + 'spec.ts)');
}

if (violations.length === 0) {
  console.log('check-assertions-diff OK (' + checked + ' spec(s) alterado(s), nenhum enfraquecido).');
} else if (process.env.ASSERTIONS_APPROVED === 'true') {
  console.log('check-assertions-diff: mudanças aprovadas por humano (label assertions-approved):\n- ' + violations.join('\n- '));
} else {
  console.error('check-assertions-diff REPROVOU o PR:\n- ' + violations.join('\n- ') + '\nSe for intencional, outra pessoa deve revisar os specs e aplicar a label "assertions-approved" (se ela já está no PR, retire e aplique de novo).');
  process.exit(1);
}
