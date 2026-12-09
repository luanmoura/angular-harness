# Runbook — Recovering from an Autonomous Agent Run

> Checkpoints (`/rewind`) cover **only** edits made by Claude Code's file tools; they do not track changes made only through Bash, edits by subagents or symlinks. **Git is still required.**

## Before delegating (prevention)
```bash
npm run agent:preflight   # checks for a clean tree, blocks main and creates the pre-agent-<timestamp> tag
```
For parallel work, use one worktree per independent task:
```bash
git worktree add ../wt-feature-x -b agent/feature-x
cd ../wt-feature-x && npm ci   # the worktree starts without node_modules
# when done:
git worktree remove ../wt-feature-x && git worktree prune
```
The hooks follow the session: with the agent in a worktree, the guard protects that worktree's files and Stop checks that worktree's code. Without `npm ci`, Stop blocks the session from ending and asks for the install.

## When something goes wrong (in order)
> The destructive commands below are for a person. The guard denies them to the agent on purpose.

1. **Stop without destroying evidence:** press `Ctrl+C` (`SIGINT`) in the local session or cancel the workflow in GitHub Actions.
2. **Freeze and measure before restoring:**
   ```bash
   git status --short --untracked-files=all
   git diff --stat
   git log --oneline pre-agent-<ts>..HEAD
   ```
3. **Pick the tool by where the damage came from:**
   - Edited by the main session's `Edit`/`Write` tools → `/rewind` (`Esc Esc`, *Restore code*).
   - Changed or deleted through `Bash`, or by a subagent → **Git**.
   - Already published on a shared branch → **never** `push --force`; use `git revert`.
4. **Restore code through Git:**
   ```bash
   # Restore only one directory:
   git restore --source=pre-agent-<ts> -- src/app/features/billing

   # Or take the whole branch back to the return point:
   git reset --hard pre-agent-<ts>

   # Clean new untracked files (ALWAYS dry-run -n first; NEVER -x in automation):
   git clean -n -d
   git clean -fd
   ```
5. **Recover a lost commit:**
   ```bash
   git reflog
   git branch rescue <sha>
   ```
6. **If a secret was exposed:** rotate the credential immediately (see `docs/ai-data-policy.md`).
7. **Close the loop:** record the cause in `docs/harness-log.md`, add the control (`deny`, a hook in `.claude/hooks/`, a lower limit or `CODEOWNERS`) and write the test that proves the control in `tests/hooks/` or `tests/scripts/`.
