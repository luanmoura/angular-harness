---
name: spec-and-adr
description: Creates a 1-page spec with executable acceptance criteria and, when there is a durable architectural decision, a Nygard-style ADR. Use when the feature is ambiguous, has edge cases or changes an architecture, state, contract or library pattern. Do not use for a clear bug, a visual tweak or a mechanical refactor.
when_to_use: Requests such as "specify", "write the spec", "plan the feature", "document the decision", "create an ADR", or features with business rules, volume limits, security or API contracts.
argument-hint: "[description of the feature or decision]"
---

# Spec and ADR for: $ARGUMENTS

## 1. Triage (answer before creating files)
- A reproducible bug with a known cause (< ~20 lines), a visual/copy tweak or a mechanical refactor?
  → **Do not create a spec.** Say so, propose a red regression test → fix → `npm run verify` and stop.
- A small, obvious feature (e.g. a new simple form field)?
  → Write a 5-line mini-spec right in the chat; do not create a file.
- An ambiguous feature, with business rules, edge cases or risk? → **1-page spec.**
- A decision that is hard to reverse (state, library, transport, folder structure, contract)? → **ADR** (on top of the spec, if there is a feature).

## 2. Minimal context
Read `docs/adr/README.md` and only the directly related files. Do not read the whole `docs/` folder.

## 3. Quick interview
Ask up to **5 multiple-choice questions**, only about what the code does not answer:
- The owner of each piece of state (URL, server state, UI state) and the behavior on F5/link.
- Volume, performance, pagination or concurrency limits.
- Security, permissions, PII and formats/encoding (e.g. UTC ISO-8601 dates).
- Accessibility/keyboard and what is explicitly **out of scope**.

Wait for the answers before writing the documents.

## 4. Write the artifacts
- **Spec (`docs/specs/NNN-slug.md`, next free number, <= 1 page):** use `docs/specs/TEMPLATE.md`. Each acceptance criterion needs an associated command or verifiable test.
- **ADR (`docs/adr/NNNN-slug.md`, Nygard format, 1–2 pages):** use `docs/adr/0001-template.md`. Include discarded alternatives, **required negative consequences** and a trigger for reopening. Update `docs/adr/README.md` (1 line per ADR). Never rewrite an accepted ADR.

## 5. Stop
List any remaining ambiguities and ask for explicit approval (`Status: approved` / `accepted`). **Do not implement code at this stage.**
