// Workflow security invariants, checked as text (the kit has no YAML parser).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../helpers.mjs';

const workflows = ['.github/workflows', 'config/github/workflows']
  .filter((dir) => existsSync(join(REPO_ROOT, dir)))
  .flatMap((dir) => readdirSync(join(REPO_ROOT, dir)).filter((f) => /\.ya?ml$/.test(f)).map((f) => dir + '/' + f))
  .map((file) => ({ file, text: readFileSync(join(REPO_ROOT, file), 'utf8').replaceAll('\r\n', '\n') }));

/** Body of each `run:` (single line or block). */
function runBlocks(text) {
  const blocks = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const start = /^(\s*)(?:- )?run:\s*(.*)$/.exec(lines[i]);
    if (!start) continue;
    let body = start[2];
    while (lines[i + 1] !== undefined && (lines[i + 1].trim() === '' || lines[i + 1].search(/\S/) > start[1].length)) {
      if (/^\s*[\w-]+:/.test(lines[i + 1]) && !/^[|>]/.test(start[2])) break;
      body += '\n' + lines[++i];
    }
    blocks.push(body);
  }
  return blocks;
}

const job = (text, name) => new RegExp('^  ' + name + ':\\n((?:(?:    .*)?\\n)*)', 'm').exec(text)?.[1] ?? '';

for (const { file, text } of workflows) {
  test(file, async (t) => {
    await t.test('actions pinned by SHA', () => {
      const unpinned = [...text.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]).filter((u) => !u.startsWith('./') && !/@[0-9a-f]{40}$/.test(u));
      assert.deepEqual(unpinned, []);
    });
    await t.test('no pull_request_target and minimal permissions at the top', () => {
      assert.doesNotMatch(text, /^\s*pull_request_target:/m);
      assert.match(text, /^permissions:(?: \{\}|\n  contents: read)$/m);
    });
    await t.test('no ${{ }} expression inside run (script injection)', () => {
      const blocks = runBlocks(text);
      assert.ok(blocks.length > 0);
      assert.deepEqual(blocks.filter((b) => b.includes('${{')), []);
    });
    await t.test('checkout leaves no credential on disk', () => {
      const checkouts = text.split(/uses:\s*actions\/checkout@/).slice(1);
      for (const step of checkouts) assert.match(step.split(/\n\s*- /)[0], /persist-credentials: false/);
    });
  });
}

const agentTask = workflows.find((w) => w.file.endsWith('/agent-task.yml'));
test('agent-task: the job that runs the agent cannot write to GitHub, the one that writes does not run the patch', { skip: !agentTask }, () => {
  const agent = job(agentTask.text, 'agent');
  const publish = job(agentTask.text, 'publish');
  assert.match(agent, /ANTHROPIC_API_KEY/);
  assert.match(agent, /permissions:\n      contents: read\n/);
  assert.doesNotMatch(agent, /: write|github\.token|GITHUB_TOKEN|cache: npm/);
  // A folder never opened interactively is not trusted, and the CLI ignores the project permissions.allow.
  assert.match(agent, /permissions\.allow[\s\S]*--allowedTools/);
  // Dependencies are already installed: the npm registry would only serve to download code or publish data.
  assert.match(agent, /--settings '\{"sandbox":\{"network":\{"deniedDomains":\["registry\.npmjs\.org"\]\}\}\}'/);
  assert.match(publish, /contents: write/);
  assert.match(publish, /check-agent-patch\.mjs/);
  assert.doesNotMatch(publish, /ANTHROPIC_API_KEY|npm (?:ci|install|run)|npx /);
});

test('agent-task: the patch leaves the sandbox without using the Git config the agent could change', { skip: !agentTask }, () => {
  const agent = job(agentTask.text, 'agent');
  // An fsmonitor, clean filter or external diff planted in .git/config or .gitattributes would run here, outside the sandbox.
  assert.match(agent, /cp -a \.git "\$RUNNER_TEMP\/git"[\s\S]*claude --print/, 'copy of .git before the agent');
  const exported = runBlocks(agent).find((b) => b.includes('agent.patch')) ?? '';
  assert.match(exported, /export GIT_DIR="\$RUNNER_TEMP\/git" GIT_WORK_TREE="\$PWD" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=\/dev\/null\n/);
  const commands = exported.split('\n').map((l) => l.trim()).filter((l) => /^git\b/.test(l));
  assert.ok(commands.length >= 2);
  for (const command of commands) assert.match(command, /^git -c core\.fsmonitor=false /);
  assert.match(exported, /diff --cached --binary --no-ext-diff --no-textconv HEAD/);
  assert.ok(exported.indexOf('export GIT_DIR') < exported.indexOf('git '), 'the environment comes before the first git');
});

const assertions = workflows.find((w) => w.file.endsWith('/assertions.yml'));
test('assertions: approval holds only for the commit where another person applied the label', { skip: !assertions }, () => {
  const approved = /ASSERTIONS_APPROVED: >-\n((?: {12}.*\n)+)/.exec(assertions.text)?.[1].replace(/\s+/g, ' ') ?? '';
  // Looking at the labels on the PR would keep the approval after a new push.
  assert.doesNotMatch(assertions.text, /labels\.\*\.name/);
  assert.match(approved, /github\.event\.action == 'labeled' && github\.event\.label\.name == 'assertions-approved'/);
  assert.match(approved, /github\.event\.sender\.type == 'User'/);
  assert.match(approved, /github\.event\.sender\.login != github\.event\.pull_request\.user\.login/);
  // A skipped job counts as success in a required check: the condition must stay in the steps.
  assert.doesNotMatch(job(assertions.text, 'assertions'), /^    if:/m);
});

test('every workflow with a required check responds to the merge queue', async (t) => {
  for (const { file, text } of workflows.filter((w) => /\/(?:ci|assertions)\.yml$/.test(w.file))) {
    await t.test(file, () => assert.match(text, /^  merge_group:/m));
  }
});
