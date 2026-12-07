---
name: angular-feature
description: Cria uma feature Angular completa (data-access com httpResource e adapter DTO-domínio, componentes ui só com input/output, página com estado na URL, rota lazy e specs por role). Use ao criar nova tela, página, feature ou rota em src/app/features/.
argument-hint: "[nome-da-feature-em-kebab-case]"
---

# Criar feature Angular: $ARGUMENTS

## Antes de criar arquivos
1. Confirme que `src/app/features/$ARGUMENTS/` não existe. Se existir, pare e pergunte se é para estender.
2. Leia uma feature existente em `src/app/features/`, se houver, e `docs/adr/README.md`. O padrão do projeto vence este texto.
3. Leia [naming.md](naming.md): árvore, nomes e fronteiras.

## Passos
1. **`data-access/`**
   - `*.model.ts`: tipos de domínio e funções que convertem query param em valor válido ou `undefined`.
   - `*.adapter.ts`: função pura DTO → domínio. Datas em UTC ISO-8601; valor desconhecido lança erro, não vira padrão silencioso.
   - `*.api.ts`: classe com `@Service()` que devolve `httpResource()` com `parse` chamando o adapter. Para escrita, `HttpClient`.
2. **`ui/`**
   - `input()`, `output()` e `computed()`; nenhum service.
   - `@if`, `@for` com `track` por id e `@empty`; `<button type="button">`, `<table>`, `<dialog>`.
   - Só tokens semânticos no CSS.
3. **Página**
   - Filtro, ordenação, página e aba chegam por `input()` com `transform`, via `withComponentInputBinding()`. Query param é entrada do usuário: valide.
   - Gravação só por `router.navigate([], { queryParams, queryParamsHandling: 'merge' })`; `null` remove o parâmetro.
   - Cubra carregando (`role="status"`), vazio e erro (`role="alert"`, com ação de tentar de novo).
4. **Rota lazy:** exporte as rotas em `$ARGUMENTS.routes.ts` e registre com `loadChildren` em `src/app/app.routes.ts`. Inclua o caminho em `ROUTES`, em `e2e/a11y.spec.ts`.
5. **Testes**
   - Adapter: caso normal, borda e valor desconhecido.
   - `ui/`: por role e nome acessível, com ao menos uma interação só de teclado.
   - Página: pela rota, com `RouterTestingHarness` e `HttpTestingController`. Verifique a leitura da URL, a gravação nela, um parâmetro inválido e o erro da API.
6. **Verificação:** `npm run verify` até exit code `0`.

## Saída esperada
Arquivos criados e alterados, e as últimas 10 linhas do `npm run verify`.
