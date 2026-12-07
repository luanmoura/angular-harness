# Harness Log — Escapes → Travas

> Todo defeito gerado por agente que chegou à revisão humana ou à produção gera **duas** ações: corrigir o bug e adicionar a trava mais barata e determinística que impede a classe inteira de erro. Preferência: tipo/lint > teste > hook > CI > texto em rule.
>
> Este é o registro do próprio kit. Projetos recebem um arquivo vazio.

| Data | Escape observado | Trava adicionada | Camada | Teste que prova a trava |
|---|---|---|---|---|
| 2026-12-06 | `tsc --noEmit` na raiz não verificava nada (o `tsconfig.json` do CLI tem `files: []`) | `scripts/typecheck.mjs` roda `ngc` em cada projeto e falha se não achar nenhum | Gate | `tests/scripts/typecheck.test.mjs` |
| 2026-12-06 | Guard protegia arquivos só em Edit/Write; `sed -i`, `cp` e redirecionamento passavam | Tokenizador de shell e classificação única de caminhos | Hook | `tests/hooks/guard-shell.test.mjs` |
| 2026-12-06 | `git push origin +main` (push forçado sem `--force`) passava | Guard interpreta o refspec | Hook | `tests/hooks/guard-shell.test.mjs` |
| 2026-12-06 | Trocar `toBe(42)` por `toBeTruthy()` mantinha a contagem de `expect(` e passava | Comparação por arquivo e por força do matcher, igual no hook e no CI | Hook + CI | `tests/scripts/check-assertions-diff.test.mjs` |
| 2026-12-06 | `pr-reviewer` respondia "Sem achados." com trabalho não commitado, porque lia `main...HEAD` | `git diff --merge-base` mais arquivos novos; resposta própria para "nada revisado" | Agente | — (instrução; sem trava determinística) |
| 2026-12-06 | Doctor aprovava projeto com os hooks desligados, porque só checava a existência dos arquivos | Verifica se cada hook está ligado às ferramentas certas | Gate | `tests/scripts/harness-doctor.test.mjs` |
| 2026-12-06 | Issue não confiável era processada por um job com escrita no GitHub | Job do agente sem escrita; outro job valida o patch e publica | CI | `tests/scripts/workflows.test.mjs`, `tests/scripts/check-agent-patch.test.mjs` |
| 2026-12-06 | Configs do kit nunca tinham rodado contra as ferramentas reais | App de referência e sondas que violam cada regra | Kit | `kit/e2e/gates.test.mjs` |
| 2026-12-07 | Doctor dizia "suítes passaram" sem executar nenhum teste (`NODE_TEST_CONTEXT` vazio faz o `node --test` sair com 0) | Exige ao menos um teste executado e mostra a contagem | Gate | `tests/scripts/harness-doctor.test.mjs` |
| 2026-12-07 | Em `claude -p`, pasta não confiada ignora `permissions.allow` do projeto | Workflow e evals repassam a lista por `--allowedTools` | CI | `tests/scripts/workflows.test.mjs` |
| 2026-12-07 | Validador do patch do agente era uma lista de proibidos: aceitou `.vscode/tasks.json` e `style-dictionary.config.mjs`, que são executados | Só aceita código em `src/`, `libs/`, `projects/`, `apps/` e `e2e/` | CI | `tests/scripts/check-agent-patch.test.mjs` |
| 2026-12-07 | `{ skip: true }`, `ctx.skip()`, `it.each([])`, `return` antes do `expect`, `if`, `try/catch` e matcher frouxo não contavam como enfraquecer o spec | Análise de trechos que não executam ou não reprovam, e três níveis de força | Hook + CI | `tests/hooks/spec-analysis.test.mjs` |
| 2026-12-07 | A label `assertions-approved` valia para commits enviados depois dela e podia vir do autor; sem `merge_group`, a merge queue travaria | Vale o evento de aplicar a label, por outra pessoa; o workflow responde à fila | CI | `tests/scripts/workflows.test.mjs` |
| 2026-12-07 | `harness/boundaries` não via import por alias (`@app/...`) nem código em `projects/` e `apps/` | Resolve `paths` e `baseUrl` do programa do TypeScript; globs cobrem todas as raízes | Lint | `kit/e2e/gates.test.mjs`, `kit/tests/eslint-rules.test.mjs` |
| 2026-12-07 | Uma correção do kit não chegava aos projetos: reinstalar dizia "Nada a fazer" e listava conflitos | Manifesto do que foi entregue e comparação de três lados | Kit | `kit/tests/upgrade.test.mjs` |
| 2026-12-07 | O instalador trocava `strict: false` por `true` e apagava os comentários do `tsconfig.json` | Só acrescenta o que falta, direto no texto; diferença vira conflito | Kit | `kit/tests/upgrade.test.mjs` |
| 2026-12-07 | `readonly-git.mjs` saía com 1, que não bloqueia, se uma biblioteca quebrasse | Importação dinâmica dentro do `try` e `onFailure: block` | Hook | `tests/hooks/guard-shell.test.mjs`, `tests/hooks/settings.test.mjs` |
| 2026-12-07 | Guard não via `npx -y pacote`, opções abreviadas do Git, glob de `.env`, `[IO.File]` do PowerShell nem escrita pelo `gh` | Regras próprias para cada caso | Hook | `tests/hooks/guard-shell.test.mjs` |
| 2026-12-07 | A política dizia que o sandbox protegia `~/`, mas `denyRead` não vale para a ferramenta Read | `permissions.deny` cita cada credencial; o doctor confere as principais | Permissões | `tests/hooks/settings.test.mjs`, `tests/scripts/harness-doctor.test.mjs` |
| 2026-12-07 | Claude Code antigo ignora `onFailure` sem avisar | Doctor compara a versão do PATH com a mínima | Gate | `tests/scripts/harness-doctor.test.mjs` |
| 2026-12-07 | Em uma worktree, o Stop verificava a raiz e o guard tratava os arquivos como se estivessem fora do projeto | Os hooks agem na worktree do mesmo repositório em que a sessão está | Hook | `tests/hooks/worktree.test.mjs` |
| 2026-12-07 | O guard não via ferramentas MCP: um servidor podia ler `.env`, editar um gate ou aprovar o PR | Matcher `^mcp__.*` e classificação pelo verbo e pelos caminhos; o doctor confere | Hook | `tests/hooks/guard-mcp.test.mjs` |
| 2026-12-07 | `grep -r` e `rg -uu` imprimiam o conteúdo de `.env` sem citar o nome | Procura segredos no alcance da busca antes de liberar | Hook | `tests/hooks/guard-shell.test.mjs` |
| 2026-12-07 | `cd` em subshell, `cp -t`, `sort -o`, `tar -x` e `env -S` escapavam da análise de caminhos | Pasta por subshell, destino por opção e análise do comando embutido | Hook | `tests/hooks/guard-shell.test.mjs` |
| 2026-12-07 | `core.hooksPath` trocado por `--config-env` ou `GIT_CONFIG_*` desligava os hooks do Git | Nega as formas indiretas | Hook | `tests/hooks/guard-shell.test.mjs` |
| 2026-12-07 | `expect` em laço vazio ou em função nunca chamada, e mock do próprio módulo testado, contavam como asserção | A análise reconhece código que não roda e compara o mock com o alvo do spec | Hook + CI | `tests/hooks/spec-analysis.test.mjs` |
| 2026-12-07 | Código novo sem nenhum teste passava: só specs existentes eram comparados | O CI reprova componente, diretiva, pipe, adapter e domínio novos sem spec ao lado | CI | `tests/scripts/check-assertions-diff.test.mjs` |
| 2026-12-07 | A telemetria enviava tokens de OAuth que vêm depois de `#`, e parâmetros como `senha` | Lista de parâmetros ampliada, também em `#` e `;` | Código do app | `config/observability/telemetry-error.handler.spec.ts` |
| 2026-12-07 | Duas medições de eval com modelo padrão ou kit diferentes pareciam comparáveis | `--model` obrigatório e resumo do conteúdo do kit no resultado | Kit | `kit/tests/evals.test.mjs` |
| 2026-12-07 | No CI, o agente alcançava o registro do npm, por onde dá para enviar dados | `deniedDomains` no job do agente | CI | `tests/scripts/workflows.test.mjs` (confere o texto, não a execução) |
| 2026-12-07 | O sandbox escondia o Node instalado por nvm, fnm, Volta, asdf ou mise, e as pessoas desligariam o sandbox | `allowRead` cita as pastas padrão; o doctor avisa sobre as outras | Permissões | `tests/hooks/settings.test.mjs`, `tests/scripts/harness-doctor.test.mjs` |
| 2026-12-07 | As rules e a proteção de `src/gen/` não valiam em `projects/` e `apps/` | Globs cobrem todas as raízes de um workspace | Rule + Hook | `tests/hooks/settings.test.mjs`, `tests/hooks/guard-files.test.mjs`, `kit/e2e/gates.test.mjs` |
| 2026-12-07 | O `AGENTS.md` do kit descrevia um app que não existe aqui, e o Stop não verificava o próprio kit | Instruções distribuídas em `config/instructions/`; a raiz tem `verify` próprio | Kit | `kit/tests/kit-repo.test.mjs` |
| 2026-12-07 | Uma edição pela metade em `.claude/hooks/` fez o guard falhar fechado e travou a sessão que o consertava | Trabalhar em um clone e trazer o commit pronto | Texto | — (instrução no `AGENTS.md`; falhar fechado é de propósito) |
