// @ts-check
// ESLint flat config: Angular 22 + TypeScript type-checked + travas do harness (eslint/harness-rules.mjs).
// Atenção: no flat config, um bloco posterior SUBSTITUI no-restricted-syntax do anterior; por isso as listas são somadas.
import eslint from '@eslint/js';
import angular from 'angular-eslint';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import harness, { APP_SYNTAX, SPEC_SYNTAX, UI_SYNTAX } from './eslint/harness-rules.mjs';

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
      angular.configs.tsRecommended,
    ],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    processor: angular.processInlineTemplates,
    plugins: { harness },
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
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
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
  {
    files: ['{src,libs,projects,apps}/**/*.ts'],
    ignores: ['**/src/app/legacy/**', '**/*.spec.ts'],
    rules: {
      'harness/boundaries': 'error',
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
  {
    files: ['**/*.html'],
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
          message: 'Prefira {{ }} a [innerHTML]. HTML dinâmico exige revisão de segurança.',
        },
      ],
    },
  },
);
