#!/usr/bin/env node
// Reprova cores cruas em .ts e .html (o Stylelint cobre .css/.scss). Ignora specs, stories, tokens e código gerado,
// e os arquivos que o projeto declara em rawColors (cor que é dado, como a de um arquivo exportado, e não estilo da tela).

import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { findRawColors } from './lib/raw-colors.mjs';
import { harnessConfig, SOURCE_ROOTS, walkFiles } from './lib/project.mjs';

const allowed = harnessConfig().rawColors;
const hits = [];
for (const root of SOURCE_ROOTS) {
  for (const file of walkFiles('.', root)) {
    const ext = extname(file);
    if (!['.ts', '.html'].includes(ext) || /\.(spec|stories)\.ts$/.test(file)) continue;
    if (allowed.some((entry) => (entry.endsWith('/') ? file.startsWith(entry) : file === entry))) continue;
    for (const { line, text } of findRawColors(readFileSync(file, 'utf8'), ext)) hits.push(file + ':' + line + '  ' + text);
  }
}

if (hits.length > 0) {
  const more = hits.length > 50 ? '\n... e mais ' + (hits.length - 50) : '';
  console.error('Cores cruas fora de tokens (use var(--color-*)):\n' + hits.slice(0, 50).join('\n') + more);
  process.exit(1);
}
console.log('check-raw-values OK (nenhuma cor crua em .ts/.html).');
