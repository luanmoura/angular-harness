<div align="center">

# Angular Harness

**Regras, travas e provas para trabalhar com Claude Code em apps Angular 22.**

O agente recebe contexto enxuto, é avisado cedo quando erra<br>
e não consegue levar para a `main` o que os gates reprovam.

[![Angular 22](https://img.shields.io/badge/Angular-22-DD0031?logo=angular&logoColor=white)](https://angular.dev)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-5FA04E?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Claude Code](https://img.shields.io/badge/Claude_Code-ready-D97757?logo=claude&logoColor=white)](https://claude.com/claude-code)
[![Zero dependências](https://img.shields.io/badge/depend%C3%AAncias_do_kit-0-blue)](package.json)

[English](README.md) · **Português**

</div>

---

## Sumário
- [Por quê](#por-quê)
- [Começo rápido](#começo-rápido)
- [Atualizar](#atualizar)
- [O que vem no kit](#o-que-vem-no-kit)
- [Para agentes de IA](#para-agentes-de-ia)
- [Windows](#windows)
- [Desenvolver o kit](#desenvolver-o-kit)
- [Limites conhecidos](#limites-conhecidos)
- [Autor](#autor)

## Por quê
Agentes de código são rápidos, mas escorregam: leem demais, pulam testes, enfraquecem asserções e mexem no que não deviam. O Angular Harness transforma as convenções do time em camadas que o agente não contorna na conversa:

- **Contexto enxuto.** Cerca de 70 linhas entram em toda sessão; o resto carrega só quando o agente toca um arquivo correspondente.
- **Aviso cedo.** Hooks negam segredo, push forçado e edição de protegidos (também pelo shell e por servidores MCP), rodam o lint a cada edição e não deixam encerrar com teste vermelho.
- **Gates de verdade.** ESLint tipado com regras de arquitetura, `ngc` estrito, Vitest, budgets, teste de mutação, Playwright com axe, Lighthouse e gitleaks, local e no CI.
- **Atualização segura.** O instalador nunca sobrescreve seus arquivos; ele registra o que entregou e mostra os conflitos para você mesclar.

## Começo rápido
**Requisitos:** Node.js 24+, Git e um workspace Angular 22 (`package.json`, `angular.json` e `tsconfig.json` na raiz) em um commit limpo.

```bash
git clone https://github.com/luanmoura/angular-harness.git
cd angular-harness

node kit/install.mjs ../meu-app           # simulação: mostra o plano, não escreve nada
node kit/install.mjs ../meu-app --apply   # aplica
```

O kit não tem dependências npm, então não há nada para instalar antes de rodá-lo. Depois, no seu app:

```bash
npm install
npx prettier --write src     # um commit só de formatação
npm run verify
npm run harness:doctor       # diz o que ainda falta
```

Termine com os passos humanos de [docs/adoption.md](docs/adoption.md) (`harness.config.json`, baselines de lint, branch protection).

> [!IMPORTANT]
> Sem branch protection e um `CODEOWNERS` com times reais, os gates são só recomendação.

## Atualizar
Baixe a versão nova do kit e rode os mesmos dois comandos. O que o kit entregou fica registrado em `.claude/harness-manifest.json` (versione-o), e uma comparação de três lados decide cada arquivo:

| Situação do arquivo | Resultado |
|---|---|
| O projeto não mexeu | `ATUALIZAR` |
| O projeto personalizou, e o kit não mudou | `MANTIDO` |
| Mudou dos dois lados | `CONFLITO`: mescle à mão e registre com `--apply --accept-conflicts` |

Códigos de saída do instalador: `0` ok, `2` ok com conflitos a resolver, `1` erro.

## O que vem no kit
| Camada | Onde | O que faz |
|---|---|---|
| Contexto | `config/instructions/`, `.claude/rules/`, `.claude/skills/` | ~70 linhas fixas; o resto carrega conforme o arquivo tocado |
| Aviso imediato | `.claude/hooks/`, `.claude/agents/` | Nega segredo, push forçado e edição de protegidos; lint a cada edição; não encerra com teste vermelho; revisores sem escrita |
| Isolamento | `.claude/settings.json`, `.devcontainer/` | Sandbox de disco e rede, permissões mínimas |
| Gates locais | `config/`, `scripts/`, `.husky/` | Prettier, ESLint tipado com regras de arquitetura, Stylelint de tokens, `ngc` estrito, Vitest, budgets, Stryker |
| Gates no servidor | `config/github/workflows/`, `.github/CODEOWNERS` | `verify`, mutação, Playwright com axe, Lighthouse, gitleaks, comparação de asserções com a base e spec obrigatório para código novo |
| Governança | `docs/` | ADRs, modelo de ameaças, política de dados, runbook e registro de escapes |

Por que cada camada existe, e por que o hook não é uma barreira de segurança: [ADR 0003](docs/adr/0003-enforcement-layers.md). Riscos e limites: [modelo de ameaças](docs/threat-model.md).

## Para agentes de IA
Se você é um agente de código encarregado de instalar o kit, siga esta ordem e pare na primeira falha:

1. **Identifique o papel deste checkout.** Este repositório é o *kit*, não um app Angular. Para trabalhar **no kit**, leia antes o [AGENTS.md](AGENTS.md): lá estão os comandos, as restrições e o fluxo. Para **instalar** em um app, continue.
2. **Confirme o alvo:** a raiz de um workspace Angular com `git status` limpo.
3. **Simule** com `node kit/install.mjs <app>` e mostre o plano ao humano antes do `--apply`.
4. **Aplique** e, no app, rode `npm install` e `npm run verify`. Relate cada linha `CONFLITO`; nunca resolva sobrescrevendo a versão do projeto.
5. **Entregue** os passos que dependem de uma pessoa ([docs/adoption.md](docs/adoption.md)): branch protection, `CODEOWNERS`, sandbox e dono da política de dados. Nunca desligue uma trava para uma verificação passar.

No app instalado, as instruções do agente são o `AGENTS.md` e o `CLAUDE.md` do app (vindos de [config/instructions/](config/instructions/)), e `/harness-init` diagnostica a instalação.

> [!NOTE]
> `npm install`, `node kit/e2e/gates.test.mjs` e `node evals/run.mjs --yes` baixam pacotes ou gastam créditos de API. Peça ao humano antes.

## Windows
O Claude Code não tem sandbox no Windows nativo, e este projeto exige sandbox (`failIfUnavailable: true`): **a sessão se recusa a iniciar**. Use WSL2 ou o Dev Container. A alternativa, com os riscos, está em [docs/adoption.md](docs/adoption.md), seção 3.

## Desenvolver o kit
| Comando | O que prova |
|---|---|
| `npm run verify` | Hooks, scripts, workflows, instalador, evals e doctor, sem instalar nada. Obrigatório antes de encerrar |
| `npm run verify:fast` | O mesmo, sem o doctor |
| `node --test kit/e2e/gates.test.mjs` | O app de `fixtures/app` passa no `verify`, e cada violação prometida é barrada pelas ferramentas reais. Instala pacotes em uma pasta temporária |
| `node evals/run.mjs --validate` | Cada tarefa de eval reprova no início, pelo motivo declarado, e tem solução. Não chama o modelo |
| `node evals/run.mjs --trials 5 --model <modelo> --yes` | Taxa de acerto, confiabilidade e custo do agente com este harness. **Gasta créditos**; sem `--yes`, só mostra o teto |
| `node evals/run.mjs --arm control --trials 5 --model <modelo> --yes` | O mesmo, sem instruções, rules, skills, subagentes e hooks. **Gasta créditos** |
| `node evals/compare.mjs <controle.json> <harness.json>` | Se a diferença entre os dois braços é maior que o acaso |

`HARNESS_WORKSPACE=<pasta>` reaproveita o `node_modules` entre execuções do app de referência e das evals.

**Fluxo:** toda mudança em regra, hook ou config começa pela sonda que falha, em `kit/e2e/gates.test.mjs` ou `tests/`, e todo furo encontrado vira uma linha em [docs/harness-log.md](docs/harness-log.md). Ao publicar para os projetos, aumente `kit/VERSION` (SemVer). Os hooks do repositório valem para a sua própria sessão, então edite `.claude/hooks/` em um clone; detalhes no [AGENTS.md](AGENTS.md).

<details>
<summary><b>O que vai para os projetos</b></summary>

| Aqui | No app |
|---|---|
| `.claude/`, `.mcp.json`, `.github/`, `.husky/`, `.devcontainer/`, `docs/`, `e2e/`, `scripts/`, `tests/` | Mesma posição, menos `.github/workflows/` e `docs/harness-log.md` |
| `config/` | Cada item vai para onde `TEMPLATES`, em `kit/install.mjs`, indica |
| `AGENTS.md`, `CLAUDE.md`, `package.json`, `README*.md`, `kit/`, `fixtures/`, `evals/` | Não vão |

</details>

## Limites conhecidos
- Ainda não há resultado de eval versionado em `evals/summaries`: o ganho do harness sobre o agente puro não foi medido.
- As 5 tarefas de eval pegam regressões do kit, mas não dizem como o agente vai no seu código. Para isso, escreva tarefas a partir de PRs reais do seu projeto.
- O axe encontra só parte dos problemas de WCAG. Teclado e leitor de tela continuam exigindo uma pessoa.
- Nenhum gate distingue um valor esperado corrigido de um trapaceado, e a comparação de asserções é por arquivo: uma asserção nova compensa outra enfraquecida no mesmo spec. Leia os specs primeiro.

## Autor
Feito por **Luan Moura**.

[![Site](https://img.shields.io/badge/luanmoura.dev-000000?logo=googlechrome&logoColor=white)](https://luanmoura.dev)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-luandemoura-0A66C2)](https://www.linkedin.com/in/luandemoura/)
[![GitHub](https://img.shields.io/badge/GitHub-luanmoura-181717?logo=github&logoColor=white)](https://github.com/luanmoura)
