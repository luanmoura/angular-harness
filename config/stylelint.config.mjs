// Só tokens semânticos em componentes: reprova cores cruas, px soltos e tokens primitivos (--color-blue-600).
// Os nomes aceitos acompanham tokens/*.tokens.json; ao criar uma família semântica nova, inclua-a em COLOR.

const COLOR = '/^var[(]--(color-(action|text|surface|border|feedback)-[a-z-]+|button-[a-z-]+)[)]$/';
const KEYWORDS = ['transparent', 'currentcolor', 'inherit', 'none'];

/** @type {import('stylelint').Config} */
export default {
  extends: ['stylelint-config-standard'],
  ignoreFiles: ['dist/**', 'coverage/**', '**/src/gen/**'],
  reportNeedlessDisables: true,
  rules: {
    'color-no-hex': true,
    'color-named': 'never',
    'function-disallowed-list': ['/^(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix)$/'],
    'declaration-property-value-allowed-list': {
      '/^(color|background-color|border(-.+)?-color|outline-color|fill|stroke)$/': [COLOR, ...KEYWORDS],
      '/^(margin|padding|gap|row-gap|column-gap)(-.+)?$/': ['/^((var[(]--space-[1-8][)]|0|auto) ?)+$/'],
      '/^border(-.+)?-radius$/': ['/^((var[(]--radius-(sm|md|lg|full)[)]|0) ?)+$/'],
      'font-size': ['/^var[(]--font-size-(sm|md|lg|xl)[)]$/', 'inherit'],
    },
    'declaration-property-value-disallowed-list': {
      '/^(background|border|border-.+|outline|box-shadow)$/': ['/--color-(blue|neutral|red|green)-/'],
    },
  },
  overrides: [
    { files: ['**/*.scss'], customSyntax: 'postcss-scss', rules: { 'at-rule-no-unknown': null } },
    {
      files: ['**/design-tokens/**/*.css', 'src/styles/tokens*.css'],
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
