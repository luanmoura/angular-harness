#!/usr/bin/env node
// Typecheck de todos os projetos TypeScript do workspace, incluindo templates Angular (ngc).
// Por que não `tsc --noEmit`: o tsconfig.json gerado pelo Angular CLI tem "files": [] e só "references",
// então esse comando não checa nenhum arquivo e sempre passa.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { posix } from 'node:path';
import { readJsonc, walkFiles } from './lib/project.mjs';

const NGC = 'node_modules/@angular/compiler-cli/bundles/src/bin/ngc.js';
const TSC = 'node_modules/typescript/bin/tsc';

function angularProjects() {
  const found = new Set();
  const references = existsSync('tsconfig.json') ? (readJsonc('tsconfig.json').references ?? []) : [];
  for (const { path } of references) found.add(posix.normalize(path.endsWith('.json') ? path : path + '/tsconfig.json'));
  const isProject = /(?:^|\/)tsconfig\.(?:app|lib|spec)\.json$/;
  for (const file of ['tsconfig.app.json', 'tsconfig.spec.json']) if (existsSync(file)) found.add(file);
  for (const root of ['projects', 'apps', 'libs']) for (const file of walkFiles('.', root)) if (isProject.test(file)) found.add(file);
  return [...found];
}

const jobs = angularProjects().map((project) => ({ compiler: NGC, project }));
if (existsSync('e2e/tsconfig.json')) jobs.push({ compiler: TSC, project: 'e2e/tsconfig.json' });

if (!jobs.some((job) => job.compiler === NGC)) {
  console.error('typecheck: nenhum projeto encontrado (esperava references em tsconfig.json ou tsconfig.app.json).');
  process.exit(1);
}

const failed = [];
for (const { compiler, project } of jobs) {
  if (!existsSync(compiler)) {
    console.error('typecheck: ' + compiler + ' não encontrado. Rode npm ci.');
    process.exit(1);
  }
  const run = spawnSync(process.execPath, [compiler, '-p', project, '--noEmit'], { stdio: 'inherit' });
  if (run.status !== 0) failed.push(project);
}

if (failed.length > 0) {
  console.error('typecheck REPROVOU: ' + failed.join(', '));
  process.exit(1);
}
console.log('typecheck OK (' + jobs.map((job) => job.project).join(', ') + ').');
