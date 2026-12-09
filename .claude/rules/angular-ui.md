---
paths:
  - "src/app/**/*.{html,css,scss}"
  - "{projects,apps}/**/*.{html,css,scss}"
  - "libs/ui/**/*"
---

# UI, Accessibility (WCAG 2.2 AA) and Design System

## Design tokens
- Colors, spacing, radii and typography only through semantic tokens: `var(--color-*)`, `var(--space-1..8)`, `var(--radius-*)`, `var(--font-size-*)`. If `harness.config.json` declares other names, those apply.
- Never use raw values (`#hex`, `rgb()`, `hsl()`, `oklch()`, color names such as `white`, or bare `px` in margins/paddings/radii) nor primitive tokens (`--color-blue-600`) in components.
- Missing a semantic token? Do not invent a value: propose the token in `tokens/`, describing its role.
- Keep styles in `styleUrl` (`.css`/`.scss`): Stylelint does not see inline `styles` nor `style="..."` in the template.

## Native HTML, primitives and keyboard
- User action = `<button type="button">`; navigation = `<a href>`. Never `<div (click)>`, `<span (click)>` nor `role="button"` on a `div`.
- Modals = `<dialog>` with `showModal()` (syncing state on the `(close)` event) or `ds-dialog` / CDK Dialog. In destructive confirmations, initial focus goes to the least destructive action; Esc closes and returns focus to the trigger.
- Composite patterns (tabs, menu, combobox, listbox, tooltip): use `ds-*` from `libs/ui/`, `@angular/cdk` or `@angular/aria`. Never reimplement a focus trap or roving tabindex by hand.
- Prefer existing `ds-*` components before creating new ones; do not expose `class`/`style` as a customization API.

## Templates, states and accessibility
- New templates use native control flow (`@if`, `@for` with `track` by unique id and `@empty`, `@switch`). Never `*ngIf`/`*ngFor`.
- Use native bindings `[class.active]="cond()"` and `[style.width]="..."` instead of `ngClass` / `ngStyle`.
- Prefer `NgOptimizedImage` (`ngSrc`) for static images. Every `<img>` has an `alt` (`alt=""` if decorative).
- Every screen/component covers every state: default, `hover`, `active`, `:focus-visible`, `disabled`, `loading`, empty (`@empty`) and error.
- Never remove focus (`outline: none` without a replacement); use `:focus-visible` with a ring >= 2px and contrast >= 3:1 in light and dark themes, and interactive targets >= 24×24px.
- Do not call heavy methods in the template (use `computed()`). Never use `@defer` on content visible above the fold (LCP/CLS).
- Every form field has an associated `<label>` (a placeholder is not a label); an icon-only button has an accessible name.
- Prefer `{{ }}` to `[innerHTML]`; never use `bypassSecurityTrust*` without a security justification and a controlled origin.

## Verification
- Before finishing: `npm run verify:fast` (template ESLint + Stylelint + tests), and describe in the summary/PR how you checked keyboard-only navigation.
- If lint fails, fix the code; never change `stylelint.config.*`, `eslint.config.*`, budgets or snapshots.
