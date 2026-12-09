// Só tokens semânticos em componentes: reprova cores cruas, px soltos e tokens primitivos (--color-blue-600).
// Os nomes aceitos ficam em harness.config.json; ao criar uma família semântica nova em tokens/, inclua-a lá.
import { harnessConfig, tokenPattern } from './scripts/lib/project.mjs';

const { tokens, tokenFiles } = harnessConfig(import.meta.dirname);
const variable = (family) => 'var[(]--' + tokenPattern(tokens[family]) + '[)]';
const COLOR = `/^${variable('color')}$/`;
/** kebab-case ou BEM: card-title, card__title, card__title--big. */
const WORD = '[a-z][a-z0-9]*(-[a-z0-9]+)*';
const CLASS_NAME = `^${WORD}(__[a-z0-9]+(-[a-z0-9]+)*)?(--[a-z0-9]+(-[a-z0-9]+)*)?$`;
const KEYWORDS = ['transparent', 'currentcolor', 'inherit', 'none'];

/** @type {import('stylelint').Config} */
export default {
  extends: ['stylelint-config-standard'],
  ignoreFiles: ['dist/**', 'coverage/**', '**/src/gen/**'],
  reportNeedlessDisables: true,
  rules: {
    'selector-class-pattern': [CLASS_NAME, { message: 'Nomeie a classe em kebab-case ou BEM (bloco__elemento--variação).' }],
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
