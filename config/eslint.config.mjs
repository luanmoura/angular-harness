// @ts-check
// ESLint flat config: Angular 22 + type-checked TypeScript + harness guards (eslint/harness-rules.mjs).
// Note: in flat config, a later block REPLACES the no-restricted-syntax of an earlier one; that is why the lists are combined.
import eslint from '@eslint/js';
import angular from 'angular-eslint';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import harness, { APP_SYNTAX, SPEC_SYNTAX, UI_SYNTAX } from './eslint/harness-rules.mjs';
import { untypedFiles } from './eslint/untyped.mjs';
import { harnessConfig, typedProjects } from './scripts/lib/project.mjs';

const { features } = harnessConfig(import.meta.dirname);
const projects = typedProjects(import.meta.dirname);
const untyped = untypedFiles(import.meta.dirname);

export default defineConfig(
  {
    ignores: [
      'dist/**',
      '.angular/**',
      'coverage/**',
      'reports/**',
      'playwright-report/**',
      'test-results/**',
      '**/src/gen/**',
      '**/worker-configuration.d.ts', // gerado por wrangler types
      '.claude/worktrees/**',
      '**/*.{js,mjs,cjs}',
      '*.config.ts',
    ],
  },
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
  },
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // Validators.required and other statics do not depend on this.
      '@typescript-eslint/unbound-method': ['error', { ignoreStatic: true }],
      // Material and CDK type the open() options as a class (MatDialogConfig) and document the object literal.
      '@typescript-eslint/no-unsafe-class-instance-assignment': 'off',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          'ts-expect-error': 'allow-with-description',
          'ts-ignore': true,
          'ts-nocheck': true,
          minimumDescriptionLength: 10,
        },
      ],
    },
  },
  // tsconfig.json without references (projects older than Angular 20): each file uses the project that includes it.
  ...(projects
    ? [
        {
          files: ['{src,libs,projects,apps}/**/*.ts'],
          languageOptions: { parserOptions: { projectService: false, project: projects } },
        },
      ]
    : []),
  // Only the app code is Angular: worker/, e2e/ and supabase/ follow only the TypeScript rules above.
  {
    files: ['{src,libs,projects,apps}/**/*.ts'],
    extends: [angular.configs.tsRecommended],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        { type: 'attribute', prefix: ['app', 'ds'], style: 'camelCase' },
      ],
      '@angular-eslint/component-selector': [
        'error',
        { type: 'element', prefix: ['app', 'ds'], style: 'kebab-case' },
      ],
      '@angular-eslint/prefer-signals': 'error',
      '@angular-eslint/prefer-output-emitter-ref': 'error',
      '@angular-eslint/prefer-output-readonly': 'error',
    },
  },
  {
    files: ['{src,libs,projects,apps}/**/*.ts'],
    ignores: ['**/src/app/legacy/**', '**/*.spec.ts'],
    plugins: { harness },
    rules: {
      'harness/boundaries': ['error', { features }],
      'harness/timers': 'error',
      'no-restricted-syntax': ['error', ...APP_SYNTAX],
    },
  },
  {
    files: ['**/src/app/**/ui/**/*.ts'],
    ignores: ['**/src/app/legacy/**', '**/*.spec.ts'],
    rules: { 'no-restricted-syntax': ['error', ...APP_SYNTAX, ...UI_SYNTAX] },
  },
  {
    files: ['**/*.spec.ts'],
    rules: { 'no-restricted-syntax': ['error', ...SPEC_SYNTAX] },
  },
  // .ts that no tsconfig includes (Supabase Deno, loose script): rules without types instead of a parsing error.
  ...(untyped.length > 0 ? [{ files: untyped, extends: [tseslint.configs.disableTypeChecked] }] : []),
  {
    files: ['{src,libs,projects,apps}/**/*.html'],
    ignores: ['**/src/index.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: {
      '@angular-eslint/template/prefer-control-flow': 'error',
      '@angular-eslint/template/button-has-type': 'error',
      '@angular-eslint/template/no-inline-styles': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: 'BoundAttribute[name=/^(innerHTML|outerHTML)$/]',
          message: 'Prefer {{ }} to [innerHTML]. Dynamic HTML requires a security review.',
        },
      ],
    },
  },
);
