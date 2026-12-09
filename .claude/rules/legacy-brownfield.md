---
paths:
  - "**/src/app/legacy/**"
---

# Legacy Code (Brownfield & Strangler Fig)

1. Do not refactor any legacy file without green characterization tests (`*.characterization.spec.ts`) covering the public boundary (inputs, outputs, DOM, HTTP calls) — never couple tests to private fields.
2. Characterization tests record the CURRENT observed behavior. If a result looks like a bug, keep the observed value, name the test with `BUG?` and do not fix production code at this stage.
3. Never delete, weaken or mark as `skip` a characterization test. In a structural refactor, a spec failure means a regression in the code.
4. Keep PRs strictly apart:
   - **Characterization PR:** only new `*.characterization.spec.ts`, no production change.
   - **Structural PR:** identical behavior, characterization tests untouched and green.
   - **Functional PR:** an intentional rule change or a `BUG?` fix, updating specs with an explicit reason.
5. Migrate one slice (one use case) per PR using Strangler Fig: create seams in the Router (`canMatch` + feature flag) or through `*.legacy-adapter.ts` to isolate old types (lint rejects any other import from `legacy/`), with no Big Bang rewrites.
6. Control volatile values (dates, clock, randomness) with `vi.useFakeTimers()` + `vi.setSystemTime()` or clock injection; never depend on the real `Date.now()`.
7. Old violations live in `eslint-suppressions.json` and `stylelint-suppressions.json`. When you fix an ESLint one, run `npm run lint:prune`; never run `lint:baseline` to make new code pass.
8. Prefer official Angular CLI migrations (standalone, control flow, `inject()`, signal inputs) in a separate mechanical PR before semantic refactors.
