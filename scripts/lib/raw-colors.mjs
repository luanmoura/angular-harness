// Detecção de cores cruas em .ts e .html. CSS/SCSS é responsabilidade do Stylelint.
// Só considera contextos em que o valor é de fato uma cor: literal inteiro, declaração CSS ou função de cor.

import { stripComments } from '../../.claude/hooks/lib/spec-analysis.mjs';

const HEX = '#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![0-9a-z_-])';
const CSS_PROPERTY = '(?:color|background|border|outline|fill|stroke|shadow|caret|accent|decoration)';
const COLOR_FUNCTION = /\b(?:rgba?|hsla?|hwb|oklab|oklch|lab|lch)\(\s*[\d.]/i;
const LITERAL = new RegExp('([\'"`])' + HEX + '\\1', 'i');
const DECLARATION = new RegExp(CSS_PROPERTY + '[\\w-]*\\s*:[^;{}<>\\n]*' + HEX, 'i');
const NOT_COLOR_ATTRIBUTES = /\s(?:href|xlink:href|routerLink|fragment|id|for|aria-[\w-]+)\s*=\s*(?:"[^"]*"|'[^']*')/gi;
/** O navegador lê estas cores fora do CSS: var() não funciona nelas. */
const META_COLOR = /<meta\b[^>]*\bname=["'](?:theme-color|msapplication-TileColor)["'][^>]*>/gi;

const blank = (text) => text.replace(/[^\n]/g, ' ');

/** Devolve [{ line, text }] com as linhas que contêm cor crua. */
export function findRawColors(source, extension) {
  const code = extension === '.html'
    ? source.replace(/<!--[\s\S]*?-->/g, blank).replace(/&#\w+;/g, blank).replace(META_COLOR, blank).replace(NOT_COLOR_ATTRIBUTES, blank)
    : stripComments(source);
  const original = source.split(/\r?\n/);
  return code
    .split(/\r?\n/)
    .map((line, i) => ({ line: i + 1, text: original[i]?.trim() ?? '', hit: LITERAL.test(line) || DECLARATION.test(line) || COLOR_FUNCTION.test(line) }))
    .filter(({ hit }) => hit)
    .map(({ line, text }) => ({ line, text }));
}
