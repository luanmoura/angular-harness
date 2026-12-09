# Data and Privacy Policy for Coding Agents

Owner: `<to define>` · Review: every 6 months · Last review: `2026-12-06`

> Golden rule: **if it entered the context window, it left the machine.**

## 1. Allowed accounts and channels
- Only the organization's corporate login (enforced in managed settings through `forceLoginMethod` and `forceLoginOrgUUID`).
- Personal accounts (Free/Pro/Max) are **not** allowed on proprietary code (consumer terms).
- Projects under regulatory/ZDR requirements use only the organization with ZDR enabled (keep in mind that ZDR does **not** cover MCP servers or third-party integrations).

## 2. Data classification
| Class | Examples | May it enter the context? |
|---|---|---|
| Public | Open source, public docs | Yes |
| Internal | Proprietary source code | Yes (commercial account) |
| Confidential | Sensitive business rules | Only with approval; **credentials/secrets: never** |
| Personal / Regulated (LGPD/GDPR) | CPF, customer e-mail, JWT, health/card data, real dumps | **No** — use only synthetic or redacted data |

## 3. Required controls
- `permissions.deny` (Read tool) and `guard-pretool.mjs` (shell) deny `.env*` (except `.env.example`), keys and keystores, `secrets/` and the user's credentials: SSH, clouds, Kubernetes, GitHub CLI, Docker, npm, Git and Claude Code. The list is in `.claude/settings.json`; another tool's credential has to be added there.
- `sandbox.enabled: true` with `denyRead: ["~/"]` and a minimal `network.allowedDomains`. It applies only to shell commands: Read, WebFetch and MCP have other controls (`docs/threat-model.md`).
- Reduced local retention: `cleanupPeriodDays: 14` in `.claude/settings.json`; encrypted disk; `~/.claude/projects/` treated as sensitive data.
- Secrets in the history fail CI (the `secrets` job, with gitleaks). A false positive goes into `.gitleaksignore`, reviewed by the owner.
- Fixtures, mocks and briefs: **synthetic data only**.

## 4. Leak response (if a secret or PII entered the context)
1. **Rotate and revoke** the secret immediately (deleting the commit does not invalidate what was already sent).
2. Delete the affected local transcript in `~/.claude/projects/` and notify Security / the DPO.
3. Confirm the account used, the retention/training policy, and whether anything was sent through `/feedback`.
4. Turn the failure into a technical control (`deny`, hook, sandbox or scanner) and add the test that proves it in `tests/hooks/`.
