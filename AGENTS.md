# Repository Guidelines

## Communication
- Use Traditional Chinese when replying to the user.

## Project Overview
- VS Code extension for visual Arduino/MicroPython programming with Google Blockly.
- Generates Arduino C++ through PlatformIO and MicroPython through `mpremote` for CyberBrick.
- Supports 15 locales; validate localization changes before shipping.
- Runtime/tooling baseline: TypeScript 6.0.3, Blockly 13.5.1, `@blockly/theme-modern` 13.5.1, VS Code `^1.126.0`, Node.js 24.20.0 for the default contributor toolchain (minimum supported: 22.16.0).
- Two PlatformIO Core sources, neither an `extensionDependencies` entry: a provider extension (`platformio.platformio-ide`, or `pioarduino.pioarduino-ide` on Open VSX) and the extension's own managed runtime (Singular Core, which also carries `mpremote`). Arduino tries the provider first and falls back to the managed runtime; CyberBrick does the reverse (`src/services/coreEnvironmentManager.ts`).

## Project Structure
- `src/`: TypeScript extension source, services, project-Skill management, and webview orchestration.
- `src/test/`: Mocha/Sinon tests, including suite and integration coverage.
- `media/`: Webview HTML/CSS/JS, Blockly blocks/generators, toolbox, and `media/locales/`.
- `resources/project-skills/`: packaged English project Skill, workspace schema, and runtime-derived block contract.
- `scripts/`: build, Skill-contract, and i18n utilities.
- `specs/`: Spec Kit feature specs with `spec.md`, `plan.md`, and `tasks.md`.
- `docs/`: project documentation and testing coverage notes.
- `dist/`, `out/`, and `coverage/`: generated outputs.

## Skill Routing
Load the matching contributor skill before acting; several can apply to one task. If a skill cannot be loaded by name, read `.github/skills/<name>/SKILL.md` directly. `npm run check:skills` fails when a contributor skill is missing from this table.

| When | Skill |
| --- | --- |
| Starting any repository write task (bug fix, feature, UI, docs, skills, CI), opening a PR, merging, or finishing a task | `maintain-singular-blockly` (put its stage checkpoints on the task checklist; end with its experience check) |
| Changing WebView HTML, CSS, JavaScript, or CSP under `media/` or `src/webview` | `modern-web-guidance` |
| Verifying a branch or PR in a cloud or headless container, including screenshots, drag tests, or README GIFs | `cloud-local-verification` |
| Touching locales, `package.nls*`, sample titles, or translation strings | `i18n-maintenance` |
| Editing or reviewing code that handles external input, commands, WebView messages, file paths, AI workspace writes, managed runtime downloads, feedback, or credentials | `security-checker` |
| Fixing a Dependabot security alert, CodeQL finding, CVE, GHSA, or `npm audit` result | `security-vulnerability-fix` |
| Triaging or merging Dependabot version-update PRs | `manage-dependabot-prs` |
| Adding or updating CyberBrick samples in `media/samples/` | `add-cyberbrick-sample` |
| Changing the feedback Worker under `workers/feedback/` or the extension-side feedback flow | `maintain-feedback-service` |
| Triaging private user feedback | `triage-user-feedback` |
| Committing, pushing, or creating a PR | `git-workflow` |
| Local review, PR review, merging, deciding or running a release | `pr-review-release` |
| Running a bounded local review-and-fix loop | `local-code-review-loop` |
| Simplifying or refactoring code without changing behavior | `code-simplifier` |
| Archiving finished specs into `docs/specifications/` | `specs-consolidation` |
| Debugging the fischertechnik TXT Controller over SSH | `txt-hardware-debug` |
| Changes that need full SDD (see below) | `speckit-*` in the order listed under Spec-Driven Development |

**Experience check (required gate, Ray, 2026-12-26).** Whenever you use any contributor or Spec Kit skill, including for read-only investigation, review, triage, hardware debugging, or a release, notice while working what could be reused, and before reporting completion decide whether it belongs in a skill. Follow `.github/skills/maintain-singular-blockly/references/experience-check.md`. Record exactly one outcome in the PR description or the final report: `已登記：…` (which file, what, evidence) or `檢查過，無新增`. Nothing to add is a valid result; a missing outcome is not, and the task may not be reported complete, merged, or closed without it.

## Build, Test, and Development Commands
- `npm install`: install dependencies.
- `npm run watch`: webpack watch for development.
- `npm run compile`: one-off webpack build.
- `npm run package`: production build for VS Code packaging.
- `npm run lint`: ESLint over `src/`.
- `npm test`: run VS Code extension tests through `@vscode/test`.
- `npm run test:coverage`: write coverage output to `coverage/`.
- `npm run test:bail`: stop tests on first failure.
- `npm run test:integration`: integration tests.
- `npm run generate:skill-contract`: rebuild the runtime-derived project Skill contract.
- `npm run check:project-skills`: verify tracked Skill assets and manifest hashes.
- `npm run check:skills`: verify contributor skills under `.github/skills`, their `.agents/skills` and `.claude/skills` links, frontmatter, relative links, size limits, and the required experience-check section.
- `npm run release:changes`: list commits since the last release tag and mark the ones that ship in the VSIX, for the release PR's CHANGELOG check.
- `npm run validate:i18n`: validate all locale files.
- `npm run test:i18n`: run deterministic i18n contract tests.

## Architecture Rules
- Extension Host code in `src/` and WebView code in `media/` are separate contexts; communicate only through `postMessage`.
- Route file I/O through `FileService` and inject the `FileSystem` interface in tests.
- Use `log()` from `src/services/logging.ts`; do not add `console.log` in extension code.
- Check `vscode.workspace.workspaceFolders` before workspace operations.
- Preserve the empty-state guard before writing Blockly workspace data.
- WebView resources must use `webview.asWebviewUri()`.
- Use `window.getCurrentBoard()` in Blockly generators; `window.currentBoard` is deprecated.
- Board-aware upload flow routes through `ArduinoUploader` for PlatformIO, `MicropythonUploader` (USB, mpremote) or `CyberBrickOtaUploader` (Wi-Fi) for CyberBrick, and `TxtUploader` (SSH) for the fischertechnik TXT Controller.
- Orphan Blockly blocks must keep the three-layer guard: `workspaceToCode` skip, `forBlock` context guard, and `onchange` warning.

## Adding New Blocks
1. Add the block definition in `media/blockly/blocks/{category}.js`.
2. Add the Arduino generator in `media/blockly/generators/arduino/{category}.js`.
3. Add the MicroPython generator in `media/blockly/generators/micropython/{category}.js`.
4. Add toolbox entries in `media/toolbox/categories/{category}.json`.
5. Add i18n keys to all 15 `media/locales/*/messages.js` files and run `npm run validate:i18n`.

Setup blocks that must always be emitted should register with `arduinoGenerator.registerAlwaysGenerateBlock('block_type')`.

## Spec-Driven Development
- Spec Kit is configured with Codex as the default integration. Use `.agents/skills` as the Codex skill root.
- Copilot SDD support is intentionally kept alongside Codex through `.github/agents/speckit.*.agent.md` and `.github/prompts/speckit.*.prompt.md`.
- Do not remove Copilot SDD files just because `default_integration` is `codex`; Copilot remains not multi-install safe, so `integration.json` stays Codex-only to keep `specify integration status` clean.
- Use full SDD for changes to Extension Host/WebView contracts, Blockly block/generator contracts, persisted workspace formats, board upload flows, managed runtime, security boundaries, or major compatibility. Classify major dependency upgrades by actual impact. Documentation, translations, and isolated fixes that preserve contracts may use their focused maintenance skills.
- In Codex and Claude Code, use the Spec Kit skills in this order for full SDD: `$speckit-specify`, `$speckit-clarify`, `$speckit-plan`, `$speckit-tasks`, `$speckit-analyze`, `$speckit-implement`, `$speckit-converge`; use `$speckit-checklist` when a quality checklist is needed (Claude Code invokes the same skills as `/speckit-*`). Clarify requires an existing spec.
- Before starting or resuming full SDD, pass the Spec Kit version gate in `.github/skills/maintain-singular-blockly/references/sdd-gate.md`: upgrade the CLI and the project integration to the latest official stable release, preserve project customizations (including the Copilot SDD files), and stop SDD if the check or upgrade fails (Ray, 2026-11-13). Choose No SDD, Lightweight plan, or Full SDD by the tiers in the same file. The installed `speckit` workflow runs core stages only; it does not replace the full skill sequence above.
- In Copilot, use the matching `speckit.*` agents/prompts from `.github/agents` and `.github/prompts`.
- Claude Code reads the Spec Kit skills through `.claude/skills/speckit-*` relative links to `.agents/skills/speckit-*`; do not install a Claude integration or edit the linked copies.
- Feature branches follow the parallel development rules below, not the bare `NNN-name` default. Before `$speckit-specify`, get the next number with `.specify/extensions/git/scripts/bash/create-new-feature.sh --json --dry-run --short-name <name> "<description>"` and confirm no open PR already uses it. On a desktop, create the task worktree with branch `codex/NNN-name` or `claude/NNN-name` from the latest `origin/master` (see `parallel-worktrees.md`); in a cloud session, stay on the system-assigned `claude/…` branch. Run the `before_specify` hook (`speckit.git.feature`) inside that worktree with `GIT_BRANCH_NAME` set to the current branch and `--allow-existing-branch`, so it keeps the task branch instead of creating another one, and set `SPECIFY_FEATURE_DIRECTORY=specs/NNN-name` so the spec folder still uses the numbered name. `speckit-git-validate` only accepts bare `NNN-` or timestamp names, so its "Not on a feature branch" result is expected on these prefixed branches.
- Feature specs live in `specs/{NNN}-feature-name/`; check existing specs before creating a new one.
- Keep generated `spec.md`, `plan.md`, and `tasks.md` in the feature spec folder.
- Project-specific skills from `.github/skills` are linked into `.agents/skills`; update the source under `.github/skills`.
- For repository write tasks, use `maintain-singular-blockly` to establish a task-owned worktree and branch; for cross-file product maintenance, also use it to locate owning files and select affected checks. Specialized skills keep their own workflows.
- Contributor skills under `.github/skills` are linked into both `.agents/skills` (Codex) and `.claude/skills` (Claude Code); Spec Kit skills live in `.agents/skills` and are linked into `.claude/skills`. `CLAUDE.md` imports this file.
- If a skill cannot be loaded by name (missing from the tool list, symlink not followed, or a checkout without symlinks), read `.github/skills/<name>/SKILL.md` (Spec Kit: `.agents/skills/<name>/SKILL.md`) directly; never skip the skill. Run `npm run check:skills` after changing contributor skills, their links, `AGENTS.md`, or `CLAUDE.md`.
- Subagents and workflows: the main agent gives each subagent an explicit file scope, task, and acceptance checks, then reviews every diff itself and reruns the checks instead of trusting the subagent's report. Subagents never commit, push, merge, deploy, or edit shared summaries such as `lessons.md`. See "子代理與 Workflow" in `maintain-singular-blockly`.

## Design and UX Proposals
- Every proposal and every UI/UX change must start from current mainstream industry standards (for example VS Code UX Guidelines, WCAG 2.2, Material, Fluent, Apple HIG, and Blockly/Scratch/MakeCode conventions), checked against official docs or real product screens.
- Every such report to Ray and every such PR description must state (1) which specific standards or product patterns were referenced, with names or links; (2) the gap between the current state and those standards; and (3) the recommended next design step with its reasoning and trade-offs. Use the template in `.github/skills/maintain-singular-blockly/references/industry-standards.md`.

## Coding Style
- TypeScript uses strict compiler options from `tsconfig.json`.
- Follow ESLint and existing formatting.
- Import names should be `camelCase` or `PascalCase`.
- Keep command IDs and setting keys aligned with `package.json` conventions such as `singular-blockly.*`.
- WebView JavaScript is not linted by the TypeScript ESLint target; keep it boring and consistent.

## Testing Guidelines
- Frameworks: Mocha + Sinon with `@vscode/test-electron`.
- Name test files `{module}.test.ts` under `src/test/`.
- Use `.only` temporarily to focus a single Mocha test, then remove it before finishing.
- WebView code cannot be imported into Node.js tests; use contract-style tests.
- Coverage target is documented in `docs/specifications/04-quality-testing/test-coverage.md`.
- Verification tiers (Ray, 2026-11-23): keep each PR's verification to minutes. The merge gate is type check, unit tests, API-layer tests (feedback Worker via Vitest with local D1; Extension Host services and WebView message contracts), build, and visual checks of only the affected screens; run the full click-through and every-width sweep only for global style or layout-frame changes, major Blockly/VS Code upgrades, or when Ray asks. Report time from done-editing to merge and the verification time. See `.github/skills/maintain-singular-blockly/references/verification-tiers.md`.

## Product Agent Skill
- This repository ships the Product Agent Skill to users; it is not one of the contributor skills above. The extension installs it into the user's project as `.agents/skills/singular-blockly/` (canonical) and `.claude/skills/singular-blockly/SKILL.md` (compact compatibility entry); neither path exists in this repository.
- Edit only the packaged sources under `resources/project-skills/singular-blockly/` (`canonical/` and `compatibility/claude-SKILL.md`); all human-readable Skill content must remain English.
- Run `npm run generate:project-skills` after block, toolbox, schema, or Skill changes, then run `npm run check:project-skills`.
- External `blockly/main.json` changes must pass the real Blockly load/save/load gate before becoming the last valid workspace.

## Commit and Pull Request Guidelines
- Use Conventional Commits, for example `feat(blocks): ...`, `fix(webview): ...`, `i18n(ja): ...`, `chore(deps): ...`.
- Common scopes: `blocks`, `generators`, `i18n`, `webview`, `skills`, `services`, `toolbox`, `deps`.
- PRs require CI passing (`CI Gate` and CodeQL on the current head), no merge conflicts, and clean ESLint. Branch naming, merge order, and merge preconditions follow the parallel development rules below.
- Localization PRs should use `.github/PULL_REQUEST_TEMPLATE/localization.md` and include before/after examples, audit references, and screenshots when useful.
- Translation-bearing changes must use the workspace `i18n-maintenance` Skill before commit and release review.

## Parallel Development and Merging
- Codex and Claude Code sessions (desktop or cloud) may work in parallel. Each write task uses its own worktree and branch: `codex/<task>` for Codex, `claude/<task>` for Claude Code, and the system-assigned `claude/…` branch in cloud sessions. See `.github/skills/maintain-singular-blockly/references/parallel-worktrees.md`.
- Before editing and again before opening a PR, list open PRs and their changed files. When two tasks touch the same shared contract (dependencies, WebView messages, blocks/generators/toolbox, Skill contract, workspace format, workflows, locales, shared summaries), split the shared part into a first PR and order the rest after it.
- Open PRs form the integration queue; only the PR carrying the `merge-lease` label may sync `master` and merge. Waiting PRs do not chase `master`. If `master` itself is red, fix the base in a separate PR at the front of the queue.
- Standing authorization from Ray (2026-10-20): non-release PRs may be squash-merged by the session that opened them, and routine Dependabot version updates within the scope defined in `manage-dependabot-prs` by the session handling them, without asking, once all preconditions in `.github/skills/maintain-singular-blockly/references/merge-queue.md` hold: in-scope local review is clear, the branch contains the latest `origin/master`, cloud-local verification (including visual and interaction checks for UI changes) passed on the final head, `CI Gate` and CodeQL succeeded on that head, there are no conflicts or unresolved review threads, and the merge uses `expectedHeadSha`. After merging, confirm the `master` CI run.
- Never overwrite other work: after every rebase, merge, or conflict resolution, check `git diff origin/master...HEAD` contains only this task's changes (no reverted lines from already-merged PRs) before pushing; never force-push someone else's branch; merge with `expectedHeadSha`.
- Release gates (Ray, 2026-10-22; see "發布門檻" in `.github/skills/pr-review-release/SKILL.md`): new user-visible UI needs Ray's confirmation of its appearance, and hardware-affecting features need Ray's physical hardware test (Ray tests by hand on the Mac) before they merge; once Ray confirms, they merge enabled by default, and new features no longer merge behind a default-off experimental setting first (Ray, 2026-12-04). The ESP32 block packs setting `singular-blockly.experimental.blockPacks` is a one-time exception kept as is, because 0.92.0 shipped that feature by accident and 0.92.1 hid it; leave it until Ray handles it. Cloud-local screenshots are evidence for Ray, not Ray's confirmation. Before any release, the coordinator checks every VSIX change since the last tag against these gates.
- Still ask Ray first for major-release candidates, releases the project coordinator did not decide (the coordinator decides patch and minor releases per "何時發布" and "誰決定發布" in `.github/skills/pr-review-release/SKILL.md`, then reports to Ray), removing or changing user-visible features when the scope is unclear, product decisions, repository settings/secrets/ruleset changes, and other people's PRs.

## Security and Configuration
- Report security issues through `SECURITY.md`.
- Contributors should use Node.js 24.20.0 to match the build and test toolchain; Node.js 22.16.0 remains the supported minimum.
- Arduino uploads need PlatformIO Core, from a provider extension or the managed runtime.

<!-- SPECKIT START -->
No feature plan is active. `speckit-plan` points this block at the plan it creates; the feature PR resets it to this line before merging so later sessions are not sent to a finished plan.
<!-- SPECKIT END -->
