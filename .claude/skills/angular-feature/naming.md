# Estrutura e nomes de uma feature

Os nomes seguem o que o Angular CLI 22 gera: sem sufixo `.component` ou `.service` no arquivo nem na classe.

## Árvore padrão
```text
src/app/features/invoices/
  invoices.routes.ts          export const invoicesRoutes: Routes
  invoice-list.ts             class InvoiceList (página: lê a URL, liga data-access e ui)
  invoice-list.html
  invoice-list.css
  invoice-list.spec.ts        testes pela rota, com HttpTestingController
  public-api.ts               só se outra feature precisar de algo daqui
  ui/
    invoice-table.ts          class InvoiceTable (input() e output(), sem services)
    invoice-table.html
    invoice-table.css
    invoice-table.spec.ts
  data-access/
    invoice.model.ts          tipos de domínio e conversores de query param
    invoices.adapter.ts       função pura DTO -> domínio
    invoices.adapter.spec.ts
    invoices.api.ts           class InvoicesApi (@Service, único arquivo com HTTP)
```
Template pequeno pode ficar inline no `.ts`. Regra de negócio pura vai para `src/app/core/domain/`, onde há teste de mutação.

## Fronteiras (a regra de lint `harness/boundaries` reprova o contrário)
| De | Pode importar |
|---|---|
| página | `ui/`, `data-access/`, `core/`, `shared/` |
| `ui/` | `*.model.ts` da própria feature, `core/domain/`, `shared/`, `libs/ui/` |
| `data-access/` | `core/` |
| outra feature | somente `public-api.ts` |
| `core/`, `shared/` | nunca `features/` |

## Nomes
- Seletor em kebab-case com o prefixo do `eslint.config.mjs` (`app-invoice-table`, `ds-button`).
- Handler pela ação de domínio (`payInvoice`, `filterByStatus`), nunca pelo evento (`onClick`).
- Datas em modelos e payloads são `string` UTC ISO-8601, nunca `Date`.
