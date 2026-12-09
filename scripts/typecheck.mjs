#!/usr/bin/env node
// Typecheck of every TypeScript project in the workspace, Angular templates included (ngc).
// Why not `tsc --noEmit`: the tsconfig.json the Angular CLI generates has "files": [] and only "references",
// so that command checks no file and always passes.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { angularProjects } from './lib/project.mjs';

const NGC = 'node_modules/@angular/compiler-cli/bundles/src/bin/ngc.js';
const TSC = 'node_modules/typescript/bin/tsc';

const jobs = angularProjects().map((project) => ({ compiler: NGC, project }));
if (existsSync('e2e/tsconfig.json')) jobs.push({ compiler: TSC, project: 'e2e/tsconfig.json' });

if (!jobs.some((job) => job.compiler === NGC)) {
  console.error('typecheck: no project found (expected references in tsconfig.json, or tsconfig.app.json).');
  process.exit(1);
}

const failed = [];
for (const { compiler, project } of jobs) {
  if (!existsSync(compiler)) {
    console.error('typecheck: ' + compiler + ' not found. Run npm ci.');
    process.exit(1);
  }
  const run = spawnSync(process.execPath, [compiler, '-p', project, '--noEmit'], { stdio: 'inherit' });
  if (run.status !== 0) failed.push(project);
}

if (failed.length > 0) {
  console.error('typecheck REJECTED: ' + failed.join(', '));
  process.exit(1);
}
console.log('typecheck OK (' + jobs.map((job) => job.project).join(', ') + ').');
