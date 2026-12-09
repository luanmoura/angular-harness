# Adopting the kit in a project

Steps that depend on people or on GitHub settings. The files are already installed by the kit; `npm run harness:doctor` says what is missing.

## 1. Get `verify` green
1. `npm install` and then `npm run format`, in a formatting-only commit.
2. Describe the project in `harness.config.json`, before generating any baseline. Without it, lint flags conventions that differ from the kit's as if they were violations:

   | Key | What to declare |
   |---|---|
   | `features` | Folders of `src/app/` that hold the features. Default: `features`. In an app that uses `pages/`, the layer rules only act once it is declared |
   | `tokens` | Names of the accepted CSS variables, without `--`: `color`, `space`, `radius` and `fontSize`. `sp-*` accepts `--sp-1`, `--sp-2`... `primitive` holds the ones no component may use |
   | `tokenFiles` | Files that define the tokens, where a raw color is allowed |
   | `rawColors` | `.ts` and `.html` files, or folders ending in `/`, where a color is data and not screen style, such as the color of an exported document |

   Each list replaces the kit's whole list. An unknown key or value is an error.
3. `npm run verify`. An existing app will have old violations:
   - **TypeScript first:** there is no baseline. If `strict` or another option is turned off in `tsconfig.json`, the installer keeps the project's choice and lists it as `CONFLICT`. An option that is absent gets turned on. If `noUncheckedIndexedAccess` brings too many errors, which also stop the tests and the build, write `false` in `tsconfig.json`: the installer respects it and the doctor reminds you. Decide before the lint baseline: ESLint uses the types, and changing `tsconfig.json` afterwards brings up violations the baseline does not cover. Turn on one option at a time, in their own PRs.
   - **Before the baseline, fix what is mechanical**, in its own commit: `npx stylelint --fix "src/**/*.{css,scss}"` fixes color notation, media query notation and quotes, which are usually most of the CSS violations. Review the diff: no behavior changes, but it is the whole app's CSS.
   - **ESLint and Stylelint:** `npm run lint:baseline` writes the current violations to `eslint-suppressions.json` and `stylelint-suppressions.json`, and only new ones fail from then on. Commit both. Growing them requires approval from `CODEOWNERS`.
     - When you fix an ESLint violation, run `npm run lint:prune`: while the baseline has leftovers, lint fails, so it only shrinks.
     - Stylelint does not fail on leftovers. When you fix a CSS violation, lower the count in the file; otherwise another violation of the same kind can come back in its place.
   - **Budgets:** the project's stay, and the difference shows up as `CONFLICT`. The doctor warns when the limit is above the Angular CLI default.
   - **Workflows:** an existing `ci.yml` also stays. Merge the kit's jobs by hand, without losing the project's deploy. `npm run test:hooks` checks every workflow: actions pinned by SHA, checkout without credentials, and `merge_group`.
   - **Architecture:** code that will not be migrated now goes to `src/app/legacy/`, where these rules do not apply.
4. Import the tokens in the global CSS (`@import url("./styles/tokens.css");`) and register `TelemetryErrorHandler` in `app.config.ts`, replacing `console.error` with the project's telemetry exporter.
5. Add the app's screens to `ROUTES`, in `e2e/a11y.spec.ts`.

## 2. Protect `main`
Without this step, no gate is required.
1. Replace `@frontend-leads` and `@design-qa` in `.github/CODEOWNERS` with real teams that have write access. GitHub silently ignores lines with teams that do not exist.
2. In *Settings → Rules → Rulesets*, create a rule for the default branch with:
   - required pull request, 1 approval and *Require review from Code Owners*;
   - required checks `CI` and `Asserções` (the assertions check keeps this name so existing rulesets still match it);
   - force push and deletion blocked;
   - an empty bypass list, administrators included.
3. Create the `assertions-approved` label. Whoever applies it declares that they read the change in the specs and that it is intentional. It releases everything the `Asserções` check listed in the PR, including new code without a spec next to it: read the whole list in the log before applying it.
   - It holds only for the commit it was applied to. After a push, another label or reopening the PR, remove it and apply it again. Leave it for last.
   - The PR author cannot apply it.
4. The agent runs with the credentials of whoever uses it. Do not leave a `gh` login with admin permission on the repository on that machine.

**Single-person repository:** GitHub does not let you approve your own PR, so requiring 1 approval blocks everything. Use 0 approvals, without *Require review from Code Owners*, keep the required checks and create the repository variable `ASSERTIONS_SELF_APPROVAL=true`. You lose the second person: changes to gate files then depend only on your own reading of the diff.

## 3. Sandbox on each person's machine
| Environment | What to do |
|---|---|
| macOS | The sandbox is native. Check Node, below |
| Linux, WSL2 | `sudo apt-get install bubblewrap socat`. Check Node, below |
| Dev Container | Open the folder in the container; it comes configured |
| Native Windows | There is no sandbox. Claude Code refuses to start in this project, on purpose |

The sandbox hides your home directory from commands. The default folders of nvm, fnm, Volta, asdf, mise and the Playwright browsers are open for reading. If your Node lives somewhere else in your home directory, `npm run harness:doctor` warns: add the folder to `sandbox.filesystem.allowRead` in `.claude/settings.local.json`. `~/.gitconfig` is also read, so Git knows who signs the commit: do not keep a token in it.

The sandbox covers shell commands. The Read and WebFetch tools follow Claude Code's permissions, and MCP servers and hooks run outside it. The details are in `docs/threat-model.md`.

The hooks rely on Claude Code 2.1.314 or newer; `npm run harness:doctor` checks the version on the PATH.

Anyone who still needs to use native Windows can create `.claude/settings.local.json` (outside Git) with `{ "sandbox": { "failIfUnavailable": false } }`. This removes the network barrier and the barrier on reading your home directory. Do not use it with third-party issues, pages or code.

## 4. Agent triggered by an issue (optional)
`.github/workflows/agent-task.yml` stays inert until you:
1. create the `agent` environment, with the `ANTHROPIC_API_KEY` secret and at least one required reviewer;
2. enable *Settings → Actions → General → Allow GitHub Actions to create and approve pull requests*;
3. create the `agent` label.

The agent may only change `src/`, `libs/`, `projects/`, `apps/` and `e2e/`; any other path gets the patch refused.

The agent returns a draft PR. CI runs when a person marks it *Ready for review*. If you will not use it, delete the file.

## 5. Data and owners
Set the owner in `docs/ai-data-policy.md` and review `docs/threat-model.md` with whoever handles security.

## Tested versions
Angular 22, TypeScript 6.0, Node 26 (CI uses 24), Vitest through `@angular/build`. Tool versions are pinned in `package.json`. On Angular 21 or earlier, `OnPush` and zoneless may not be the default and `@Service()` does not exist: adjust `.claude/rules/angular-components.md` before use.
