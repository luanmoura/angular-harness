#!/usr/bin/env node
// Rejects raw colors in .ts and .html (Stylelint covers .css/.scss). Skips specs, stories, tokens and generated code,
// and the files the project declares in rawColors (color that is data, such as in an exported file, not screen style).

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
  const more = hits.length > 50 ? '\n... and ' + (hits.length - 50) + ' more' : '';
  console.error('Raw colors outside tokens (use var(--color-*)):\n' + hits.slice(0, 50).join('\n') + more);
  process.exit(1);
}
console.log('check-raw-values OK (no raw color in .ts/.html).');
