// Contrato de .claude/settings.json: os controles existem E estão ligados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import { REPO_ROOT } from '../helpers.mjs';

const json = (file) => JSON.parse(readFileSync(join(REPO_ROOT, file), 'utf8'));
const settings = json('.claude/settings.json');

const wired = (event) =>
  (settings.hooks?.[event] ?? []).flatMap((group) => group.hooks.map((hook) => ({ ...hook, matcher: group.matcher ?? '' })));

test('sandbox é obrigatório e sem válvula de escape', () => {
  assert.equal(settings.sandbox.enabled, true);
  assert.equal(settings.sandbox.failIfUnavailable, true);
  assert.equal(settings.sandbox.allowUnsandboxedCommands, false);
  assert.ok(settings.sandbox.filesystem.denyRead.includes('~/'));
});

test('o sandbox lê o Node instalado por gerenciador de versão, mas nenhuma credencial do usuário', () => {
  const { allowRead } = settings.sandbox.filesystem;
  for (const dir of ['~/.nvm', '~/.volta', '~/.asdf', '~/.local/share/mise', '~/.local/share/fnm', '~/.cache/ms-playwright', '~/Library/Caches/ms-playwright']) {
    assert.ok(allowRead.includes(dir), dir);
  }
  // ~/.config/git/credentials guarda senhas: só os arquivos de configuração entram.
  for (const path of allowRead) assert.doesNotMatch(path, /^~\/?$|ssh|aws|gnupg|kube|azure|npmrc|netrc|credentials|^~\/\.config(?:\/git)?\/?$|\.claude/);
});

test('as rules valem também em workspace com vários projetos', async (t) => {
  const rules = readdirSync(join(REPO_ROOT, '.claude/rules')).map((name) => {
    const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(join(REPO_ROOT, '.claude/rules', name), 'utf8'))?.[1] ?? '';
    return { name, globs: [...header.matchAll(/^\s+- "(.+)"$/gm)].map((m) => m[1]) };
  });
  const cases = {
    'angular-components.md': ['x/y.ts', 'features/a/ui/b.ts'],
    'angular-ui.md': ['x/y.html', 'x/y.css', 'x/y.scss'],
    'angular-testing.md': ['x/y.spec.ts'],
    'angular-security.md': ['core/http.ts', 'features/auth/login.ts', 'app.config.ts'],
    'legacy-brownfield.md': ['legacy/a.ts'],
  };
  for (const [name, files] of Object.entries(cases)) {
    const { globs } = rules.find((rule) => rule.name === name);
    for (const app of ['src/app/', 'projects/loja/src/app/', 'apps/loja/src/app/']) {
      for (const file of files) await t.test(name + ': ' + app + file, () => assert.ok(globs.some((glob) => matchesGlob(app + file, glob)), globs.join()));
    }
  }
});

test('código gerado é protegido em qualquer projeto do workspace', () => {
  assert.ok(settings.permissions.deny.includes('Edit(**/src/gen/**)'));
});

test('guard-pretool cobre todas as ferramentas que escrevem ou executam', () => {
  const guard = wired('PreToolUse').find((h) => h.command.includes('guard-pretool.mjs'));
  assert.ok(guard, 'guard-pretool não está ligado');
  for (const tool of ['Edit', 'Write', 'NotebookEdit', 'Bash', 'PowerShell']) {
    assert.match(tool, new RegExp('^(?:' + guard.matcher + ')$'));
  }
  assert.equal(guard.onFailure, 'block');
});

test('guard-pretool cobre as ferramentas de qualquer servidor MCP', () => {
  const covers = (tool) => wired('PreToolUse').filter((h) => h.command.includes('guard-pretool.mjs') && new RegExp(h.matcher).test(tool));
  for (const tool of ['mcp__github__merge_pull_request', 'mcp__plugin_github_github__issue_write', 'mcp__68b2bec9-ca83__execute_sql']) {
    // Com caracteres além de letras, dígitos, _, -, vírgula e |, o Claude Code trata o matcher como regex; "mcp__" sozinho não casaria.
    const hooks = covers(tool).filter((h) => /[^\w\s,|-]/.test(h.matcher));
    assert.equal(hooks.length, 1, tool);
    assert.equal(hooks[0].onFailure, 'block');
  }
  assert.equal(covers('Read').length, 0);
});

test('demais hooks estão ligados aos eventos certos', () => {
  assert.ok(wired('PostToolUse').some((h) => h.command.includes('lint-file.mjs')));
  assert.ok(wired('SessionStart').some((h) => h.command.includes('session-baseline.mjs')));
  assert.ok(wired('Stop').some((h) => h.command.includes('stop-verify.mjs')));
});

test('todo script de hook referenciado existe', () => {
  for (const event of Object.keys(settings.hooks)) {
    for (const { command } of wired(event)) {
      const file = /\.claude\/hooks\/[\w.-]+/.exec(command)?.[0];
      assert.ok(file && existsSync(join(REPO_ROOT, file)), command);
    }
  }
});

test('segredos são negados em qualquer profundidade, com exceção de .env.example', () => {
  const { deny } = settings.permissions;
  for (const rule of ['Read(**/.env)', 'Read(**/.env.*)', 'Read(**/*.pem)', 'Read(**/*.key)', 'Read(**/secrets/**)', 'Read(~/.ssh/**)']) {
    assert.ok(deny.includes(rule), rule);
  }
  assert.ok(deny.indexOf('Read(!.env.example)') > deny.indexOf('Read(**/.env.*)'), 'a exceção precisa vir depois do bloqueio');
});

test('a ferramenta Read não alcança credenciais do usuário: denyRead do sandbox só vale para comandos de shell', () => {
  const rules = [
    '~/.aws/**', '~/.ssh/**', '~/.gnupg/**', '~/.kube/**', '~/.azure/**', '~/.config/gh/**', '~/.config/gcloud/**',
    '~/.docker/config.json', '~/.npmrc', '~/.netrc', '~/.git-credentials', '~/.claude/.credentials.json',
    '**/*.p12', '**/*.pfx', '**/*.keystore', '**/*.jks',
  ];
  for (const rule of rules) assert.ok(settings.permissions.deny.includes('Read(' + rule + ')'), rule);
});

test('o hook do pr-reviewer bloqueia quando ele próprio falha', () => {
  const agent = readFileSync(join(REPO_ROOT, '.claude/agents/pr-reviewer.md'), 'utf8');
  assert.match(agent, /readonly-git\.mjs[^\n]*\n\s+timeout: \d+\r?\n\s+onFailure: block\r?\n/);
});

test('allowlist não aprova automaticamente comandos que aceitam configuração arbitrária', () => {
  for (const rule of settings.permissions.allow) assert.doesNotMatch(rule, /npx (?:eslint|stylelint|ng) \*|npm run \*|node \*/);
});

test('.mcp.json fixa a versão exata de cada servidor', () => {
  for (const [name, server] of Object.entries(json('.mcp.json').mcpServers)) {
    const pkg = server.args.find((a) => /^@?[\w-]+(?:\/[\w-]+)?(?:@|$)/.test(a) && !a.startsWith('-'));
    assert.match(pkg, /@\d+\.\d+\.\d+$/, name);
  }
});
