---
name: deliver-feature
description: Delivers an Angular feature end to end, following an approved spec and an approved plan, with implementation and tests, npm run verify and an isolated subagent review. Use only through the manual /deliver-feature invocation with the spec id.
argument-hint: "[spec-id, e.g. 001-export-csv]"
disable-model-invocation: true
allowed-tools: Read Grep Glob Edit Write Bash(npm run verify) Bash(npm run verify:fast) Bash(git status *) Bash(git diff *)
---

# Deliver the feature: $ARGUMENTS

Current repository state:
- Branch and changes: !`git status --short --branch || true`
- Existing specs: !`ls docs/specs`

> If the task is a clear bug (< ~20 lines) or a trivial visual tweak, this flow is too much: tell the user and propose a red regression test → fix → `npm run verify`.

## Exit gates (do not move to the next stage before meeting the previous one)

1. **Approved spec:** read `docs/specs/$ARGUMENTS*.md` and `docs/adr/README.md` (do not read the whole `docs/` folder). If there is no spec with `Status: approved`, STOP and use the `spec-and-adr` skill. List at most 5 ambiguities and wait for approval.
2. **Plan (<= 15 lines):** present the files to create/change, the state approach (URL / `data-access/` / UI / `computed()`), risks and planned tests. Wait for explicit approval before editing any file.
3. **Implementation + tests:** implement strictly according to the spec and the ADRs. Create at least one test per acceptance criterion (using queries by role/label, covering empty/error states and keyboard when there is UI). Do not weaken existing tests, do not use `it.skip`/`.only`, do not add npm dependencies and do not touch files outside the plan.
4. **Deterministic verify:** run `npm run verify`. If it fails, fix the root cause and run it again until exit code `0`. Keep the command and the last 15 lines of output as evidence. Do not call LLM reviewers while verify is red.
5. **Isolated review (at most 2 rounds):**
   - Call the `pr-reviewer` subagent with: *"Review this branch's changes against `main`, including uncommitted ones and new files, against `docs/specs/$ARGUMENTS*.md`. Changed files: <list from `git status --short --untracked-files=all`>."*
   - If it answers `NOTHING REVIEWED`, the review did not happen: fix the reason and call it again. It counts neither as a round nor as an approval.
   - If the feature changed templates or styles, also call the `a11y-auditor` subagent listing only the changed UI files.
   - Fix every valid `CRITICAL` and `IMPORTANT` item and run `npm run verify` again. After 2 rounds with open findings, stop and escalate to the human.
6. **Hand-off to the human:** summarize in up to 8 lines: what changed, decisions made, evidence from `npm run verify`, findings dismissed with their justification and how you checked keyboard/UI. If a durable architectural decision came up, draft an ADR. **Do not commit, push or open a PR without an explicit request.**
