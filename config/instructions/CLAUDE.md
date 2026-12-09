@AGENTS.md

## Claude Code
- Changes in critical areas (e.g. `src/app/billing/`, authentication, payments) start in Plan Mode (`/plan`).
- Personal preferences go in `CLAUDE.local.md` (gitignored). This file imports `@AGENTS.md` precisely so that a `CLAUDE.local.md` cannot hide `AGENTS.md`.
- Switch tasks with `/clear <name>` (use `/resume` to come back). After 2 failed fixes of the same error, `/rewind` or `/clear` with a better briefing.

## Where the rest is (loaded on demand: read only when it applies)
- Components, Signals, zoneless and RxJS: `.claude/rules/angular-components.md` (when touching any `.ts` in `src/app/` or `libs/`)
- UI, WCAG 2.2 AA and Design System: `.claude/rules/angular-ui.md` (when touching `.html`, `.css`, `.scss`, `libs/ui/`)
- Tests and anti-reward-hacking: `.claude/rules/angular-testing.md` (when touching `*.spec.ts`)
- Web security, NIST, CSP/CORS and LGPD/GDPR: `.claude/rules/angular-security.md` (when touching `auth/`, `core/`, `index.html`)
- Legacy code (Strangler Fig): `.claude/rules/legacy-brownfield.md` (when touching `src/app/legacy/**`)
- Untrusted data boundary: `.claude/rules/untrusted-data.md`
- Skills: `/angular-feature`, `/spec-and-adr`, `/deliver-feature` (manual), `/migrate-legacy-slice` (manual), `/harness-init` (manual), `/release` (manual)
- Read-only subagents: `pr-reviewer`, `a11y-auditor`, `codebase-scout`
- ADRs: `docs/adr/README.md` · Specs: `docs/specs/` · Runbook: `docs/runbooks/agent-recovery.md`
- Adoption, sandbox and branch protection: `docs/adoption.md` · Risks and controls: `docs/threat-model.md`

## Compact Instructions
When compacting (`/compact`), keep:
- The list of changed files and the reason for each change.
- Decisions the user approved or rejected, and the ADRs/specs consulted.
- The verification command (`npm run verify`) and the last result seen.
- Open errors, risks and pending next steps.

Drop: full output of old commands, logs already analyzed and finished exploratory searches.

<!-- Maintenance notes (Claude Code strips them from context):
- Review this file at each release with /context all and /doctor prompt-audit.
- Keep AGENTS.md + CLAUDE.md under ~150 lines in total.
- Any rule with zero exceptions belongs in .claude/hooks/, permissions.deny or CI, not in text. -->
