---
name: migrate-legacy-slice
description: Migrates a slice of legacy Angular code using characterization tests and Strangler Fig, keeping the characterization PR, the structural PR and the functional PR apart. Use only through the manual /migrate-legacy-slice invocation.
argument-hint: "[legacy-path, e.g. src/app/legacy/orders] [slice/use-case]"
disable-model-invocation: true
allowed-tools: Read Grep Glob Edit Write Bash(npm run test:ci) Bash(npm run test:ci -- --include *) Bash(npm run verify) Bash(npm run verify:fast) Bash(git status *) Bash(git diff *)
---

# Migrate legacy slice: $ARGUMENTS

> Never rewrite a legacy module in a single PR (Big Bang is forbidden). Follow the strict sequence below, stopping between stages for human review.

## Stage 1 — Map without editing (isolate)
1. Call the `codebase-scout` subagent to map, in the given folder:
   - Every decision branch (`if`/`switch`/ternaries) and implicit rule.
   - External dependencies (`HttpClient`, `Date.now`/`new Date()`, `Math.random()`, `localStorage`, global services).
   - Seams: Router routes, DI tokens or public calls.
2. Present the map to the user and confirm which **single use case** is this cycle's slice. Wait for approval.

## Stage 2 — Characterization net (characterization PR)
1. Create `*.characterization.spec.ts` covering the public boundary (inputs → outputs/DOM/HTTP), without coupling to private fields.
2. Control the clock and randomness (`vi.useFakeTimers()` + `vi.setSystemTime(...)` or clock injection).
3. Assert the **CURRENT observed** behavior. If something looks like a bug, keep the observed value, name the test with `BUG? <description>` and **do not change production code**.
4. Run `npm run test:ci` until it is green.
5. **Prove the net:** confirm that mutations in relevant branches turn tests red.
6. **STOP here** if this run is the characterization PR. List the `BUG?` items so they become separate issues, and wait for approval before refactoring.

## Stage 3 — Refactor or Strangler Fig (structural PR)
1. For mechanical transformations (standalone, control flow, `inject()`, signal inputs), prefer the official Angular CLI migrations in a dedicated PR.
2. For the semantic slice: extract an **Adapter** (`*.legacy-adapter.ts`, the only kind of new file that lint lets import from `legacy/`) or create a new route behind `canMatch` + feature flag (transitional architecture with a removal criterion and deadline).
3. Keep `*.characterization.spec.ts` **100% untouched** (`git diff --quiet -- "**/*.characterization.spec.ts"`).
4. Run `npm run verify` until exit code `0` and call `pr-reviewer`.

## Stage 4 — Behavior change (separate functional PR)
Only when explicitly requested, in a separate PR: fix `BUG?` items by updating the matching spec with an explicit reason, run `npm run verify` and wait for human review.
