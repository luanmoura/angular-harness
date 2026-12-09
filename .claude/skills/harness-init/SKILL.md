---
name: harness-init
description: Diagnoses the harness installation in this Angular project (hooks enabled, sandbox, configs, references, pending adoption steps) and proposes fixes. Only through the manual /harness-init invocation.
disable-model-invocation: true
allowed-tools: Read Grep Glob Bash(npm run harness:doctor) Bash(npm run verify) Bash(npm run verify:fast) Bash(git status *)
---

# Validate the harness

Repository state:
- Branch and changes: !`git status --short --branch || true`

## 1. Diagnosis
1. Run `npm run harness:doctor`. It also runs the `tests/` suites.
2. If the script does not exist, the kit was not fully installed. Stop and ask the human to run `node kit/install.mjs <project-folder>` from the kit's folder.
3. Run `npm run verify` and keep the exit code and the last 10 lines.

## 2. Report and plan
Do not edit files or install packages in this skill. Present:
- a table with each `FAIL` and `WARN`, the concrete risk and the fix;
- the pending items only a person can resolve, with the matching section of `docs/adoption.md` (branch protection, `CODEOWNERS`, sandbox, data policy owner);
- a plan of up to 12 lines for the rest, and ask for approval.

Never propose turning off a guard to make the diagnosis pass.

## 3. Human check
Remind them that `/context all`, in the Claude Code terminal, shows what enters the context of every session. Only `AGENTS.md`, `CLAUDE.md` and the `untrusted-data.md` rule should appear.
