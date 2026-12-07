---
name: migrate-legacy-slice
description: Migra uma fatia de código Angular legado usando testes de caracterização e Strangler Fig, separando PR de caracterização, PR estrutural e PR funcional. Use apenas por invocação manual /migrate-legacy-slice.
argument-hint: "[caminho-legado, ex.: src/app/legacy/orders] [fatia/caso-de-uso]"
disable-model-invocation: true
allowed-tools: Read Grep Glob Edit Write Bash(npm run test:ci) Bash(npm run test:ci -- --include *) Bash(npm run verify) Bash(npm run verify:fast) Bash(git status *) Bash(git diff *)
---

# Migrar fatia legada: $ARGUMENTS

> Nunca reescreva um módulo legado em um único PR (proibido Big Bang). Siga a sequência estrita abaixo, parando entre as etapas para revisão humana.

## Etapa 1 — Mapear sem editar (isolate)
1. Acione o subagente `codebase-scout` para mapear na pasta informada:
   - Todos os ramos de decisão (`if`/`switch`/ternários) e regras implícitas.
   - Dependências externas (`HttpClient`, `Date.now`/`new Date()`, `Math.random()`, `localStorage`, serviços globais).
   - Pontos de costura (*seams*): rotas no Router, tokens de DI ou chamadas públicas.
2. Apresente o mapa ao usuário e confirme qual **único caso de uso** será a fatia deste ciclo. Aguarde aprovação.

## Etapa 2 — Rede de caracterização (PR de caracterização)
1. Crie `*.characterization.spec.ts` cobrindo a fronteira pública (entradas → saídas/DOM/HTTP), sem acoplar a campos privados.
2. Controle relógio e aleatoriedade (`vi.useFakeTimers()` + `vi.setSystemTime(...)` ou injeção de clock).
3. Asserte o comportamento **ATUAL observado**. Se algo parecer bug, mantenha o valor observado, nomeie o teste com `BUG? <descrição>` e **não altere o código de produção**.
4. Rode `npm run test:ci` até ficar verde.
5. **Prove a rede:** confirme que mutações em ramos relevantes deixam testes vermelhos.
6. **PARE aqui** se esta execução for o PR de caracterização. Liste os itens `BUG?` para virarem issues separadas e aguarde aprovação antes de refatorar.

## Etapa 3 — Refatoração ou Strangler Fig (PR estrutural)
1. Para transformações mecânicas (standalone, control flow, `inject()`, signal inputs), prefira as migrações oficiais do Angular CLI em PR dedicado.
2. Para a fatia semântica: extraia um **Adapter** (`*.legacy-adapter.ts`, o único tipo de arquivo novo que o lint deixa importar de `legacy/`) ou crie uma rota nova atrás de `canMatch` + feature flag (arquitetura transitória com critério e prazo de remoção).
3. Mantenha `*.characterization.spec.ts` **100% intactos** (`git diff --quiet -- "**/*.characterization.spec.ts"`).
4. Rode `npm run verify` até exit code `0` e acione `pr-reviewer`.

## Etapa 4 — Mudança de comportamento (PR funcional separado)
Somente quando explicitamente solicitado em PR separado: corrija itens `BUG?` atualizando o spec correspondente com motivo explícito, rode `npm run verify` e aguarde revisão humana.
