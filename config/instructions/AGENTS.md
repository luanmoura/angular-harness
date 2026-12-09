# AGENTS.md

## Commands
- Quick check (edit loop): `npm run verify:fast` (Prettier + ESLint + Stylelint + typecheck + tests)
- Full check (required before finishing or opening a PR): `npm run verify` (`verify:fast` + production build with budgets + harness tests)
- Lint: `npm run lint` (no warnings) · Format: `npm run format`
- Typecheck of code, templates and specs: `npm run typecheck` (`tsc --noEmit` at the root checks nothing in an Angular CLI project)
- Tests once: `npm run test:ci` · one file: `npm run test:ci -- --include src/app/x.spec.ts`
- E2E and accessibility: `npm run e2e` · Mutation in `core/domain`: `npm run test:mutation`
- Harness health: `npm run harness:doctor` · Dev server: `npm start`

## Boundaries and constraints the code does not show
- **State (3 owners, see `docs/adr/0002-state-boundaries.md`):**
  - Filters, sorting, page and tab live in the **URL** (`withComponentInputBinding` + `router.navigate` with `queryParamsHandling: 'merge'`).
  - Server data lives in **`data-access/`** (`resource()`/`httpResource()` + a pure DTO → domain Adapter).
  - Ephemeral UI state lives in a local **`signal()`**; derived state always in **`computed()`** (or `linkedSignal()` if editable), never through `effect()`.
- **Layers:** `features/<feature>/` has the page at its root, plus `ui/` and `data-access/`; pure business rules live in `core/domain/`. Lint rejects an import that crosses the boundary. If this project's features folder or CSS tokens have another name, it is in `harness.config.json`.
- **Dates and contracts:** the API accepts only **UTC ISO-8601** dates; never send a local `Date`.
- **Protected areas:** `src/gen/` is generated code (never edit it by hand); `src/app/legacy/` is in production (do not copy its patterns into new code); `src/styles/tokens.css` is generated from `tokens/`.
- **Dependencies:** do not install, update or remove npm packages without explicit human approval.

## Workflow in proportion to risk
- **Clear bug (< ~20 lines, known cause):** first write the red test that reproduces the bug → confirm it fails for the right reason → fix → `npm run verify`. No spec.
- **Visual or copy change without logic:** edit → `npm run verify:fast` → check in the browser and with the keyboard only.
- **Ambiguous feature or one with edge cases:** approved 1-page spec → approved plan (<= 15 lines) → implementation + 1 test per criterion → `npm run verify` → isolated review → human.
- **Durable architectural decision:** record a Nygard-format ADR in `docs/adr/` and update `docs/adr/README.md`.

## Gates and exit criteria
- Every code delivery requires `npm run verify` with exit code `0`. Put the command and the last lines of its output in the final summary as evidence.
- If a gate fails, fix the code. If you think the gate is wrong, stop and report it with the log.
- If a hook denies an action, do not look for another way to the same effect: explain to the human what you need and why.
- Do not change `angular.json` (budgets), `eslint.config.*`, `eslint/`, `stylelint.config.*`, `harness.config.json`, `tsconfig*.json`, `scripts/` or snapshot/Stryker thresholds, and do not weaken assertions in `*.spec.ts`, add `it.skip`/`only`, `eslint-disable` or `@ts-ignore`, or run `--update-snapshots` without explicit approval.
