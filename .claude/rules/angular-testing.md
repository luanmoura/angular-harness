---
paths:
  - "{src,libs,projects,apps,e2e}/**/*.spec.ts"
---

# Angular Tests, Accessibility and Anti-Reward-Hacking

## Flow and execution
- When fixing a bug: first write the test that reproduces the defect, run `npm run test:ci` and confirm it fails for the expected reason (not a setup error) before editing production code.
- Always run non-interactively (`npm run test:ci` or `ng test --no-watch --no-progress`), never in watch mode.

## Component tests (Vitest + Testing Library)
- Prefer queries that match how the user interacts: `getByRole` (with `{ name }`) → `getByLabelText` → `getByText` → `getByTestId` (last resort). Avoid selectors by utility CSS class or assertions on private internal state.
- Update inputs with `fixture.componentRef.setInput(...)` and wait for stability with `await fixture.whenStable()` (avoid relying on `fixture.detectChanges()`, which masks zoneless failures).
- Test the page through its route (`RouterTestingHarness` with `HttpTestingController`), not by instantiating the class: that is how URL state gets exercised.
- In a `<select>`, pass the option by role (`selectOptions(combobox, getByRole('option', { name }))`): the text Angular renders has whitespace that a string lookup does not ignore.
- Control time and dates with `vi.useFakeTimers()` + `vi.setSystemTime(...)` / `await vi.runAllTimersAsync()`, instead of `fakeAsync`.
- Every new component covers: happy path, empty state, error state and keyboard interaction (Tab/Enter/Space/Esc via `userEvent`).

## Accessibility (axe) and visual regression (Playwright)
- In `axe-core` tests, analyze every relevant interactive state (empty, error, modal/menu open), not just the initial load.
- `disableRules` and `exclude` in `AxeBuilder` are only allowed with a `// a11y-waiver: #<issue>` comment.
- Never run `--update-snapshots` (`-u`) nor widen `maxDiffPixels`/`threshold` to make a visual test pass; report the diff for a human to decide.

## Anti-reward-hacking
- Never remove or weaken existing assertions (`toBe(42)` swapped for `toBeTruthy()` or `toBeGreaterThan(0)`, `expect` moved inside an `if` or a `try/catch`, a case dropped from `it.each`). CI compares each spec with the base and rejects it; if the business rule really changed, explain it and leave the `assertions-approved` label to the human.
- New components, directives, pipes, adapters and `core/domain` functions have a spec next to them (`x.ts` and `x.spec.ts`): without it, CI rejects the change.
- Do not change the expected value to follow the code without a requirement that justifies it.
- Never leave `it.skip`, `{ skip: true }`, `ctx.skip()`, `xit`, `fit`, `fdescribe`, `.only` or mocks that just return the expected value without exercising the logic.
- Every new test must fail if the behavior under test is broken on purpose.
