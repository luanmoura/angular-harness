# AGENTS.md

Este repositório é o kit, não um app Angular. Ele instala regras, hooks, configs e CI em apps Angular 22. As instruções que os apps recebem estão em `config/instructions/`.

## Comandos
- Verificação rápida (hooks, scripts, instalador e evals): `npm run verify:fast`
- Verificação completa, obrigatória antes de encerrar: `npm run verify` (a rápida mais o doctor)
- Uma suíte só: `node --test tests/hooks/guard-shell.test.mjs`
- Ferramentas reais contra o app de referência: `node --test kit/e2e/gates.test.mjs` e `node evals/run.mjs --validate`. **Instalam pacotes npm: só com aprovação.**
- `node evals/run.mjs --yes` **gasta créditos**: só com aprovação.

## O que vai para os projetos
| Aqui | No projeto |
|---|---|
| `.claude/`, `.mcp.json`, `.github/`, `.husky/`, `.devcontainer/`, `docs/`, `e2e/`, `scripts/`, `tests/` | Mesma posição, menos `.github/workflows/` e `docs/harness-log.md` |
| `config/` | A posição de cada item está em `TEMPLATES`, em `kit/install.mjs` |
| `AGENTS.md`, `CLAUDE.md`, `package.json`, `README.md`, `README.pt-BR.md`, `kit/`, `fixtures/`, `evals/` | Não vão |

- Escreva o que é distribuído do ponto de vista do app: `docs/` e `.claude/` não citam `kit/` como se existisse lá, e os comandos são os de `config/package.scripts.json`.
- As suítes de `tests/` também rodam dentro dos projetos. O que depende de `kit/`, `config/` ou `fixtures/` fica em `kit/tests/`.

## Restrições
- **Os hooks deste repositório valem para a sua sessão.** Uma edição pela metade em `.claude/hooks/` faz o guard falhar fechado e bloqueia tudo, inclusive o conserto. Trabalhe em um clone na pasta temporária, teste lá e traga o commit pronto com `git fetch` e `git merge --ff-only`.
- **Só módulos nativos do Node** em hooks, scripts, instalador e suítes. A raiz não tem dependências npm.
- **O instalador nunca sobrescreve o que é do projeto.** Mudança em `kit/install.mjs` exige teste em `kit/tests/upgrade.test.mjs`.
- **Windows, Linux e macOS:** teste caminhos com `\` e `/`, e `.mjs` sem depender de shell.

## Fluxo
- Toda mudança em regra, hook, script ou config começa pelo teste vermelho que prova o furo. Inclua também o caso legítimo que precisa continuar passando: bloqueio falso faz as pessoas desligarem a trava.
- Furo encontrado vira uma linha em `docs/harness-log.md`, com o teste que prova a trava.
- Mudou um risco ou o limite de um controle: atualize `docs/threat-model.md`. Decisão durável: ADR em `docs/adr/`.
- Mudou algo que vai para os projetos: aumente `kit/VERSION` (SemVer).
- Não enfraqueça teste nem trava para a verificação passar. Se um hook negar uma ação, explique ao humano o que precisa e por quê.
