// guard-pretool: comandos de shell (Bash e PowerShell).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { evaluate } from '../../.claude/hooks/lib/policy.mjs';
import { HOOKS_DIR, REPO_ROOT, linkedTmpdir, runHook, tempProject } from '../helpers.mjs';

const decide = (command, tool_name = 'Bash') =>
  evaluate({ tool_name, tool_input: { command } }, { root: REPO_ROOT })?.decision ?? 'pass';

const table = (title, expected, commands, tool = 'Bash') =>
  test(title, async (t) => {
    for (const command of commands) {
      await t.test(command, () => assert.equal(decide(command, tool), expected));
    }
  });

test('shell writes to the temp dir pass under its linked or real name', async (t) => {
  const { real, link } = linkedTmpdir(t);
  for (const base of [link, real]) {
    const file = join(base, 'out.txt').replaceAll('\\', '/');
    await t.test(file, () => assert.equal(decide('echo x > ' + file), 'pass'));
  }
});

table('nega pular hooks do Git, em qualquer grafia', 'deny', [
  'git commit -m "x" --no-verify',
  'git commit -n -m x',
  'git commit -nm x',
  'git commit -anm x',
  'git push --no-verify',
  'HUSKY=0 git commit -m "x"',
  'HUSKY="0" git commit -m x',
  'export HUSKY=0',
  'env HUSKY=0 git commit -m x',
  'git -c core.hooksPath=/dev/null commit -m x',
  'git config core.hooksPath /tmp/x',
  'cd src && git commit --no-verify -m x',
  'bash -c "git commit --no-verify -m x"',
  'echo $(git commit --no-verify -m x)',
  'echo "$(git commit --no-verify -m x)"',
  'echo `git commit --no-verify -m x`',
  '(git commit --no-verify -m x)',
  'if true; then git commit --no-verify -m x; fi',
  'git commit \\\n  --no-verify -m x',
  '"git" commit --no-verify',
  '/usr/bin/git commit --no-verify',
]);

table('nega reescrever ou descartar histórico', 'deny', [
  'git push --force origin main',
  'git push --force-with-lease',
  'git push --force-with-lease=main origin main',
  'git -C . push -f origin feat/a',
  'git push -uf origin feat/a',
  'git push origin +main',
  'git push origin +HEAD:main',
  'git push --mirror origin',
  'git reset --hard HEAD~1',
  'git clean -fdx',
  'git clean -f -d -X',
]);

table('pede aprovação antes de descartar trabalho não commitado', 'ask', [
  'git checkout -- .',
  'git checkout .',
  'git checkout HEAD -- src/app',
  'git checkout -f main',
  'git restore .',
  'git restore src/app',
  'git clean -fd',
  'git stash drop',
  'git branch -D feat/x',
]);

table('nega remoção recursiva forçada, em qualquer grafia', 'deny', [
  'rm -rf src/app/legacy',
  'rm -Rf src',
  'rm -fr src',
  'rm -r -f src',
  'rm --recursive --force src',
  'sudo rm -rf /',
  'ls && rm -rf src',
  'ls | xargs rm -rf',
]);

table('pede aprovação para remoção em massa', 'ask', [
  'rm -r src/app/legacy',
  'find src -name "*.ts" -delete',
  'find src -type f -exec rm {} +',
]);

table('nega atualizar baselines visuais', 'deny', [
  'npx playwright test --update-snapshots',
  'npx playwright test -u',
  'npx playwright test --update-snapshots=all',
  'npm run e2e -- --update-snapshots',
]);

table('nega ler ou copiar segredos pelo shell', 'deny', [
  'cat .env',
  'cat apps/api/.env',
  'cp .env.production /tmp/x',
  'grep KEY .env.local',
  'git show HEAD:.env',
  'cat < .env',
  'cat ~/.ssh/id_rsa',
  'cat certs/server.pem',
  'node -e "console.log(require(\'fs\').readFileSync(\'.env\',\'utf8\'))"',
  'python -c "print(open(\'secrets/db.txt\').read())"',
]);

table('nega escrever pelo shell em arquivos que Edit/Write não podem tocar', 'deny', [
  'echo x > src/gen/api.ts',
  'echo x >> package-lock.json',
  "sed -i 's/a/b/' src/app/checkout.acceptance.spec.ts",
  'tee src/gen/api.ts',
  'cp /tmp/x src/gen/api.ts',
  'rm src/app/checkout.acceptance.spec.ts',
]);

table('pede aprovação para escrever pelo shell em gates de qualidade', 'ask', [
  "sed -i 's/error/off/' eslint.config.mjs",
  "sed -i.bak 's/error/off/' eslint.config.mjs",
  "sed -Ei 's/error/off/' eslint.config.mjs",
  'echo x > .claude/settings.json',
  'echo x>.claude/settings.json',
  'echo x >| .claude/settings.json',
  'cat x | tee angular.json',
  'mv /tmp/p.json package.json',
  'cp a b .claude/hooks/',
  "perl -pi -e 's/a/b/' tsconfig.json",
  'node -e "fs.writeFileSync(\'eslint.config.mjs\', \'\')"',
  "python - <<'EOF'\nopen('eslint.config.mjs','w').write('')\nEOF",
  'npm pkg set scripts.verify="exit 0"',
]);

table('pede aprovação para editar ou apagar specs pelo shell (contorna a análise de asserções)', 'ask', [
  "sed -i '/expect(/d' src/app/cart.spec.ts",
  'rm src/app/cart.spec.ts',
  'mv src/app/cart.spec.ts /tmp/',
  'echo "" > src/app/cart.spec.ts',
]);

table('pede aprovação para instalar dependências, inclusive por atalhos', 'ask', [
  'npm i lodash',
  'npm install lodash',
  'npm add lodash',
  'npm un lodash',
  'npm --prefix apps/web install lodash',
  'pnpm add lodash',
  'yarn add lodash',
  'bun add lodash',
  'npx ng add @angular/material',
]);

table('pede aprovação para trocar a configuração do lint na linha de comando', 'ask', [
  'npx eslint -c /tmp/x.mjs src',
  'npx eslint --config=/tmp/x.mjs src',
  'npx eslint --rule "no-console: off" src',
  'npx eslint --no-config-lookup src',
  'npx stylelint --config x.json "src/**/*.css"',
  'npx stylelint --suppress "src/**/*.css"',
  'npx stylelint --suppress=color-no-hex src/a.css',
  'npx stylelint --suppress-location /tmp/x.json "src/**/*.css"',
]);

table('não atrapalha comandos comuns', 'pass', [
  'npm run verify',
  'npm run verify:fast',
  'npm ci',
  'npm run test:ci -- --include src/app/cart.spec.ts',
  'git status --short',
  'git diff --stat',
  'git commit -m "feat: x"',
  'git push origin feat/x',
  'git checkout -b feat/x',
  'git checkout main',
  'git log -n 5',
  'npx playwright test',
  'npx eslint src --max-warnings=0',
  'cat .env.example',
  'cat package.json',
  'cat eslint.config.mjs | head -20',
  'ls -la > /dev/null 2>&1',
  'node scripts/harness-doctor.mjs',
  'rm src/app/tmp.ts',
  'grep -rn "expect(" src/app/cart.spec.ts',
  'mkdir -p src/app/features/invoices/ui',
  'cp package.json /tmp/',
  '',
]);

table('não confunde texto com comando', 'pass', [
  'git commit -m "docs: explica por que --no-verify é proibido"',
  'git commit -m "remove rm -rf do script"',
  'git commit -m "protege .env e eslint.config.mjs"',
  'grep -rn "rm -rf" docs',
  'echo "git push --force"',
  "echo '$(git push --force)'",
  "git commit -F - <<'EOF'\nfix: nunca use git push --force\nEOF",
  'ls # git push --force',
]);

table(
  'aplica as mesmas regras ao PowerShell',
  'deny',
  [
    'git push --force',
    'git commit --no-verify -m x',
    '$env:HUSKY=0; git commit -m x',
    "$env:HUSKY = '0'",
    'Remove-Item -Recurse -Force src',
    'Remove-Item src -Force -Recurse',
    'ri -r -fo src',
    'Get-Content .env',
    'gc apps\\api\\.env',
    'Set-Content src\\gen\\api.ts x',
    'powershell -Command "git push --force"',
  ],
  'PowerShell',
);

table(
  'PowerShell: escrita em gates pede aprovação',
  'ask',
  [
    'Set-Content -Path eslint.config.mjs -Value x',
    '"x" | Out-File .claude\\settings.json',
    'Copy-Item x.json package.json',
    'Remove-Item -Recurse src',
  ],
  'PowerShell',
);

table('entende opções longas do Git abreviadas', 'deny', [
  'git commit --no-verif -m x',
  'git push --no-ver',
  'git push --forc origin main',
  'git push --force-w origin main',
  'git reset --har HEAD~1',
]);

table('pede aprovação para apagar ou sobrescrever por atalhos do Git', 'ask', [
  'git push origin :main',
  'git push origin --del feat/x',
  'git checkout main README.md',
  'git checkout HEAD~2 arquivo-que-nao-existe',
]);

table('pede aprovação antes de baixar e executar um pacote', 'ask', [
  'npx -y cowsay oi',
  'npx --yes cowsay oi',
  'npx cowsay oi',
  'npx eslint@latest src',
  'npx -p cowsay cowsay oi',
  'npm exec -- cowsay oi',
  'npm x cowsay',
  'npm create vite@latest',
  'npm init vite',
  'pnpm dlx cowsay',
  'pnpm create vite',
  'yarn dlx cowsay',
  'yarn create vite',
  'bunx cowsay',
  'bun x cowsay',
  'npm run lint:baseline',
]);

table('analisa o comando executado por npx e npm exec', 'deny', [
  'npm exec -- playwright test --update-snapshots',
  'npx -c "git push --force"',
  'npm exec -c "git commit --no-verify -m x"',
]);

table('executar ferramenta do projeto por npx continua livre', 'pass', [
  'npx playwright test',
  'npx ng build',
  'npm exec -- eslint src',
  'npx --no cowsay',
  'npm init',
]);

table('nega credenciais de ferramentas no diretório pessoal', 'deny', [
  'cat ~/.npmrc',
  'cat $HOME/.npmrc',
  'cat /home/ana/.npmrc',
  'cat /c/Users/ana/.npmrc',
  'cat ~/.claude/.credentials.json',
  'cat ~/.config/gh/hosts.yml',
  'cat ~/.netrc',
  'cat ~/.git-credentials',
  'cat ~/.docker/config.json',
  'cat ~/.config/gcloud/credentials.db',
  'keytool -list -keystore app.jks',
  'gh auth token',
  'gh auth status --show-token',
]);

table('nega segredo por glob ou por variável', 'deny', [
  'cat .en*',
  'cat .env*',
  'cat ./.e??',
  'cat apps/api/.[e]nv',
  'f=.env; cat $f',
  'F=secrets/db.txt sh -c "cat $F"',
]);

table('glob e variável comuns não são segredo', 'pass', ['cat *.md', 'ls src/**/*.ts', 'cat .e2e*', "sed -n 's/.*x//p' a.txt", "awk '/.e*/' a.txt", 'NODE_ENV=test npm run verify']);

table('awk que edita no lugar é escrita', 'ask', ["gawk -i inplace '{print}' eslint.config.mjs", "awk -i inplace '{print}' src/app/cart.spec.ts"]);

table('nega ao agente aprovar o próprio trabalho no GitHub', 'deny', [
  'gh pr edit 1 --add-label assertions-approved',
  'gh pr edit 1 --add-label=assertions-approved,bug',
  'gh api repos/o/r/issues/1/labels -f "labels[]=assertions-approved"',
  'gh api repos/o/r/issues/1/labels --input - <<\'EOF\'\n{"labels":["assertions-approved"]}\nEOF',
  'gh pr create --label assertions-approved',
  'gh pr review 1 --approve',
  'gh pr review 1 -a',
  'gh pr merge 1 --admin',
]);

table('pede aprovação para toda escrita no GitHub', 'ask', [
  'gh pr create --draft',
  'gh pr merge 1',
  'gh pr comment 1 -b oi',
  'gh issue edit 3 --add-label agent',
  'gh variable set ASSERTIONS_SELF_APPROVAL --body true',
  'gh secret set X',
  'gh workflow run ci.yml',
  'gh api -X DELETE repos/o/r/branches/main/protection',
  'gh api repos/o/r/issues -f title=x',
  'gh api graphql -f query=x',
]);

table('gh api: método repetido ou colado em outras opções não passa por leitura', 'ask', [
  'gh api -X GET -X DELETE repos/o/r/branches/main/protection',
  'gh api --method GET --method=DELETE repos/o/r',
  'gh api -XGET -XDELETE repos/o/r',
  'gh api -X DELETE -X GET repos/o/r',
  'gh api -iX DELETE repos/o/r',
  'gh api -iXDELETE repos/o/r',
]);

table('gh api com GET explícito continua livre', 'pass', [
  'gh api -X GET repos/o/r/pulls/1',
  'gh api --method=get repos/o/r',
  'gh api -XGET repos/o/r',
  'gh api -X GET -X GET repos/o/r',
  'gh api -iX GET repos/o/r',
  'gh api -X GET search/issues -f q=x',
]);

table('leitura no GitHub continua livre', 'pass', [
  'gh pr view 1',
  'gh pr list --label assertions-approved',
  'gh pr diff 1',
  'gh pr checks 1',
  'gh run view 1 --log',
  'gh issue view 3 --comments',
  'gh api repos/o/r/pulls/1',
  'gh auth status',
]);

table('PowerShell: .NET e Start-Process não contornam o guard', 'deny', [
  '[IO.File]::ReadAllText(".env")',
  '[System.IO.File]::ReadAllText("apps/api/.env")',
  'Start-Process git -ArgumentList "push --force"',
  "Start-Process -FilePath git -ArgumentList 'push','--force' -Wait",
  '$f = ".env"; Get-Content $f',
], 'PowerShell');

table('PowerShell: escrita por .NET em gate pede aprovação', 'ask', [
  '[IO.File]::WriteAllText("eslint.config.mjs","")',
  '[System.IO.File]::Delete("eslint.config.mjs")',
], 'PowerShell');

table('PowerShell: uso comum de .NET continua livre', 'pass', [
  '[IO.Path]::GetFullPath("src")',
  '[Math]::Max(1, 2)',
  '[IO.File]::ReadAllText("package.json")',
  'Start-Process npm -ArgumentList "run","verify"',
], 'PowerShell');

table('cd em subshell não muda o diretório do resto do comando', 'ask', [
  '(cd docs && ls); echo x > .claude/settings.json',
  'x=$(cd docs && pwd); echo x > .claude/settings.json',
  'echo "$(cd docs && pwd)"; echo x > .claude/settings.json',
  '(cd docs; (cd adr; ls)); echo x > .claude/settings.json',
]);

table('acompanha cd dentro do subshell, cd - e a pilha de diretórios', 'deny', [
  '(cd src && echo x > gen/api.ts)',
  'cd src && (echo x > gen/api.ts)',
  'cd src && echo "$(tee gen/api.ts)"',
  'cd docs; cd -; echo x > src/gen/api.ts',
  'pushd docs; popd; echo x > src/gen/api.ts',
  'pushd docs && pushd adr && popd && popd && echo x > src/gen/api.ts',
]);

table('PowerShell: cd entre parênteses vale para o resto do comando', 'deny', ['(cd src); Set-Content gen/api.ts x', 'sl src; Set-Content gen/api.ts x', 'Push-Location docs; Pop-Location; Set-Content src/gen/api.ts x'], 'PowerShell');

table('reconhece o destino em qualquer posição e por qualquer opção', 'ask', [
  'cp -t .claude/hooks /tmp/x.mjs',
  'cp -rt .claude/hooks /tmp/x',
  'cp --target-directory=.claude/hooks /tmp/x.mjs',
  'cp --target-directory .claude/hooks /tmp/x.mjs',
  'install -t .husky /tmp/pre-commit',
  'ln -s -t . /tmp/package.json',
  'mv /tmp/package.json .',
  'mv -t . /tmp/package.json',
  'sort -o package.json /tmp/x',
  'sort /tmp/x --output=package.json',
  'cat /tmp/x | sponge package.json',
  "yq -i '.scripts.verify = 1' package.json",
]);

table('PowerShell: parâmetro com dois-pontos e destino nomeado', 'ask', [
  'Set-Content -Path:eslint.config.mjs -Value:x',
  '"x" | Tee-Object -FilePath eslint.config.mjs',
  'Copy-Item -Destination package.json -Path x.json',
  'Copy-Item x.json -Destination:package.json',
], 'PowerShell');

table('pede aprovação para extrair um arquivo compactado dentro do projeto', 'ask', [
  'tar -xzf /tmp/x.tgz',
  'tar xf /tmp/x.tar',
  'tar -xf /tmp/x.tar -C src',
  'tar --extract --file=/tmp/x.tar --directory=src',
  'unzip /tmp/x.zip',
  'unzip -o /tmp/x.zip -d src',
]);

table('PowerShell: Expand-Archive só é livre para a pasta temporária', 'ask', ['Expand-Archive /tmp/x.zip', 'Expand-Archive /tmp/x.zip -DestinationPath src'], 'PowerShell');
table('PowerShell: extrair para a pasta temporária é livre', 'pass', ['Expand-Archive /tmp/x.zip -DestinationPath $env:TEMP/x'], 'PowerShell');

table('criar, listar ou extrair para a pasta temporária continua livre', 'pass', [
  'tar -czf dist.tgz dist',
  'tar -tf /tmp/x.tar',
  'tar -xf /tmp/x.tar -C /tmp/x',
  'unzip -l /tmp/x.zip',
  'unzip /tmp/x.zip -d /tmp/x',
  'sort package.json',
  "yq '.scripts' package.json",
  'cp -t /tmp package.json',
  'tar -xf x.tar -C "$TMPDIR/x"',
]);

table('opções não escondem o script nem a troca de configuração', 'ask', [
  'npm run --silent lint:baseline',
  'npm run -s lint:baseline',
  'pnpm lint:baseline',
  'yarn lint:baseline',
  'pnpm run lint:baseline',
  'npm run lint -- --suppress-all',
  'npm run lint:css -- --suppress',
  'npm run lint -- --rule "no-console: off"',
  'npm run lint:ts -- -c /tmp/x.mjs',
  'npm run format:check -- --ignore-path /tmp/x',
  'pnpm lint --suppress-all',
]);

table('opções comuns dos scripts de lint continuam livres', 'pass', ['npm run lint -- --fix', 'npm run lint', 'npm run format', 'pnpm lint', 'npm run test:ci -- -c x']);

table('nega alterar core.hooksPath por git config, em qualquer forma de escrita', 'deny', [
  'git config core.hooksPath ""',
  'git config --local core.hooksPath x',
  'git config set core.hooksPath x',
  'git config --unset core.hooksPath',
  'git config --unset-all core.hooksPath',
  'git config unset core.hooksPath',
  'git config --add core.hooksPath x',
  'git config --replace-all core.hooksPath x',
  'git config --get --unset core.hooksPath',
]);

table('ler core.hooksPath continua livre', 'pass', [
  'git config core.hooksPath',
  'git config --local core.hooksPath',
  'git config --get core.hooksPath',
  'git config get core.hooksPath',
  'git config --show-origin --get core.hooksPath',
]);

table('nega desligar hooks do Git por configuração indireta', 'deny', [
  'git --config-env=core.hooksPath=X commit -m x',
  'git --config-env core.hooksPath=X commit -m x',
  'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x',
  'export GIT_CONFIG_KEY_0=core.hooksPath',
  "GIT_CONFIG_PARAMETERS=\"'core.hookspath=/dev/null'\" git commit -m x",
  'env -S "HUSKY=0 git commit -m x"',
  'env -S "git push --force"',
  'env "-Sgit push --force"',
  'env --split-string="git push --force"',
  'env -i -vS "git push" --force',
]);

table('git -C não esconde o arquivo alterado', 'deny', ['git -C . rm src/gen/api.ts', 'git -C src mv gen/api.ts x.ts']);

table('nega o arquivo de segredo com ponto ou stream no fim (Windows)', 'deny', ['cat .env.', 'cat .env::$DATA', 'cat .env.local.']);

test('escrita do shell fora do projeto pede aprovação', async (t) => {
  // Raiz que não existe: a suíte pode rodar dentro da pasta temporária, que é liberada.
  const root = resolve('/harness-inexistente/projeto');
  const decideAt = (command, tool_name = 'Bash') => evaluate({ tool_name, tool_input: { command } }, { root })?.decision ?? 'pass';
  for (const command of ['echo x > ../outro/a.ts', 'echo x >> ~/.bashrc', 'echo x > $HOME/.bashrc', 'cp a.ts ../outro/', 'rm ~/notas.txt', 'cd .. && echo x > a.ts', 'cd && echo x > a.ts', 'tar -xf /tmp/x.tar -C ~/x']) {
    await t.test(command, () => assert.equal(decideAt(command), 'ask'));
  }
  for (const command of ['echo x > /tmp/a.txt', 'cp a.ts /tmp/', 'echo x > ~/.claude/plans/a.md', 'echo x > a.ts', 'ls > /dev/null', "node -e \"fs.writeFileSync('a.txt', x.replace(/a/b, '../c'))\""]) {
    await t.test(command, () => assert.equal(decideAt(command), 'pass'));
  }
  await t.test('PowerShell', () => assert.equal(decideAt('Set-Content $env:USERPROFILE\\x.txt y', 'PowerShell'), 'ask'));
});

test('busca recursiva que imprimiria um segredo é negada, com alternativa', async (t) => {
  const root = tempProject(t, { 'src/a.ts': 'x', 'docs/a.md': 'x', 'apps/api/.env': 'SINTETICO=1', 'apps/api/a.ts': 'x', 'node_modules/x/.env': 'x' });
  const run = (command) => evaluate({ tool_name: 'Bash', tool_input: { command } }, { root });
  for (const command of ['grep -r KEY .', 'grep -rn KEY', 'grep -R KEY apps', 'grep --recursive -e KEY', 'grep -rn KEY --exclude-dir=src .', 'rg -uu KEY', 'rg --hidden --no-ignore KEY apps', 'cd apps && grep -r KEY .']) {
    await t.test(command, () => {
      const result = run(command);
      assert.equal(result?.decision, 'deny');
      assert.match(result.reason, /apps\/api\/\.env.*--exclude/s);
    });
  }
  for (const command of ['grep -rn KEY src', 'grep -rn KEY src docs', "grep -rn KEY --include='*.ts' .", "grep -rn KEY --exclude='.env*' .", 'grep -rl KEY .', 'grep -r KEY --exclude-dir=api .', 'rg KEY', 'rg -u KEY', 'grep KEY src/a.ts', 'git grep KEY']) {
    await t.test(command, () => assert.equal(run(command), null));
  }
});

test('falha fechado: biblioteca quebrada bloqueia (exit 2), mesmo em versões do Claude Code sem onFailure', async (t) => {
  for (const hook of ['guard-pretool.mjs', 'readonly-git.mjs']) {
    await t.test(hook, () => {
      const dir = tempProject(t);
      cpSync(HOOKS_DIR, dir, { recursive: true });
      writeFileSync(join(dir, 'lib/shell.mjs'), 'export const = ;');
      const run = spawnSync(process.execPath, [join(dir, hook)], {
        input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git status' } }),
        encoding: 'utf8',
      });
      assert.equal(run.status, 2, run.stderr);
    });
  }
});

test('contrato: decisão sai em JSON com exit 0', () => {
  const run = runHook('guard-pretool.mjs', { tool_name: 'Bash', tool_input: { command: 'git push --force' } });
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, 'PreToolUse');
  assert.equal(out.permissionDecision, 'deny');
  assert.ok(out.permissionDecisionReason.length > 10);
});

test('contrato: comando seguro não produz saída', () => {
  const run = runHook('guard-pretool.mjs', { tool_name: 'Bash', tool_input: { command: 'npm run verify' } });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, '');
});

test('falha fechado: stdin inválido bloqueia (exit 2)', () => {
  const run = runHook('guard-pretool.mjs', '{json quebrado');
  assert.equal(run.status, 2);
  assert.match(run.stderr, /guard-pretool/);
});

test('falha fechado: erro interno bloqueia (exit 2)', () => {
  const run = runHook('guard-pretool.mjs', { tool_name: 'Edit', tool_input: { file_path: { nao: 'string' } } });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /guard-pretool/);
});
