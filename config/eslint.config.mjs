// @ts-check
// ESLint flat config: Angular 22 + TypeScript type-checked + travas do harness (eslint/harness-rules.mjs).
// Atenção: no flat config, um bloco posterior SUBSTITUI no-restricted-syntax do anterior; por isso as listas são somadas.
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
      // Validators.required e outros estáticos não dependem de this.
      '@typescript-eslint/unbound-method': ['error', { ignoreStatic: true }],
      // Material e CDK tipam as opções de open() como classe (MatDialogConfig) e documentam o objeto literal.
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
  // tsconfig.json sem references (projetos anteriores ao Angular 20): cada arquivo usa o projeto que o inclui.
  ...(projects
    ? [
        {
          files: ['{src,libs,projects,apps}/**/*.ts'],
          languageOptions: { parserOptions: { projectService: false, project: projects } },
        },
      ]
    : []),
  // Só o código do app é Angular: worker/, e2e/ e supabase/ seguem apenas as regras de TypeScript acima.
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
  // .ts que nenhum tsconfig inclui (Deno do Supabase, script solto): regras sem tipos, em vez de erro de parsing.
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
          message: 'Prefira {{ }} a [innerHTML]. HTML dinâmico exige revisão de segurança.',
        },
      ],
    },
  },
);
