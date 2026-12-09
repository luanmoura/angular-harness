---
paths:
  - "**/src/app/legacy/**"
---

# Código Legado (Brownfield & Strangler Fig)

1. Não refatore nenhum arquivo legado sem testes de caracterização (`*.characterization.spec.ts`) verdes cobrindo a fronteira pública (entradas, saídas, DOM, chamadas HTTP) — nunca acople testes a campos privados.
2. Testes de caracterização registram o comportamento ATUAL observado. Se um resultado parecer bug, mantenha o valor observado, nomeie o teste com `BUG?` e não corrija o código de produção nesta etapa.
3. Nunca apague, enfraqueça ou marque como `skip` um teste de caracterização. Em refatoração estrutural, falha no spec indica regressão no código.
4. Separe estritamente os PRs:
   - **PR de caracterização:** apenas `*.characterization.spec.ts` novos, sem mudar produção.
   - **PR estrutural:** comportamento idêntico, testes de caracterização intactos e verdes.
   - **PR funcional:** mudança intencional de regra ou correção de `BUG?`, atualizando specs com motivo explícito.
5. Migre uma fatia (um caso de uso) por PR usando Strangler Fig: crie seams no Router (`canMatch` + feature flag) ou via `*.legacy-adapter.ts` para isolar tipos antigos (o lint reprova qualquer outro import de `legacy/`), sem reescritas Big Bang.
6. Controle valores voláteis (datas, relógio, aleatoriedade) com `vi.useFakeTimers()` + `vi.setSystemTime()` ou injeção de clock; nunca dependa de `Date.now()` real.
7. Violação antiga fica em `eslint-suppressions.json` e `stylelint-suppressions.json`. Ao corrigir uma do ESLint, rode `npm run lint:prune`; nunca rode `lint:baseline` para fazer código novo passar.
8. Prefira migrações oficiais do Angular CLI (standalone, control flow, `inject()`, signal inputs) em PR mecânico separado antes de refatorações semânticas.
