# Brief: <short title>

## 1. Goal (observable result)
<When this is done, the user or developer can ___.>

## 2. Context (what the code does not show)
- Why now / impact / reproduced symptom:
- Decisions already made: `@docs/adr/0002-state-boundaries.md` · `@docs/specs/NNN-slug.md`

## 3. Read first
- `@src/app/features/.../reference.ts` (house pattern to follow)
- `@src/app/features/.../target.ts`

## 4. Constraints
- Do not touch: `<files/areas>`
- No new npm dependencies; no refactoring outside the scope.
- Stop and ask if: `<condition that shows a wrong assumption>`

## 5. Verification (acceptance criteria)
- [ ] `<red test before the fix, or command>` -> `<expected result>`
- [ ] `npm run verify` with exit code `0`

## 6. Expected output
A summary of up to 8 lines with: changed files, decisions, the last lines of `npm run verify` and any open questions.
