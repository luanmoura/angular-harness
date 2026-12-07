// readonly-git: allowlist do shell do subagente pr-reviewer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, git, gitProject, runHook, writeFiles } from '../helpers.mjs';

const status = (command, tool_name = 'Bash') => runHook('readonly-git.mjs', { tool_name, tool_input: { command } }).status;

test('permite consultas do Git', async (t) => {
  const allowed = [
    'git status',
    'git status --short --untracked-files=all',
    'git diff --merge-base main',
    'git diff --merge-base main --stat',
    'git diff main...HEAD -- "**/*.spec.ts"',
    'git log --oneline -n 10',
    'git show HEAD:package.json',
    'git merge-base main HEAD',
    'git rev-parse --abbrev-ref HEAD',
  ];
  for (const command of allowed) await t.test(command, () => assert.equal(status(command), 0));
});

test('bloqueia o resto', async (t) => {
  const blocked = [
    '',
    'git commit -m "x"',
    'git push origin main',
    'git status && rm -rf /',
    'git status\nrm x',
    'git diff > out.txt',
    'git diff $(whoami)',
    'git diff --output=pwn.txt',
    'git diff --output pwn.txt',
    'git diff --ext-diff',
    'git diff --textconv',
    'git -c core.pager=sh diff',
    'git diff --no-index /dev/null /etc/passwd',
    'git diff -- ../../outro-repo',
    'git show HEAD:.env',
    'git show HEAD:apps/api/.env.production',
    'git log -p -- secrets/db.txt',
    'ls -la',
    'gitx status',
  ];
  for (const command of blocked) await t.test(command || '(vazio)', () => assert.equal(status(command), 2));
});

test('bloqueia outra ferramenta de shell e stdin inválido', () => {
  assert.equal(status('Get-ChildItem', 'PowerShell'), 2);
  assert.equal(runHook('readonly-git.mjs', '{quebrado').status, 2);
});

test('o comando que o pr-reviewer usa enxerga trabalho commitado, não commitado e novo', (t) => {
  const agent = readFileSync(join(REPO_ROOT, '.claude/agents/pr-reviewer.md'), 'utf8');
  assert.match(agent, /git diff --merge-base main/);
  assert.match(agent, /git status --short --untracked-files=all/);
  assert.match(agent, /NADA REVISADO/);

  const dir = gitProject(t, { 'src/a.ts': 'a\n', 'src/b.ts': 'b\n' });
  git(dir, 'checkout', '-qb', 'feat');
  writeFiles(dir, { 'src/a.ts': 'commitado\n' });
  git(dir, 'commit', '-qam', 'feat');
  writeFiles(dir, { 'src/b.ts': 'pendente\n', 'src/novo.ts': 'novo\n' });

  const diff = git(dir, 'diff', '--merge-base', 'main');
  assert.match(diff, /\+commitado/);
  assert.match(diff, /\+pendente/);
  assert.match(git(dir, 'status', '--short', '--untracked-files=all'), /\?\? src\/novo\.ts/);
});
