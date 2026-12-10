# Angular Harness

Rules, guards and proofs for working with Claude Code in an Angular 22 project: the agent gets lean context, hears early when it goes wrong and cannot take to `main` what the gates reject.

## Install in a project
From the kit folder, with the project on a clean commit:
```bash
node kit/install.mjs ../my-app            # shows the plan, writes nothing
node kit/install.mjs ../my-app --apply    # applies it
```
The installer never overwrites your files. What differs is kept and listed as `CONFLICT`, for you to merge. Then, in the project:
```bash
npm install
npx prettier --write src
npm run verify
npm run harness:doctor
```
To upgrade, run the same commands from the new kit version. What the kit delivered is recorded in `.claude/harness-manifest.json` (commit it):

| State of the file | Result |
|---|---|
| The project did not touch it | `UPDATE` |
| The project customized it, and the kit did not change | `KEPT` |
| Changed on both sides | `CONFLICT`: merge by hand and record it with `--apply --accept-conflicts` |

Next, follow the steps in [docs/adoption.md](docs/adoption.md). **Without branch protection and a `CODEOWNERS` with real teams, the gates are only advice.**

## Windows
Claude Code has no sandbox on native Windows, and this project requires the sandbox (`failIfUnavailable: true`): **the session refuses to start**. Use WSL2 or the Dev Container. The alternative, with its risks, is in [docs/adoption.md](docs/adoption.md), section 3.

## What the kit ships
| Layer | Where | What it does |
|---|---|---|
| Context | `config/instructions/`, `.claude/rules/`, `.claude/skills/` | About 70 fixed lines; the rest loads based on the file touched |
| Immediate warning | `.claude/hooks/`, `.claude/agents/` | Denies secrets, force pushes and edits to protected files, also through the shell and MCP servers; runs the linter on each edit; does not finish with a red test; reviewers without write access |
| Isolation | `.claude/settings.json`, `.devcontainer/` | Disk and network sandbox, minimal permissions |
| Local gates | `config/`, `scripts/`, `.husky/` | Prettier, typed ESLint with architecture rules, token Stylelint, strict `ngc`, Vitest, budgets, Stryker |
| Server gates | `config/github/workflows/`, `.github/CODEOWNERS` | `verify`, mutation, Playwright with axe, Lighthouse, gitleaks, assertion comparison against the base and a required spec for new code |
| Governance | `docs/` | ADRs, threat model, data policy, runbook and escape log |

The role of each layer, and why the hook is not a security boundary, is in [ADR 0003](docs/adr/0003-enforcement-layers.md).

## Developing the kit
| Command | What it proves |
|---|---|
| `npm run verify` | Hooks, scripts, workflows, installer, evals and doctor, without installing anything |
| `npm run verify:fast` | The same, without the doctor |
| `node --test kit/e2e/gates.test.mjs` | The `fixtures/app` app passes `verify`, and every promised violation is stopped by the real tools. Installs packages in a temporary folder |
| `node evals/run.mjs --validate` | Each eval task fails at the start, for the declared reason, and has a solution. Does not call the model |
| `node evals/run.mjs --trials 5 --model <model> --yes` | Pass rate, reliability and cost of the agent with this harness. **Spends credits**; without `--yes`, only shows the ceiling |
| `node evals/run.mjs --arm control --trials 5 --model <model> --yes` | The same, without instructions, rules, skills, subagents and hooks. **Spends credits** |
| `node evals/compare.mjs <control.json> <harness.json>` | Whether the difference between the two arms is larger than chance |

`HARNESS_WORKSPACE=<folder>` reuses `node_modules` across runs of the reference app and the evals.

`kit/`, `fixtures/`, `evals/` and the root `AGENTS.md`, `CLAUDE.md` and `package.json` do not go to the project. From `config/`, each item goes to the position set in `kit/install.mjs`. The working rules for this repository, such as editing the hooks in a clone, are in [AGENTS.md](AGENTS.md).

A change to a rule, hook or config starts with the failing probe, in `kit/e2e/gates.test.mjs` or `tests/`. When you publish a version for the projects, bump `kit/VERSION`.

## Limits
- There is no committed eval result in `evals/summaries` yet: the harness gain over the bare agent has not been measured.
- The 5 eval tasks catch kit regressions, but they do not say how the agent does on your code. For that, write tasks from real PRs of your project.
- axe finds only part of the WCAG problems. Keyboard and screen reader still need a person.
- No gate tells a corrected expected value from a cheated one, and the assertion comparison is per file: a new assertion offsets a weakened one in the same spec. Read the specs first.
