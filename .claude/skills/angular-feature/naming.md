# Structure and names of a feature

Names follow what Angular CLI 22 generates: no `.component` or `.service` suffix in the file or the class.

## Default tree
```text
src/app/features/invoices/
  invoices.routes.ts          export const invoicesRoutes: Routes
  invoice-list.ts             class InvoiceList (page: reads the URL, wires data-access and ui)
  invoice-list.html
  invoice-list.css
  invoice-list.spec.ts        tests through the route, with HttpTestingController
  public-api.ts               only if another feature needs something from here
  ui/
    invoice-table.ts          class InvoiceTable (input() and output(), no services)
    invoice-table.html
    invoice-table.css
    invoice-table.spec.ts
  data-access/
    invoice.model.ts          domain types and query param converters
    invoices.adapter.ts       pure DTO -> domain function
    invoices.adapter.spec.ts
    invoices.api.ts           class InvoicesApi (@Service, the only file with HTTP)
```
A small template may stay inline in the `.ts`. Pure business rules go to `src/app/core/domain/`, where there is mutation testing.

## Boundaries (the `harness/boundaries` lint rule rejects anything else)
| From | May import |
|---|---|
| page | `ui/`, `data-access/`, `core/`, `shared/` |
| `ui/` | its own feature's `*.model.ts`, `core/domain/`, `shared/`, `libs/ui/` |
| `data-access/` | `core/` |
| another feature | only `public-api.ts` |
| `core/`, `shared/` | never `features/` |

## Names
- Selector in kebab-case with the prefix from `eslint.config.mjs` (`app-invoice-table`, `ds-button`).
- Handler named by the domain action (`payInvoice`, `filterByStatus`), never by the event (`onClick`).
- Dates in models and payloads are UTC ISO-8601 `string`s, never `Date`.
