## What and why (1–3 lines, imperative)
<!-- E.g.: "Move invoice filters to the URL, so a shared link opens already filtered." -->
Spec / Issue / ADR: #

## Where the reviewer should look
<!-- State, concurrency, security, accessibility, new dependencies. Risks and what was left out. -->

## What CI does not see
- [ ] One subject only; structural refactoring is in a separate PR from functional change
- [ ] I broke the code on purpose and the new test failed (how: ____)
- [ ] I read the `*.spec.ts` diff first: no expected value changed without a requirement that justifies it
- [ ] `pr-reviewer` findings resolved or justified above
- [ ] UI changed: I navigated with the keyboard only and attached before/after (or N/A)
- [ ] I touched a gate or visual baseline (`.claude/`, `.github/`, `scripts/`, configs, snapshots): reason above (or N/A)
