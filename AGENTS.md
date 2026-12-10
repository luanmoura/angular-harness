# AGENTS.md

This repository is the kit, not an Angular app. It installs rules, hooks, configs and CI into Angular 22 apps. The instructions the apps receive are in `config/instructions/`.

## Commands
- Quick check (hooks, scripts, installer and evals): `npm run verify:fast`
- Full check, required before finishing: `npm run verify` (the quick one plus the doctor)
- A single suite: `node --test tests/hooks/guard-shell.test.mjs`
- Real tools against the reference app: `node --test kit/e2e/gates.test.mjs` and `node evals/run.mjs --validate`. **They install npm packages: only with approval.**
- `node evals/run.mjs --yes` **spends credits**: only with approval.

## What goes to the projects
| Here | In the project |
|---|---|
| `.claude/`, `.mcp.json`, `.github/`, `.husky/`, `.devcontainer/`, `docs/`, `e2e/`, `scripts/`, `tests/` | Same position, except `.github/workflows/` and `docs/harness-log.md` |
| `config/` | The position of each item is in `TEMPLATES`, in `kit/install.mjs` |
| `AGENTS.md`, `CLAUDE.md`, `package.json`, `README.md`, `README.pt-BR.md`, `kit/`, `fixtures/`, `evals/` | Do not go |

- Write what is distributed from the app's point of view: `docs/` and `.claude/` do not cite `kit/` as if it existed there, and the commands are the ones in `config/package.scripts.json`.
- The `tests/` suites also run inside the projects. What depends on `kit/`, `config/` or `fixtures/` goes in `kit/tests/`.
- Everything in the kit is written in English.

## Constraints
- **This repository's hooks apply to your session.** A half-done edit in `.claude/hooks/` makes the guard fail closed and blocks everything, including the fix. Work in a clone in the temp folder, test there and bring the finished commit over with `git fetch` and `git merge --ff-only`.
- **Only native Node modules** in hooks, scripts, installer and suites. The root has no npm dependencies.
- **The installer never overwrites what belongs to the project.** A change to `kit/install.mjs` requires a test in `kit/tests/upgrade.test.mjs`.
- **Windows, Linux and macOS:** test paths with `\` and `/`, and `.mjs` without relying on a shell.

## Flow
- Every change to a rule, hook, script or config starts with the red test that proves the gap. Also include the legitimate case that must keep passing: false blocks make people turn the guard off.
- A gap found becomes a line in `docs/harness-log.md`, with the test that proves the guard.
- Changed a risk or the limit of a control: update `docs/threat-model.md`. Durable decision: an ADR in `docs/adr/`.
- Changed something that goes to the projects: bump `kit/VERSION` (SemVer).
- Do not weaken a test or a guard to make the check pass. If a hook denies an action, explain to the human what is needed and why.
