---
name: angular-feature
description: Creates a complete Angular feature (data-access with httpResource and a DTO-to-domain adapter, ui components with input/output only, a page with state in the URL, a lazy route and specs by role). Use when creating a new screen, page, feature or route in src/app/features/.
argument-hint: "[feature-name-in-kebab-case]"
---

# Create Angular feature: $ARGUMENTS

## Before creating files
1. Confirm that `src/app/features/$ARGUMENTS/` does not exist. If it does, stop and ask whether to extend it.
2. Read an existing feature in `src/app/features/`, if there is one, and `docs/adr/README.md`. The project's pattern wins over this text.
3. Read [naming.md](naming.md): tree, names and boundaries.

## Steps
1. **`data-access/`**
   - `*.model.ts`: domain types and functions that turn a query param into a valid value or `undefined`.
   - `*.adapter.ts`: pure DTO → domain function. Dates in UTC ISO-8601; an unknown value throws, it does not become a silent default.
   - `*.api.ts`: a class with `@Service()` that returns `httpResource()` with `parse` calling the adapter. For writes, `HttpClient`.
2. **`ui/`**
   - `input()`, `output()` and `computed()`; no services.
   - `@if`, `@for` with `track` by id and `@empty`; `<button type="button">`, `<table>`, `<dialog>`.
   - Only semantic tokens in CSS.
3. **Page**
   - Filter, sort, page and tab arrive through `input()` with `transform`, via `withComponentInputBinding()`. A query param is user input: validate it.
   - Write only through `router.navigate([], { queryParams, queryParamsHandling: 'merge' })`; `null` removes the parameter.
   - Cover loading (`role="status"`), empty and error (`role="alert"`, with a retry action).
4. **Lazy route:** export the routes in `$ARGUMENTS.routes.ts` and register them with `loadChildren` in `src/app/app.routes.ts`. Add the path to `ROUTES` in `e2e/a11y.spec.ts`.
5. **Tests**
   - Adapter: normal case, edge case and unknown value.
   - `ui/`: by role and accessible name, with at least one keyboard-only interaction.
   - Page: through the route, with `RouterTestingHarness` and `HttpTestingController`. Check reading from the URL, writing to it, an invalid parameter and the API error.
6. **Verification:** `npm run verify` until exit code `0`.

## Expected output
Files created and changed, and the last 10 lines of `npm run verify`.
