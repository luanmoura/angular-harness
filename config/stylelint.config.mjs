// Only semantic tokens in components: rejects raw colors, loose px and primitive tokens (--color-blue-600).
// The accepted names live in harness.config.json; when you create a new semantic family in tokens/, add it there.
import { harnessConfig, tokenPattern } from './scripts/lib/project.mjs';

const { tokens, tokenFiles } = harnessConfig(import.meta.dirname);
const variable = (family) => 'var[(]--' + tokenPattern(tokens[family]) + '[)]';
const COLOR = `/^${variable('color')}$/`;
/** kebab-case or BEM: card-title, card__title, card__title--big. */
const WORD = '[a-z][a-z0-9]*(-[a-z0-9]+)*';
const CLASS_NAME = `^${WORD}(__[a-z0-9]+(-[a-z0-9]+)*)?(--[a-z0-9]+(-[a-z0-9]+)*)?$`;
const KEYWORDS = ['transparent', 'currentcolor', 'inherit', 'none'];

/** @type {import('stylelint').Config} */
export default {
  extends: ['stylelint-config-standard'],
  ignoreFiles: ['dist/**', 'coverage/**', '**/src/gen/**'],
  reportNeedlessDisables: true,
  rules: {
    'selector-class-pattern': [CLASS_NAME, { message: 'Name the class in kebab-case or BEM (block__element--modifier).' }],
    'color-no-hex': true,
    'color-named': 'never',
    'function-disallowed-list': ['/^(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix)$/'],
    'declaration-property-value-allowed-list': {
      '/^(color|background-color|border(-.+)?-color|outline-color|fill|stroke)$/': [COLOR, ...KEYWORDS],
      '/^(margin|padding|gap|row-gap|column-gap)(-.+)?$/': [`/^((${variable('space')}|0|auto) ?)+$/`],
      '/^border(-.+)?-radius$/': [`/^((${variable('radius')}|0) ?)+$/`, 'inherit'],
      'font-size': [`/^${variable('fontSize')}$/`, 'inherit'],
    },
    'declaration-property-value-disallowed-list': {
      '/^(background|border|border-.+|outline|box-shadow)$/': [`/--${tokenPattern(tokens.primitive)}/`],
    },
  },
  overrides: [
    { files: ['**/*.scss'], customSyntax: 'postcss-scss', rules: { 'at-rule-no-unknown': null } },
    {
      files: tokenFiles,
      rules: {
        'color-no-hex': null,
        'color-named': null,
        'function-disallowed-list': null,
        'declaration-property-value-allowed-list': null,
        'declaration-property-value-disallowed-list': null,
        'custom-property-empty-line-before': null,
        'color-hex-length': null,
      },
    },
  ],
};
