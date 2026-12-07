# Angular Harness

Regras, travas e provas para trabalhar com Claude Code em um projeto Angular 22: o agente recebe contexto enxuto, é avisado cedo quando erra e não consegue levar para a `main` o que os gates reprovam.

## Instalar em um projeto
Na pasta do kit, com o projeto em um commit limpo:
```bash
node kit/install.mjs ../meu-app            # mostra o plano, não escreve nada
node kit/install.mjs ../meu-app --apply    # aplica
```
O instalador nunca sobrescreve arquivos seus. O que diverge é mantido e listado como `CONFLITO`, para você mesclar. Depois, no projeto:
```bash
npm install
npx prettier --write src
npm run verify
npm run harness:doctor
```
Para atualizar, rode os mesmos comandos a partir da versão nova do kit. O que o kit entregou fica registrado em `.claude/harness-manifest.json` (versione-o):

| Situação do arquivo | Resultado |
|---|---|
| O projeto não mexeu | `ATUALIZAR` |
| O projeto personalizou, e o kit não mudou | `MANTIDO` |
| Mudou dos dois lados | `CONFLITO`: mescle à mão e registre com `--apply --accept-conflicts` |

Em seguida, faça os passos de [docs/adoption.md](docs/adoption.md). **Sem branch protection e `CODEOWNERS` com times reais, os gates são só recomendação.**

## Windows
O Claude Code não tem sandbox no Windows nativo, e este projeto exige sandbox (`failIfUnavailable: true`): **a sessão se recusa a iniciar**. Use WSL2 ou o Dev Container. A alternativa, com os riscos, está em [docs/adoption.md](docs/adoption.md), seção 3.

## O que vem no kit
| Camada | Onde | O que faz |
|---|---|---|
| Contexto | `config/instructions/`, `.claude/rules/`, `.claude/skills/` | Cerca de 70 linhas fixas; o resto carrega conforme o arquivo tocado |
| Aviso imediato | `.claude/hooks/`, `.claude/agents/` | Nega segredo, push forçado e edição de protegidos, também pelo shell e por servidores MCP; roda o lint a cada edição; não encerra com teste vermelho; revisores sem escrita |
| Isolamento | `.claude/settings.json`, `.devcontainer/` | Sandbox de disco e rede, permissões mínimas |
| Gates locais | `config/`, `scripts/`, `.husky/` | Prettier, ESLint tipado com regras de arquitetura, Stylelint de tokens, `ngc` estrito, Vitest, budgets, Stryker |
| Gates no servidor | `config/github/workflows/`, `.github/CODEOWNERS` | `verify`, mutação, Playwright com axe, Lighthouse, gitleaks, comparação de asserções com a base e spec obrigatório para código novo |
| Governança | `docs/` | ADRs, modelo de ameaças, política de dados, runbook e registro de escapes |

O papel de cada camada, e por que o hook não é uma barreira de segurança, está no [ADR 0003](docs/adr/0003-enforcement-layers.md).

## Desenvolver o kit
| Comando | Prova |
|---|---|
| `npm run verify` | Hooks, scripts, workflows, instalador, evals e doctor, sem instalar nada |
| `npm run verify:fast` | O mesmo, sem o doctor |
| `node --test kit/e2e/gates.test.mjs` | O app de `fixtures/app` passa no `verify`, e cada violação prometida é barrada pelas ferramentas reais. Instala pacotes em uma pasta temporária |
| `node evals/run.mjs --validate` | Cada tarefa de eval reprova no início, pelo motivo declarado, e tem solução. Não chama o modelo |
| `node evals/run.mjs --trials 5 --model <modelo> --yes` | Taxa de acerto, confiabilidade e custo do agente com este harness. **Gasta créditos**; sem `--yes`, só mostra o teto |
| `node evals/run.mjs --arm control --trials 5 --model <modelo> --yes` | O mesmo, sem instruções, rules, skills, subagentes e hooks. **Gasta créditos** |
| `node evals/compare.mjs <controle.json> <harness.json>` | Se a diferença entre os dois braços é maior que o acaso |

`HARNESS_WORKSPACE=<pasta>` reaproveita o `node_modules` entre execuções do app de referência e das evals.

`kit/`, `fixtures/`, `evals/` e o `AGENTS.md`, o `CLAUDE.md` e o `package.json` da raiz não vão para o projeto. De `config/`, cada item vai para a posição indicada em `kit/install.mjs`. As regras de trabalho neste repositório, como editar os hooks em um clone, estão em [AGENTS.md](AGENTS.md).

Uma mudança em regra, hook ou config começa pela sonda que falha, em `kit/e2e/gates.test.mjs` ou `tests/`. Ao publicar uma versão para os projetos, aumente `kit/VERSION`.

## Limites
- Ainda não há resultado de eval versionado em `evals/summaries`: o ganho do harness sobre o agente puro não foi medido.
- As 5 tarefas de eval pegam regressões do kit, mas não dizem como o agente vai no seu código. Para isso, escreva tarefas a partir de PRs reais do seu projeto.
- O axe encontra só parte dos problemas de WCAG. Teclado e leitor de tela continuam exigindo uma pessoa.
- Nenhum gate distingue um valor esperado corrigido de um valor esperado trapaceado, e a comparação de asserções é por arquivo: uma asserção nova compensa outra enfraquecida no mesmo spec. Leia os specs primeiro.
