---
name: release
description: Prepares a release of the Angular app (full verification, SemVer version bump from Conventional Commits, CHANGELOG.md update and tag preparation). Only through the manual /release invocation.
disable-model-invocation: true
allowed-tools: Read Grep Glob Edit Write Bash(npm run verify) Bash(git status *) Bash(git log *) Bash(git diff *)
---

# Prepare Release

Current state:
- Branch and working tree: !`git status --short --branch || true`
- Last tag: !`git describe --tags --abbrev=0 2>/dev/null || echo "NO PREVIOUS TAG"`

## Procedure
1. **Preconditions:** confirm you are on the main branch (`main`) and that `git status --short` is completely clean. If not, STOP and tell the user.
2. **Full gate:** run `npm run verify` (including `build:prod` with budgets). Only continue with exit code `0`.
3. **SemVer from Conventional Commits:** inspect `git log <last-tag>..HEAD --oneline`:
   - `BREAKING CHANGE` or `!:` → **MAJOR** (includes removing/renaming a token or changing a Design System contract/contrast).
   - `feat:` → **MINOR**.
   - `fix:` → **PATCH**.
4. **Update artifacts:** propose the new version and the `CHANGELOG.md` entry (one line per PR, visible changes only). After the user approves, update `package.json` and `CHANGELOG.md`.
5. **Tag and publish:** do **NOT** create a tag or `git push` automatically; present the exact commands (`git commit`, `git tag v<version>`, `git push origin main --follow-tags`) and wait for the user's explicit confirmation. CI publishes; never publish from the local machine.
