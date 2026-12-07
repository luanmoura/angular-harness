# Adoção em um projeto

Passos que dependem de pessoas ou de configuração no GitHub. O que é arquivo já foi instalado pelo kit; `npm run harness:doctor` diz o que falta.

## 1. Deixar o `verify` verde
1. `npm install` e depois `npx prettier --write src`, em um commit só de formatação.
2. `npm run verify`. Em um app existente haverá violações antigas:
   - **ESLint:** `npm run lint:baseline` grava as violações atuais em `eslint-suppressions.json`, e só as novas passam a reprovar. Versione o arquivo. Ao corrigir uma violação antiga, rode `npm run lint:prune`: enquanto a baseline tiver sobra, o lint reprova, então ela só encolhe. Aumentá-la exige aprovação do `CODEOWNERS`.
   - **TypeScript:** não há baseline. Se `strict` ou outra opção estiver desligada no `tsconfig.json`, o instalador mantém a escolha do projeto e a lista como `CONFLITO`. Ligue uma opção por vez, em PRs próprios.
   - **Arquitetura:** código que não será migrado agora vai para `src/app/legacy/`, onde essas regras não se aplicam.
3. Importe os tokens no CSS global (`@import url("./styles/tokens.css");`) e registre `TelemetryErrorHandler` no `app.config.ts`, trocando o `console.error` pelo exportador de telemetria do projeto.
4. Inclua as telas do app em `ROUTES`, em `e2e/a11y.spec.ts`.

## 2. Proteger a `main`
Sem este passo, nenhum gate é obrigatório.
1. Troque `@frontend-leads` e `@design-qa` em `.github/CODEOWNERS` por times reais com acesso de escrita. O GitHub ignora em silêncio linhas com times que não existem.
2. Em *Settings → Rules → Rulesets*, crie uma regra para a branch padrão com:
   - pull request obrigatório, 1 aprovação e *Require review from Code Owners*;
   - checks obrigatórios `CI` e `Asserções`;
   - bloqueio de force push e de exclusão;
   - lista de bypass vazia, inclusive para administradores.
3. Crie a label `assertions-approved`. Quem a aplica declara que leu a mudança nos specs e que ela é intencional. Ela libera tudo o que o check `Asserções` listou no PR, inclusive código novo sem spec ao lado: leia a lista inteira no log antes de aplicar.
   - Ela vale só para o commit em que foi aplicada. Depois de um push, de outra label ou de reabrir o PR, retire e aplique de novo. Deixe-a por último.
   - Quem abriu o PR não pode aplicá-la.
4. O agente roda com as credenciais de quem o usa. Não deixe nessa máquina um login do `gh` com permissão de administrador no repositório.

**Repositório de uma pessoa só:** o GitHub não deixa aprovar o próprio PR, então exigir 1 aprovação trava tudo. Use 0 aprovações, sem *Require review from Code Owners*, mantenha os checks obrigatórios e crie a variável de repositório `ASSERTIONS_SELF_APPROVAL=true`. Você perde a segunda pessoa: mudanças em arquivos de gate passam a depender só da sua leitura do diff.

## 3. Sandbox na máquina de cada pessoa
| Ambiente | O que fazer |
|---|---|
| macOS | O sandbox é nativo. Confira o Node, abaixo |
| Linux, WSL2 | `sudo apt-get install bubblewrap socat`. Confira o Node, abaixo |
| Dev Container | Abra a pasta no container; já vem configurado |
| Windows nativo | Não há sandbox. O Claude Code se recusa a iniciar neste projeto, de propósito |

O sandbox esconde o seu diretório pessoal dos comandos. As pastas padrão de nvm, fnm, Volta, asdf, mise e dos navegadores do Playwright estão liberadas para leitura. Se o seu Node mora em outro lugar do diretório pessoal, `npm run harness:doctor` avisa: inclua a pasta em `sandbox.filesystem.allowRead` de `.claude/settings.local.json`. O `~/.gitconfig` também é lido, para o Git saber quem assina o commit: não guarde token nele.

O sandbox cobre comandos de shell. As ferramentas Read e WebFetch seguem as permissões do Claude Code, e servidores MCP e hooks rodam fora dele. Os detalhes estão em `docs/threat-model.md`.

Os hooks contam com o Claude Code 2.1.314 ou mais novo; `npm run harness:doctor` confere a versão do PATH.

Quem precisar usar o Windows nativo mesmo assim pode criar `.claude/settings.local.json` (fora do Git) com `{ "sandbox": { "failIfUnavailable": false } }`. Isso remove a barreira de rede e de leitura do seu diretório pessoal. Não use com issues, páginas ou código de terceiros.

## 4. Agente disparado por issue (opcional)
`.github/workflows/agent-task.yml` fica inerte até que você:
1. crie o environment `agent`, com o secret `ANTHROPIC_API_KEY` e ao menos um revisor obrigatório;
2. habilite *Settings → Actions → General → Allow GitHub Actions to create and approve pull requests*;
3. crie a label `agent`.

O agente só pode mudar `src/`, `libs/`, `projects/`, `apps/` e `e2e/`; qualquer outro caminho faz o patch ser recusado.

O agente devolve um PR de rascunho. O CI roda quando uma pessoa o marca como *Ready for review*. Se não for usar, apague o arquivo.

## 5. Dados e responsáveis
Defina o dono em `docs/ai-data-policy.md` e revise `docs/threat-model.md` com quem cuida de segurança.

## Versões testadas
Angular 22, TypeScript 6.0, Node 26 (o CI usa o 24), Vitest pelo `@angular/build`. As versões das ferramentas estão fixadas no `package.json`. Em Angular 21 ou anterior, `OnPush` e zoneless podem não ser o padrão e `@Service()` não existe: ajuste `.claude/rules/angular-components.md` antes de usar.
