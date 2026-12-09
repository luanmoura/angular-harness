# 0003. Control layers: a warning in the agent, a barrier in the sandbox and in CI

Status: accepted
Date: 2026-12-06

## Context
The agent edits files and runs commands in the same repository that holds the rules that limit it. A `PreToolUse` hook sees the text of a command, not what it will do: `node script.mjs`, a test or a `package.json` script can write to any file without the path showing up on the command line. A list of forbidden patterns, however good, will always have a way around it.

At the same time, without immediate feedback the agent only finds out about the violation in CI, and spends the whole session on the wrong path.

## Decision
We will give each layer a different role and will not ask more of it than that:

| Layer | Role | Can the agent get around it? |
|---|---|---|
| `AGENTS.md`, rules and skills | Explain what to do | Yes: it is text |
| `.claude/hooks/` | Warn early and stop the honest mistake | Yes, with effort: it only sees the command's text |
| `permissions` and `sandbox` in `.claude/settings.json` | Block reading secrets, writing outside the project and the network | Shell commands: no, when the sandbox is active (Linux, macOS, WSL2). Read and WebFetch: only `permissions` applies |
| CI, `CODEOWNERS` and branch protection | Block entry into `main` | Not on its own: it runs outside the agent's machine, and changing a gate requires the owner's approval |

- Every rule that matters has to exist in the last layer. The hook is its fast copy and uses the same code (`.claude/hooks/lib/`), so the two never disagree.
- The script that compares assertions comes from the PR base. The rest of CI does not: on `pull_request`, the workflow YAML, `package.json` and the configs are the PR's own, and a PR that loosens them runs loosened. What blocks that is `CODEOWNERS` with required review. We will not use `pull_request_target` to get around it: it would give secrets and a write token to the PR's code.
- The guard denies when it cannot interpret a command or when it fails itself.
- Files that define gates ask for human confirmation instead of being denied: changing them is sometimes legitimate.
- We will not try to analyze what a script does before running it: the result would be expensive and still incomplete.
- Revisit if Claude Code starts offering a sandbox on native Windows or a per-path write control that also applies to subprocesses.

## Consequences
- **Positive:** a way around the hook does not compromise `main`; a false positive in the hook costs a confirmation, not a delivery.
- **Negative:** on native Windows only the hook and CI remain, so untrusted content requires WSL2 or a Dev Container. Without active branch protection, the last layer does not exist. In the Dev Container the inner sandbox runs in the weaker mode (`enableWeakerNestedSandbox`), because the container itself is the boundary.
- **Neutral / to watch:** each escape becomes a line in `docs/harness-log.md` with the layer that caught it.
