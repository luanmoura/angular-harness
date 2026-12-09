# AGENTS.md

## Comandos
- Verificação rápida (loop de edição): `npm run verify:fast` (Prettier + ESLint + Stylelint + typecheck + testes)
- Verificação completa (obrigatória antes de encerrar/PR): `npm run verify` (`verify:fast` + build de produção com budgets + testes do harness)
- Lint: `npm run lint` (sem warnings) · Formatar: `npm run format`
- Typecheck de código, templates e specs: `npm run typecheck` (`tsc --noEmit` na raiz não verifica nada em um projeto do Angular CLI)
- Testes uma vez: `npm run test:ci` · um arquivo: `npm run test:ci -- --include src/app/x.spec.ts`
- E2E e acessibilidade: `npm run e2e` · Mutação em `core/domain`: `npm run test:mutation`
- Saúde do harness: `npm run harness:doctor` · Dev server: `npm start`

## Fronteiras e restrições que o código não mostra
- **Estado (3 donos — ver `docs/adr/0002-state-boundaries.md`):**
  - Filtros, ordenação, página e aba vivem na **URL** (`withComponentInputBinding` + `router.navigate` com `queryParamsHandling: 'merge'`).
  - Dados do servidor vivem em **`data-access/`** (`resource()`/`httpResource()` + Adapter puro DTO → domínio).
  - Estado efêmero de UI vive em **`signal()`** local; derivado sempre em **`computed()`** (ou `linkedSignal()` se editável), nunca via `effect()`.
- **Camadas:** `features/<feature>/` tem a página na raiz, `ui/` e `data-access/`; regra de negócio pura fica em `core/domain/`. O lint reprova import que cruza a fronteira. Se a pasta de features ou os tokens CSS deste projeto têm outro nome, ele está em `harness.config.json`.
- **Datas e contratos:** a API aceita apenas datas em **UTC ISO-8601**; nunca envie `Date` local.
- **Áreas protegidas:** `src/gen/` é código gerado (nunca edite à mão); `src/app/legacy/` está em produção (não copie seus padrões para código novo); `src/styles/tokens.css` é gerado de `tokens/`.
- **Dependências:** não instale, atualize ou remova pacotes npm sem aprovação humana explícita.

## Fluxo proporcional ao risco
- **Bug claro (< ~20 linhas, causa conhecida):** escreva primeiro o teste vermelho que reproduz o bug → confirme a falha pelo motivo certo → corrija → `npm run verify`. Não crie spec.
- **Ajuste visual/copy sem lógica:** edite → `npm run verify:fast` → valide no navegador e só com teclado.
- **Feature ambígua ou com casos de borda:** spec de 1 página aprovada → plano aprovado (<= 15 linhas) → implementação + 1 teste por critério → `npm run verify` → revisão isolada → humano.
- **Decisão arquitetural durável:** registre ADR no formato Nygard em `docs/adr/` e atualize `docs/adr/README.md`.

## Gates e critério de saída
- Toda entrega de código exige `npm run verify` com exit code `0`. Inclua o comando e as últimas linhas da saída no resumo final como evidência.
- Se um gate falhar, corrija o código. Se considerar o gate incorreto, pare e relate com o log.
- Se um hook negar uma ação, não procure outro caminho para o mesmo efeito: explique ao humano o que precisa e por quê.
- Não altere `angular.json` (budgets), `eslint.config.*`, `eslint/`, `stylelint.config.*`, `harness.config.json`, `tsconfig*.json`, `scripts/`, thresholds de snapshot/Stryker, nem enfraqueça asserções em `*.spec.ts`, adicione `it.skip`/`only`, `eslint-disable`, `@ts-ignore` ou execute `--update-snapshots` sem aprovação explícita.
