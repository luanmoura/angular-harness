---
name: harness-init
description: Diagnostica a instalação do harness neste projeto Angular (hooks ligados, sandbox, configs, referências, pendências de adoção) e propõe correções. Só por invocação manual /harness-init.
disable-model-invocation: true
allowed-tools: Read Grep Glob Bash(npm run harness:doctor) Bash(npm run verify) Bash(npm run verify:fast) Bash(git status *)
---

# Validar o harness

Estado do repositório:
- Branch e mudanças: !`git status --short --branch || true`

## 1. Diagnóstico
1. Rode `npm run harness:doctor`. Ele também executa as suítes de `tests/`.
2. Se o script não existir, o kit não foi instalado por completo. Pare e peça ao humano para rodar `node kit/install.mjs <pasta-do-projeto>` a partir da pasta do kit.
3. Rode `npm run verify` e guarde o código de saída e as últimas 10 linhas.

## 2. Relatório e plano
Não edite arquivos nem instale pacotes nesta skill. Apresente:
- uma tabela com cada `FAIL` e `WARN`, o risco concreto e a correção;
- as pendências que só uma pessoa resolve, com a seção correspondente de `docs/adoption.md` (branch protection, `CODEOWNERS`, sandbox, dono da política de dados);
- um plano de até 12 linhas para o restante, e peça aprovação.

Nunca proponha desligar uma trava para o diagnóstico passar.

## 3. Conferência humana
Lembre que `/context all`, no terminal do Claude Code, mostra o que entra no contexto de toda sessão. Devem aparecer só `AGENTS.md`, `CLAUDE.md` e a rule `untrusted-data.md`.
