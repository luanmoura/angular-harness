---
paths:
  - "src/app/**/*.{html,css,scss}"
  - "{projects,apps}/**/*.{html,css,scss}"
  - "libs/ui/**/*"
---

# UI, Acessibilidade (WCAG 2.2 AA) e Design System

## Design tokens
- Cores, espaçamentos, raios e tipografia apenas via tokens semânticos: `var(--color-*)`, `var(--space-1..8)`, `var(--radius-*)`, `var(--font-size-*)`. Se `harness.config.json` declara outros nomes, valem os dele.
- Nunca use valores crus (`#hex`, `rgb()`, `hsl()`, `oklch()`, nomes de cor como `white`, nem `px` solto em margens/paddings/raios) nem tokens primitivos (`--color-blue-600`) em componentes.
- Faltou um token semântico? Não invente valor: proponha o token em `tokens/` descrevendo o papel.
- Mantenha estilos em `styleUrl` (`.css`/`.scss`): o Stylelint não enxerga `styles` inline nem `style="..."` no template.

## HTML nativo, primitivos e teclado
- Ação do usuário = `<button type="button">`; navegação = `<a href>`. Nunca `<div (click)>`, `<span (click)>` nem `role="button"` em `div`.
- Modais = `<dialog>` com `showModal()` (sincronizando estado no evento `(close)`) ou `ds-dialog` / CDK Dialog. Em confirmações destrutivas, foco inicial na ação menos destrutiva; Esc fecha e devolve o foco ao gatilho.
- Padrões compostos (tabs, menu, combobox, listbox, tooltip): use `ds-*` de `libs/ui/`, `@angular/cdk` ou `@angular/aria`. Nunca reimplemente focus trap nem roving tabindex à mão.
- Prefira componentes `ds-*` existentes antes de criar novos; não exponha `class`/`style` como API de customização.

## Templates, estados e acessibilidade
- Templates novos usam control flow nativo (`@if`, `@for` com `track` por id único e `@empty`, `@switch`). Nunca `*ngIf`/`*ngFor`.
- Use bindings nativos `[class.ativo]="cond()"` e `[style.width]="..."` em vez de `ngClass` / `ngStyle`.
- Prefira `NgOptimizedImage` (`ngSrc`) para imagens estáticas. Toda `<img>` tem `alt` (`alt=""` se decorativa).
- Toda tela/componente cobre todos os estados: padrão, `hover`, `active`, `:focus-visible`, `disabled`, `loading`, vazio (`@empty`) e erro.
- Nunca remova foco (`outline: none` sem substituto); use `:focus-visible` com anel >= 2px e contraste >= 3:1 nos temas claro e escuro, e alvos interativos >= 24×24px.
- Não chame métodos pesados no template (use `computed()`). Nunca use `@defer` em conteúdo visível acima da dobra (LCP/CLS).
- Todo campo de formulário tem `<label>` associado (placeholder não é label); botão só com ícone tem nome acessível.
- Prefira `{{ }}` a `[innerHTML]`; nunca use `bypassSecurityTrust*` sem justificativa de segurança e origem controlada.

## Verificação
- Antes de concluir: `npm run verify:fast` (ESLint de template + Stylelint + testes) e descreva no resumo/PR como validou a navegação só por teclado.
- Se o lint falhar, corrija o código; nunca altere `stylelint.config.*`, `eslint.config.*`, budgets ou snapshots.
