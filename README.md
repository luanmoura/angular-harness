<div align="center">

# Angular Harness

**Rules, guardrails and proofs for working with Claude Code on Angular 22 apps.**

The agent gets lean context, is warned early when it goes wrong,<br>
and cannot land on `main` anything the gates reject.

[![Angular 22](https://img.shields.io/badge/Angular-22-DD0031?logo=angular&logoColor=white)](https://angular.dev)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-5FA04E?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Claude Code](https://img.shields.io/badge/Claude_Code-ready-D97757?logo=claude&logoColor=white)](https://claude.com/claude-code)
[![Zero dependencies](https://img.shields.io/badge/kit_dependencies-0-blue)](package.json)

**English** · [Português](README.pt-BR.md)

</div>

---

## Contents
- [Why](#why)
- [Quick start](#quick-start)
- [Updating](#updating)
- [What's in the kit](#whats-in-the-kit)
- [For AI agents](#for-ai-agents)
- [Windows](#windows)
- [Developing the kit](#developing-the-kit)
- [Known limits](#known-limits)
- [Author](#author)

## Why
Coding agents are fast, but they drift: they read too much, skip tests, weaken assertions and touch files they shouldn't. Angular Harness turns your team's conventions into layers the agent cannot talk its way past:

- **Lean context.** About 70 lines load in every session; the rest loads only when the agent touches a matching file.
- **Early feedback.** Hooks deny secrets, force pushes and edits to protected files (also through the shell and MCP servers), lint every edit and refuse to stop with a failing test.
- **Real gates.** Typed ESLint with architecture rules, strict `ngc`, Vitest, budgets, mutation testing, Playwright with axe, Lighthouse and gitleaks, locally and in CI.
- **Safe upgrades.** The installer never overwrites your files; it tracks what it delivered and shows conflicts for you to merge.

## Quick start
**Requirements:** Node.js 24+, Git, an Angular 22 workspace (`package.json`, `angular.json` and `tsconfig.json` at its root) on a clean commit.

```bash
git clone https://github.com/luanmoura/angular-harness.git
cd angular-harness

node kit/install.mjs ../my-app           # dry run: prints the plan, writes nothing
node kit/install.mjs ../my-app --apply   # applies it
```

The kit itself has no npm dependencies, so there is nothing to install before running it. Then, inside your app:

```bash
npm install
npx prettier --write src     # one formatting-only commit
npm run verify
npm run harness:doctor       # tells you what is still missing
```

Finish with the human steps in [docs/adoption.md](docs/adoption.md) (`harness.config.json`, lint baselines, branch protection).

> [!IMPORTANT]
> Without branch protection and a `CODEOWNERS` file with real teams, the gates are only advice.

## Updating
Pull the new kit version and run the same two commands. What the kit delivered is recorded in `.claude/harness-manifest.json` (commit it), and a three-way comparison decides each file:

| File state | Result |
|---|---|
| Untouched by the project | `ATUALIZAR` (updated) |
| Customized by the project, unchanged in the kit | `MANTIDO` (kept) |
| Changed on both sides | `CONFLITO`: merge by hand, then record it with `--apply --accept-conflicts` |

Installer exit codes: `0` ok, `2` ok with conflicts to resolve, `1` error.

## What's in the kit
| Layer | Where | What it does |
|---|---|---|
| Context | `config/instructions/`, `.claude/rules/`, `.claude/skills/` | ~70 fixed lines; the rest loads by file path |
| Early warning | `.claude/hooks/`, `.claude/agents/` | Blocks secrets, force pushes and protected edits; lints on edit; won't stop on red tests; read-only reviewers |
| Isolation | `.claude/settings.json`, `.devcontainer/` | Disk and network sandbox, minimal permissions |
| Local gates | `config/`, `scripts/`, `.husky/` | Prettier, typed ESLint with architecture rules, token Stylelint, strict `ngc`, Vitest, budgets, Stryker |
| Server gates | `config/github/workflows/`, `.github/CODEOWNERS` | `verify`, mutation, Playwright + axe, Lighthouse, gitleaks, assertion diff against base, spec required for new code |
| Governance | `docs/` | ADRs, threat model, AI data policy, runbook and escape log |

Why each layer exists, and why a hook is not a security boundary: [ADR 0003](docs/adr/0003-enforcement-layers.md). Risks and limits: [threat model](docs/threat-model.md).

## For AI agents
If you are a coding agent asked to set this up, follow this order and stop at the first failure:

1. **Identify the role of this checkout.** This repository is the *kit*, not an Angular app. To work **on the kit**, read [AGENTS.md](AGENTS.md) first: it has the commands, constraints and workflow. To **install** it into an app, keep going.
2. **Confirm the target** is the root of an Angular workspace with a clean `git status`.
3. **Dry run** `node kit/install.mjs <app>` and show the plan to the human before `--apply`.
4. **Apply**, then in the app run `npm install` and `npm run verify`. Report every `CONFLITO` line; never resolve one by overwriting the project's version.
5. **Hand off** the steps that need a person ([docs/adoption.md](docs/adoption.md)): branch protection, `CODEOWNERS`, sandbox and the data-policy owner. Never turn off a guardrail to make a check pass.

Inside an installed app, the agent's instructions are the app's `AGENTS.md` and `CLAUDE.md` (from [config/instructions/](config/instructions/)), and `/harness-init` diagnoses the installation.

> [!NOTE]
> `npm install`, `node kit/e2e/gates.test.mjs` and `node evals/run.mjs --yes` download packages or spend API credits. Ask the human first.

## Windows
Claude Code has no sandbox on native Windows, and this project requires one (`failIfUnavailable: true`): **the session refuses to start**. Use WSL2 or the Dev Container. The alternative, with its risks, is in [docs/adoption.md](docs/adoption.md), section 3.

## Developing the kit
| Command | What it proves |
|---|---|
| `npm run verify` | Hooks, scripts, workflows, installer, evals and doctor, without installing anything. Required before finishing |
| `npm run verify:fast` | The same, without the doctor |
| `node --test kit/e2e/gates.test.mjs` | The app in `fixtures/app` passes `verify`, and every promised violation is caught by the real tools. Installs packages in a temp folder |
| `node evals/run.mjs --validate` | Each eval task fails at the start for the declared reason and has a solution. Does not call the model |
| `node evals/run.mjs --trials 5 --model <model> --yes` | Agent success rate, reliability and cost with this harness. **Spends credits**; without `--yes` it only prints the ceiling |
| `node evals/run.mjs --arm control --trials 5 --model <model> --yes` | The same, without instructions, rules, skills, subagents or hooks. **Spends credits** |
| `node evals/compare.mjs <control.json> <harness.json>` | Whether the gap between the two arms beats chance |

`HARNESS_WORKSPACE=<dir>` reuses `node_modules` across runs of the reference app and the evals.

**Workflow:** every change to a rule, hook or config starts with a failing probe in `kit/e2e/gates.test.mjs` or `tests/`, and every hole found becomes a line in [docs/harness-log.md](docs/harness-log.md). When releasing to projects, bump `kit/VERSION` (SemVer). The repository's hooks apply to your own session, so edit `.claude/hooks/` in a clone; details in [AGENTS.md](AGENTS.md).

<details>
<summary><b>What ships to projects</b></summary>

| Here | In the app |
|---|---|
| `.claude/`, `.mcp.json`, `.github/`, `.husky/`, `.devcontainer/`, `docs/`, `e2e/`, `scripts/`, `tests/` | Same place, except `.github/workflows/` and `docs/harness-log.md` |
| `config/` | Each item goes where `TEMPLATES` in `kit/install.mjs` says |
| `AGENTS.md`, `CLAUDE.md`, `package.json`, `README*.md`, `kit/`, `fixtures/`, `evals/` | Not shipped |

</details>

## Known limits
- No eval results are committed in `evals/summaries` yet: the harness's gain over the bare agent has not been measured.
- The 5 eval tasks catch kit regressions, but don't tell you how the agent does on your code. For that, write tasks from real PRs in your project.
- axe finds only part of the WCAG issues. Keyboard and screen-reader checks still need a person.
- No gate tells a fixed expected value from a cheated one, and the assertion diff is per file: a new assertion can offset a weakened one in the same spec. Read the specs first.

## Author
Made by **Luan Moura**.

[![Website](https://img.shields.io/badge/luanmoura.dev-000000?logo=googlechrome&logoColor=white)](https://luanmoura.dev)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-luandemoura-0A66C2)](https://www.linkedin.com/in/luandemoura/)
[![GitHub](https://img.shields.io/badge/GitHub-luanmoura-181717?logo=github&logoColor=white)](https://github.com/luanmoura)
