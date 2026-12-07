---
paths:
  - "src/app/**/*.ts"
  - "{libs,projects,apps}/**/*.ts"
---

# Componentes, Reatividade e Arquitetura (Angular 22)

Itens marcados com **(lint)** são erro de ESLint; os demais dependem de você e da revisão.

## Componentes e injeção
- Não declare `standalone: true` nem `ChangeDetectionStrategy.OnPush`: ambos são o padrão. Relaxar a detecção de mudanças é proibido **(lint)**.
- Entrada por `input()`/`input.required()`, saída por `output()`, two-way por `model()`; nunca `@Input()`/`@Output()` **(lint)**.
- Use `host: { ... }` no decorator; nunca `@HostBinding`/`@HostListener` **(lint)**.
- Use `inject()` em inicializadores de campo. Service singleton usa `@Service()`; `@Injectable()` só quando precisar de escopo ou factory próprios.
- Formulários novos usam Signal Forms (`@angular/forms/signals`). Não misture com Reactive Forms na mesma tela.
- Leia `input()` dentro de `computed()`, `effect()` ou `resource()`, nunca no construtor (o valor ainda não chegou).
- O app é zoneless: mudar um campo comum em callback assíncrono não atualiza a tela. Exponha estado por signal.

## Signals e estado
- Derivado usa `computed()`; derivado e editável usa `linkedSignal()`. `effect()` nunca escreve em outro signal **(lint)** nem busca dados (use `httpResource()`/`resource()`).
- `effect()` serve para APIs imperativas: DOM, `localStorage`, gráfico, analytics, `<dialog>`.
- Nunca altere o array ou objeto de um signal no lugar (`.push()`, `.splice()`): use `.update((list) => [...list, item])`.
- `BehaviorSubject` para estado é proibido **(lint)**; veja `docs/adr/0002-state-boundaries.md`.

## RxJS e concorrência
- Em componente ou diretiva, `subscribe()` exige `takeUntilDestroyed()` no mesmo pipe **(lint)**; fora do contexto de injeção, passe o `DestroyRef`. Prefira `toSignal()` ou `async`.
- `setTimeout`/`setInterval` em componente são proibidos **(lint)**: use `timer()`/`interval()`.
- Chame `toSignal()` e `toObservable()` só em inicializadores de campo.
- Operador pela semântica: `switchMap` em leitura (cancela a anterior), `exhaustMap` em submit e pagamento (ignora duplo clique), `concatMap` em escritas ordenadas, `mergeMap` só em operações independentes com limite.
- Query params por `{ params }`; nunca concatene entrada do usuário em URL.

## Camadas (conferidas pela regra `harness/boundaries` **(lint)**, em import relativo ou por alias do `tsconfig`)
- `features/<feature>/`: página na raiz, `ui/` para apresentação, `data-access/` para HTTP e tradução DTO → domínio por função pura.
- `ui/` não injeta services; de `data-access/`, só importa `*.model.ts`.
- HTTP vive apenas em `data-access/`. Uma feature só usa outra por `public-api.ts`. `core/` e `shared/` não dependem de features.
- Regras de negócio puras vivem em `core/domain/`, sem Angular; nunca duplique o cálculo em componente.
- Código novo só toca `legacy/` por um arquivo `*.legacy-adapter.ts`.

## Simplicidade
- Arquivos sem sufixo de tipo, como o Angular CLI gera: `invoice-list.ts`, classe `InvoiceList`.
- Não crie interface, factory ou facade sem um segundo consumidor concreto.
- Nomeie handlers pela intenção (`saveInvoice`), não pelo evento (`handleClick`).
