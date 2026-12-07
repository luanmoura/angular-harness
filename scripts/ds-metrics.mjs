#!/usr/bin/env node
// Métricas de adoção do Design System. Acompanhe a tendência por sprint; meta de valores crus = 0 fora de tokens.

import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { findRawColors } from './lib/raw-colors.mjs';
import { SOURCE_ROOTS, walkFiles } from './lib/project.mjs';

const DECLARATION = /^\s*(?:color|background(?:-color)?|padding|margin|gap|border-radius|font-size)(?:-\w+)*\s*:(.*)/;
const RAW_CSS = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/i;

const total = { raw: 0, declarations: 0, tokens: 0, buttons: 0, dsButtons: 0 };
const count = (text, re) => (text.match(re) ?? []).length;

for (const root of SOURCE_ROOTS) {
  for (const file of walkFiles('.', root)) {
    const ext = extname(file);
    if (!['.css', '.scss', '.ts', '.html'].includes(ext) || /\.(spec|stories)\.ts$|tokens[^/]*\.css$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');

    if (ext === '.css' || ext === '.scss') {
      for (const line of text.split(/\r?\n/)) {
        if (RAW_CSS.test(line)) total.raw++;
        const value = DECLARATION.exec(line)?.[1];
        if (value === undefined) continue;
        total.declarations++;
        if (value.includes('var(--')) total.tokens++;
      }
    } else {
      total.raw += findRawColors(text, ext).length;
    }
    if (ext === '.html') {
      total.buttons += count(text, /<button\b/g);
      total.dsButtons += count(text, /<button\b[^>]*\bds-button\b/gi) + count(text, /<button\b[^>]*\bdsButton\b/g);
    }
  }
}

const percent = (part, whole) => part + '/' + whole + ' (' + (whole ? ((part / whole) * 100).toFixed(1) + '%' : 'n/a') + ')';
console.log('Design System Metrics');
console.log('- Valores crus (meta 0): ' + total.raw);
console.log('- Cobertura de tokens CSS: ' + percent(total.tokens, total.declarations));
console.log('- Adoção do botão do DS: ' + percent(total.dsButtons, total.buttons));
