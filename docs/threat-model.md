# Threat Model: coding agents

## The dangerous combination
An agent can only leak data if it has all three things at once (*lethal trifecta*, Simon Willison):
1. **Private data:** code, `.env`, keys, the user's credentials (`~/.ssh`, `~/.aws`), personal data.
2. **Untrusted content:** issues, PRs from forks, logs, web pages, MCP server responses, dependencies.
3. **A way out:** network, `git push`, comments, public artifacts.

Text in `AGENTS.md` or in the rules lowers the chance that the agent obeys a planted instruction, but does not remove it. The defense is to cut at least one of the three in the infrastructure. The role of each layer is in `docs/adr/0003-enforcement-layers.md`.

## What the sandbox covers
`sandbox` in `.claude/settings.json` isolates **shell commands and their subprocesses**. Everything else goes through another control:

| Path | Control | Limit |
|---|---|---|
| Shell command | `sandbox.filesystem` and `sandbox.network` | Does not exist on native Windows |
| Read tool | `permissions.deny`; outside the project, Claude Code asks for confirmation | `denyRead` does not apply to it: the `deny` list has to name each credential |
| WebFetch tool | Confirmation per domain | `allowedDomains` does not apply to it: an approved domain is a way for data to leave |
| MCP servers | Version pinned in `.mcp.json`, `CODEOWNERS`; the guard checks each call | They run outside the sandbox, with the user's permissions. The guard classifies by tool name and by the paths in the arguments: a tool with an opaque name follows only Claude Code's permissions |
| Hooks | `CODEOWNERS` | They run outside the sandbox, with the user's permissions |
| Dev Container | The container isolates the machine's disk | It has no egress firewall of its own: the network depends on the inner sandbox |

## Controls

| Threat (OWASP LLM 2025) | Control that blocks it | Early warning | Proof |
|---|---|---|---|
| **LLM01 Indirect prompt injection** | Shell commands only reach the npm registry (`sandbox.network`); in CI, whoever reads the issue has no write token and no access to the npm registry | `.claude/rules/untrusted-data.md` | `tests/scripts/workflows.test.mjs` |
| **LLM02 Secret leakage** | `permissions.deny` for the Read tool and `sandbox.filesystem.denyRead: ["~/"]` for the shell; gitleaks on the history, in CI | `.claude/hooks/guard-pretool.mjs` | `tests/hooks/guard-shell.test.mjs`, `tests/hooks/guard-mcp.test.mjs` |
| **LLM03 Supply chain** | Actions pinned by SHA, exact versions, lockfile with `npm ci`, `npm audit` in CI | The guard asks for confirmation to install a package and for `npx` of a package that is not the project's | `tests/scripts/workflows.test.mjs` |
| **LLM05 Insecure output (XSS)** | ESLint fails `bypassSecurityTrust*` and `[innerHTML]` | `lint-file.mjs` on each edit | Kit probes against the real ESLint |
| **LLM06 Excessive agency** | Required PR, `CODEOWNERS` on gate files, subagents without write access | The guard denies force push, `--no-verify`, editing protected files and approving your own PR; it asks for confirmation for writes through `gh` or an MCP server, and for writes outside the project | `tests/hooks/guard-files.test.mjs`, `tests/hooks/guard-mcp.test.mjs`, `tests/hooks/readonly-git.test.mjs` |
| **LLM10 Unbounded consumption** | `--max-budget-usd`, `timeout-minutes` and `concurrency` in CI | `maxTurns` in the subagents; the Stop hook gives up on a repeated error | `tests/hooks/stop-verify.test.mjs` |
| **Reward hacking** | `scripts/check-assertions-diff.mjs`, run from the PR base, fails a weakened assertion and new code without a spec; the label that releases it holds for one commit and cannot come from the author | The guard asks for confirmation when an edit weakens a spec | `tests/hooks/spec-analysis.test.mjs`, `tests/scripts/check-assertions-diff.test.mjs`, `tests/scripts/workflows.test.mjs` |

## Agent triggered by an issue
`.github/workflows/agent-task.yml` is the highest-risk point: third-party text becomes an instruction for a process that runs code.

| | `agent` job | `publish` job |
|---|---|---|
| Reads the issue | Yes, frozen at the moment of the label | No |
| Runs repository and agent code | Yes | No |
| API key | Yes, removed from the subprocesses' environment | No |
| Writes to GitHub | No | Yes |
| Output | A patch | Draft PR, after `scripts/check-agent-patch.mjs` |

The validator accepts only `src/`, `libs/`, `projects/`, `apps/` and `e2e/`, with no hidden files, and inside those it refuses protected paths, symlinks, executables and patches too large to review. It is a list of what is allowed: an unknown file at the root may be run by some tool.

The patch is generated after the agent and outside the sandbox, on the same runner. Git there does not read the `.git/config` the agent may have changed: it uses the copy of `.git` made before the agent, with no global or system config, with `core.fsmonitor` off and diff without an external driver or `textconv`. A `.gitattributes` that asks for a filter finds no definition and runs nothing.

## Accepted risks
- **Native Windows:** no sandbox, only hook and CI. Do not process untrusted content there (`docs/adoption.md`).
- **Writes inside the project:** the sandbox allows them, and a script run by the agent can change a gate without going through the guard. What blocks it is `CODEOWNERS` at review.
- **`harness.config.json` loosens gates:** it is where the project says which tokens and which files with raw colors are accepted. The reader refuses a bare wildcard and releasing all of `src/`, the guard asks for confirmation to edit it, and `CODEOWNERS` covers the file. A list that is too long still depends on review.
- **Leftovers in the Stylelint baseline:** it does not fail a count higher than the real one. A fixed violation can come back in the same file until someone lowers the number.
- **Agent with the user's `gh`:** to GitHub, what it does is the user's action. The guard denies the known cases, but a script can call the API. The barrier is that the label cannot come from the PR author, and the `ASSERTIONS_SELF_APPROVAL` variable gives that up.
- **npm registry open on the local machine:** developers need to install packages, and `npm publish` or a package name can carry data. The guard asks for confirmation to install and to publish, but a script run by the agent does not go through it. In CI, the registry is blocked for the agent.
- **`~/.gitconfig` readable in the sandbox:** Git needs the author's name and e-mail. A token stored there is within reach of the agent's commands: use a credential manager.
- **The shell guard is text analysis:** a program that builds the path at run time is not seen. That is what the sandbox and CI are for.
- **A spec that exists and proves nothing:** CI requires the file next to new code, not its quality. Mutation testing covers only `core/domain`.
- **Compensation in the same spec:** the comparison is per file. A new, strong assertion makes up for a weakened one next to it.
- **Expected value changed in a test:** `toBe(10)` becoming `toBe(11)` can be a fix or cheating. No gate decides; it is up to `pr-reviewer` and the person who reads the specs first.
- **The API key in the `agent` job:** the agent process holds it by necessity. Use a dedicated key with a low spending limit.
- **A plausible, wrong PR:** human review is still required.
