---
paths:
  - "src/app/**/*.ts"
  - "{libs,projects,apps}/**/*.ts"
---

# Components, Reactivity and Architecture (Angular 22)

Items marked **(lint)** are ESLint errors; the rest depend on you and on review.

## Components and injection
- Do not declare `standalone: true` or `ChangeDetectionStrategy.OnPush`: both are the default. Relaxing change detection is forbidden **(lint)**.
- Input through `input()`/`input.required()`, output through `output()`, two-way through `model()`; never `@Input()`/`@Output()` **(lint)**.
- Use `host: { ... }` in the decorator; never `@HostBinding`/`@HostListener` **(lint)**.
- Use `inject()` in field initializers. A singleton service uses `@Service()`; `@Injectable()` only when it needs its own scope or factory.
- New forms use Signal Forms (`@angular/forms/signals`). Do not mix them with Reactive Forms on the same screen.
- Read `input()` inside `computed()`, `effect()` or `resource()`, never in the constructor (the value has not arrived yet).
- The app is zoneless: changing a plain field in an async callback does not update the screen. Expose state through a signal.

## Signals and state
- Derived state uses `computed()`; derived and editable uses `linkedSignal()`. `effect()` never writes to another signal **(lint)** nor fetches data (use `httpResource()`/`resource()`).
- `effect()` is for imperative APIs: DOM, `localStorage`, charts, analytics, `<dialog>`.
- Never change a signal's array or object in place (`.push()`, `.splice()`): use `.update((list) => [...list, item])`.
- `BehaviorSubject` for state is forbidden **(lint)**; see `docs/adr/0002-state-boundaries.md`.

## RxJS and concurrency
- In a component or directive, `subscribe()` requires `takeUntilDestroyed()` in the same pipe **(lint)**; outside an injection context, pass the `DestroyRef`. Prefer `toSignal()` or `async`.
- `setTimeout`/`setInterval` in components are forbidden **(lint)**: use `timer()`/`interval()`.
- Call `toSignal()` and `toObservable()` only in field initializers.
- Pick the operator by its semantics: `switchMap` for reads (cancels the previous one), `exhaustMap` for submit and payment (ignores double clicks), `concatMap` for ordered writes, `mergeMap` only for independent operations with a limit.
- Query params through `{ params }`; never concatenate user input into a URL.

## Layers (checked by the `harness/boundaries` rule **(lint)**, in relative imports or through `tsconfig` aliases)
- `features/<feature>/`: page at the root, `ui/` for presentation, `data-access/` for HTTP and DTO → domain mapping by a pure function.
- `ui/` does not inject services; from `data-access/` it only imports `*.model.ts`.
- HTTP lives only in `data-access/`. A feature uses another only through `public-api.ts`. `core/` and `shared/` do not depend on features.
- Pure business rules live in `core/domain/`, without Angular; never duplicate the calculation in a component.
- New code only touches `legacy/` through a `*.legacy-adapter.ts` file.

## Simplicity
- Files without a type suffix, as the Angular CLI generates them: `invoice-list.ts`, class `InvoiceList`.
- Do not create an interface, factory or facade without a second concrete consumer.
- Name handlers by intent (`saveInvoice`), not by event (`handleClick`).
