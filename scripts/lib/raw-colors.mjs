// Raw color detection in .ts and .html. CSS/SCSS is up to Stylelint.
// Only counts contexts where the value really is a color: a whole literal, a CSS declaration or a color function.

import { stripComments } from '../../.claude/hooks/lib/spec-analysis.mjs';

const HEX = '#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![0-9a-z_-])';
const CSS_PROPERTY = '(?:color|background|border|outline|fill|stroke|shadow|caret|accent|decoration)';
const COLOR_FUNCTION = /\b(?:rgba?|hsla?|hwb|oklab|oklch|lab|lch)\(\s*[\d.]/i;
const LITERAL = new RegExp('([\'"`])' + HEX + '\\1', 'i');
const DECLARATION = new RegExp(CSS_PROPERTY + '[\\w-]*\\s*:[^;{}<>\\n]*' + HEX, 'i');
const NOT_COLOR_ATTRIBUTES = /\s(?:href|xlink:href|routerLink|fragment|id|for|aria-[\w-]+)\s*=\s*(?:"[^"]*"|'[^']*')/gi;
/** The browser reads these colors outside CSS: var() does not work in them. */
const META_COLOR = /<meta\b[^>]*\bname=["'](?:theme-color|msapplication-TileColor)["'][^>]*>/gi;

const blank = (text) => text.replace(/[^\n]/g, ' ');

/** Returns [{ line, text }] for the lines that contain a raw color. */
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
