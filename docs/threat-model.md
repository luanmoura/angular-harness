# Threat Model: agentes de código

## A combinação perigosa
Um agente só consegue vazar dados se tiver as três coisas ao mesmo tempo (*lethal trifecta*, Simon Willison):
1. **Dados privados:** código, `.env`, chaves, credenciais do usuário (`~/.ssh`, `~/.aws`), dados pessoais.
2. **Conteúdo não confiável:** issues, PRs de forks, logs, páginas web, respostas de servidores MCP, dependências.
3. **Saída para fora:** rede, `git push`, comentários, artefatos públicos.

Texto em `AGENTS.md` ou nas rules reduz a chance de o agente obedecer a uma instrução plantada, mas não a elimina. A defesa é cortar ao menos uma das três na infraestrutura. O papel de cada camada está em `docs/adr/0003-enforcement-layers.md`.

## O que o sandbox cobre
`sandbox` em `.claude/settings.json` isola **comandos de shell e seus subprocessos**. O resto passa por outro controle:

| Caminho | Controle | Limite |
|---|---|---|
| Comando de shell | `sandbox.filesystem` e `sandbox.network` | Não existe no Windows nativo |
| Ferramenta Read | `permissions.deny`; fora do projeto, o Claude Code pede confirmação | `denyRead` não vale para ela: a lista de `deny` precisa citar cada credencial |
| Ferramenta WebFetch | Confirmação por domínio | `allowedDomains` não vale para ela: um domínio aprovado é uma saída de dados |
| Servidores MCP | Versão fixada em `.mcp.json`, `CODEOWNERS`; o guard confere cada chamada | Rodam fora do sandbox, com as permissões do usuário. O guard classifica pelo nome da ferramenta e pelos caminhos nos argumentos: uma ferramenta de nome opaco segue só as permissões do Claude Code |
| Hooks | `CODEOWNERS` | Rodam fora do sandbox, com as permissões do usuário |
| Dev Container | O container isola o disco da máquina | Não tem firewall de saída próprio: a rede depende do sandbox interno |

## Controles

| Ameaça (OWASP LLM 2025) | Controle que barra | Aviso antecipado | Prova |
|---|---|---|---|
| **LLM01 Prompt injection indireta** | Comandos de shell só alcançam o registro do npm (`sandbox.network`); no CI, quem lê a issue não tem token de escrita nem acesso ao registro do npm | `.claude/rules/untrusted-data.md` | `tests/scripts/workflows.test.mjs` |
| **LLM02 Vazamento de segredos** | `permissions.deny` para a ferramenta Read e `sandbox.filesystem.denyRead: ["~/"]` para o shell; gitleaks no histórico, no CI | `.claude/hooks/guard-pretool.mjs` | `tests/hooks/guard-shell.test.mjs`, `tests/hooks/guard-mcp.test.mjs` |
| **LLM03 Supply chain** | Actions por SHA, versões exatas, lockfile com `npm ci`, `npm audit` no CI | Guard pede confirmação para instalar pacote e para `npx` de pacote que não é do projeto | `tests/scripts/workflows.test.mjs` |
| **LLM05 Saída insegura (XSS)** | ESLint reprova `bypassSecurityTrust*` e `[innerHTML]` | `lint-file.mjs` a cada edição | Sondas do kit contra o ESLint real |
| **LLM06 Agência excessiva** | PR obrigatório, `CODEOWNERS` nos arquivos de gate, subagentes sem escrita | Guard nega push forçado, `--no-verify`, edição de protegidos e aprovar o próprio PR; pede confirmação para escrita pelo `gh` ou por servidor MCP, e para escrita fora do projeto | `tests/hooks/guard-files.test.mjs`, `tests/hooks/guard-mcp.test.mjs`, `tests/hooks/readonly-git.test.mjs` |
| **LLM10 Consumo sem limite** | `--max-budget-usd`, `timeout-minutes` e `concurrency` no CI | `maxTurns` nos subagentes; o hook de Stop desiste de erro repetido | `tests/hooks/stop-verify.test.mjs` |
| **Reward hacking** | `scripts/check-assertions-diff.mjs`, executado a partir da base do PR, reprova asserção enfraquecida e código novo sem spec; a label que libera vale para um commit e não pode vir do autor | Guard pede confirmação quando a edição enfraquece um spec | `tests/hooks/spec-analysis.test.mjs`, `tests/scripts/check-assertions-diff.test.mjs`, `tests/scripts/workflows.test.mjs` |

## Agente disparado por issue
`.github/workflows/agent-task.yml` é o ponto de maior risco: texto de terceiros vira instrução para um processo que executa código.

| | Job `agent` | Job `publish` |
|---|---|---|
| Lê a issue | Sim, congelada no momento da label | Não |
| Executa código do repositório e do agente | Sim | Não |
| Chave da API | Sim, removida do ambiente dos subprocessos | Não |
| Escrita no GitHub | Não | Sim |
| Saída | Um patch | PR de rascunho, depois de `scripts/check-agent-patch.mjs` |

O validador aceita só `src/`, `libs/`, `projects/`, `apps/` e `e2e/`, sem arquivos ocultos, e recusa ali dentro os caminhos protegidos, symlinks, executáveis e patches grandes demais para revisão. É uma lista do que pode: um arquivo desconhecido na raiz pode ser executado por alguma ferramenta.

O patch é gerado depois do agente e fora do sandbox, no mesmo runner. O Git dali não lê o `.git/config` que o agente pode ter alterado: usa a cópia do `.git` feita antes dele, sem config global nem do sistema, com `core.fsmonitor` desligado e diff sem driver externo nem `textconv`. Um `.gitattributes` que pede filtro não acha a definição e não executa nada.

## Riscos aceitos
- **Windows nativo:** sem sandbox, só hook e CI. Não processe conteúdo não confiável ali (`docs/adoption.md`).
- **Escrita dentro do projeto:** o sandbox permite, e um script executado pelo agente pode alterar um gate sem passar pelo guard. Quem barra é o `CODEOWNERS` na revisão.
- **`harness.config.json` afrouxa gates:** é lá que o projeto diz quais tokens e quais arquivos com cor crua são aceitos. O leitor recusa curinga solto e liberação de `src/` inteiro, o guard pede confirmação para editar e o `CODEOWNERS` cobre o arquivo. Uma lista longa demais ainda depende de revisão.
- **Sobra na baseline do Stylelint:** ele não reprova contagem maior que a real. Uma violação corrigida pode voltar no mesmo arquivo até alguém diminuir o número.
- **Agente com o `gh` do usuário:** para o GitHub, o que ele faz é ação do usuário. O guard nega os casos conhecidos, mas um script pode chamar a API. A barreira é a label não poder vir do autor do PR, e a variável `ASSERTIONS_SELF_APPROVAL` abre mão dela.
- **Registro do npm liberado na máquina local:** quem desenvolve precisa instalar pacotes, e `npm publish` ou o nome de um pacote podem carregar dados. O guard pede confirmação para instalar e para publicar, mas um script executado pelo agente não passa por ele. No CI, o registro está bloqueado para o agente.
- **`~/.gitconfig` legível no sandbox:** o Git precisa do nome e do e-mail do autor. Um token gravado ali fica ao alcance dos comandos do agente: use um gerenciador de credenciais.
- **Guard de shell é análise de texto:** um programa que monta o caminho em tempo de execução não é visto. Para isso existem o sandbox e o CI.
- **Spec que existe e não prova nada:** o CI exige o arquivo ao lado do código novo, não a qualidade dele. A mutação cobre só `core/domain`.
- **Compensação no mesmo spec:** a comparação é por arquivo. Uma asserção nova e forte compensa outra enfraquecida ao lado.
- **Valor esperado trocado em um teste:** `toBe(10)` virar `toBe(11)` pode ser correção ou trapaça. Nenhum gate decide; cabe ao `pr-reviewer` e à pessoa que lê os specs primeiro.
- **A chave da API no job `agent`:** o processo do agente a possui por necessidade. Use uma chave exclusiva, com limite de gasto baixo.
- **PR plausível e errado:** revisão humana continua obrigatória.
