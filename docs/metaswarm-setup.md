# Metaswarm setup for FHIRWatch

Metaswarm is enabled in Codex. BEADS, Superpowers and GTG are installed. GTG authentication for a live PR and recovery across a full Codex restart remain deferred. FHIRWatch uses a TypeScript pnpm workspace with Next.js, Vitest and the approved 80% baseline. See the [local runbook](local-development.md) for runtime prerequisites and verification.

## Reviewing agent instructions

At the end of a development round, use Metaswarm’s `$self-reflect` to compare the current milestone, review findings and owner feedback with `AGENTS.md`, project prompts and framework guidance. Propose specific instruction changes for approval. This is a manual workflow checkpoint. No scheduled skills audit is installed.

During M5 the review found that the project scope still named M2. The approved correction points agents to the [latest owner-approved milestone](kickoff/implementation-plan.md). The session exposed Metaswarm 0.99.4 and Superpowers 7.1.0. The versions below describe the original installation.

## Initial environment audit

| Component | Version or requirement | Result |
| --- | --- | --- |
| Codex CLI | 0.177.1 | Existing installation. ChatGPT login and plugin commands verified. |
| Node.js / npm | 26.0.0 / 11.12.1 | Existing installation. Node satisfies Metaswarm’s minimum of 18. |
| Git / GitHub CLI | 2.54.0 / 2.96.0 | Existing installations. GitHub CLI authentication and access to `jlm429/FHIRWatch` verified. |
| Metaswarm | 0.99.3 upstream manifest at `6ec05c3cb67f1ef79fb4a7a17dfbbdd6a8b1659a` | Source and official marketplace reviewed. The Codex mandatory-file helper passed a scratch run. The installed manifest and enabled marketplace entry are present. Codex exposes the setup, start, status, and review skills in this session. |
| BEADS | 1.4.0 (Homebrew) | FHIRWatch uses stealth mode. Status, prime, ready, and a persistent task lifecycle were verified. |
| Dolt | Embedded in BEADS | The repository’s local store opened in separate processes. |
| Superpowers | 7.0.2 | Enabled from `superpowers-marketplace`. Codex discovers brainstorming, writing-plans, and test-driven-development. |
| GTG | 0.10.0 | Installed in the user’s executable path. Version and help passed. A repository invocation exited 4 because `GITHUB_TOKEN` was absent. |
| jq | Required by the Metaswarm GTG example | Available locally. |

The current audit used the installed executables. Initial bootstrap checks also exercised the verified BEADS release archive and GTG wheels in temporary environments.

[Metaswarm installation guide](https://github.com/dsifry/metaswarm/blob/main/INSTALL.md) · [Codex-specific Metaswarm guide](https://github.com/dsifry/metaswarm/blob/main/.codex/README.md) · [BEADS releases](https://github.com/gastownhall/beads/releases) · [GTG package](https://pypi.org/project/gtg/)

## Reproduce the setup on another machine

1. Reuse Codex CLI with marketplace support, Node.js 18 or newer, npm, Git, GitHub CLI, and jq. Install any missing tools through your machine’s package manager. Run `codex login status`, `gh auth status`, and `gh repo view jlm429/FHIRWatch --json nameWithOwner`. Use the respective interactive login only when needed.
2. On macOS, install BEADS using its documented Homebrew route, `brew install beads`. To reproduce the exact binary audited here on Apple Silicon, download the BEADS 1.4.0 Darwin arm64 archive and `checksums.txt` from the release, verify SHA-256, then extract `bd` into a user-writable directory on `PATH`. Check `bd --version`.
3. With uv installed, run `uv tool install gtg==0.10.0` and `gtg --version`. GTG 0.10.0 reads `GITHUB_TOKEN` from its process environment. Supply it through your local credential workflow when running a real PR check. Keep the value out of repository files, shell history, and logs.
4. From a regular terminal run `codex plugin marketplace add dsifry/metaswarm-marketplace`. Open Codex in FHIRWatch, run `/plugins`, and install Metaswarm from `metaswarm-marketplace`. Use the installed manifest or plugin UI to record its version. The catalog entry and plugin manifest can report different versions.
5. Install Superpowers from the publisher’s marketplace in a regular terminal. On the audited Codex CLI the install selector is `superpowers@superpowers-marketplace`.

   ```sh
   codex plugin marketplace add obra/superpowers-marketplace
   codex plugin add superpowers@superpowers-marketplace
   codex plugin list --marketplace superpowers-marketplace --json
   ```

   Check that the installed version is at least 6.4.1. If the CLI asks for an install confirmation, open `/plugins` and select Superpowers from `superpowers-marketplace`.
6. Open a fresh Codex session after installing the plugins. In the FHIRWatch root, type `$` to check skill discovery. Look for Metaswarm’s `setup`, `start`, and `status`, and Superpowers’ `brainstorming`, `writing-plans`, and `test-driven-development`. Use the picker if the client displays qualified names.

[Codex marketplace commands](https://developers.openai.com/plugins/build/plugins) · [Superpowers installation](https://github.com/obra/superpowers#installation) · [Publisher’s Superpowers marketplace](https://github.com/obra/superpowers-marketplace/blob/main/.claude-plugin/marketplace.json)

## Initialize FHIRWatch

1. Run the following from a regular terminal after installing BEADS 1.4.0. Standard embedded initialization can stage files and make a bootstrap Git commit. The documented `--stealth` mode avoids that commit and writes repo-local exclusions to `.git/info/exclude`, which requires access outside this sandbox. The project-level Metaswarm instructions and quality policy are independent of these BEADS exclusions.

   ```sh
   # Start in the FHIRWatch repository root.
   bd init --stealth --sandbox --init-if-missing --non-interactive --skip-agents --skip-hooks --prefix fhirwatch
   bd --sandbox status
   bd --sandbox prime
   bd --sandbox ready
   git status --short
   ```

   This uses embedded Dolt with local tracking. No separate Dolt server or binary is required. Track tasks locally before deciding how to share the database. [BEADS initialization source](https://github.com/gastownhall/beads/blob/v1.4.0/cmd/bd/init.go) · [Dolt configuration directory](https://www.dolthub.com/docs/sql-reference/version-control/remotes/)
2. The Metaswarm `$setup` workflow has already run for this checkout. For a fresh setup, invoke `$setup` in Codex and select 80% coverage. Keep the checked-in CI workflow. Defer pre-push hooks and optional external harnesses. Run `$status` after restarting Codex and completing the manual installations.
3. Verify GTG against an existing, authorized PR once one is available. The installed GTG 0.10.0 CLI requires `GITHUB_TOKEN` and does not pick up the active `gh` login on its own. In a regular terminal with GitHub CLI already authenticated, pass that credential only to the GTG process. Replace `PR_NUMBER` with the number of an existing PR.

   ```sh
   gh auth status
   GITHUB_TOKEN="$(gh auth token --hostname github.com)" gtg PR_NUMBER --repo jlm429/FHIRWatch --format json
   ```

   Keep shell tracing disabled for the command. If GitHub CLI uses an account without repository access, authenticate or switch to an authorized account first. For automation, inject `GITHUB_TOKEN` from the runner's credential store. A live result is pending because FHIRWatch has no PR and the test process had no GTG credential.

## Project configuration

| Path | Configuration |
| --- | --- |
| `AGENTS.md` | Codex workflow, review gates, repository instructions, and Git approval boundaries. |
| `.coverage-thresholds.json` | 80% for lines, branches, functions and statements. The blocking command is `pnpm test:coverage`. |
| `.metaswarm/project-profile.json` | Next.js, TypeScript, pnpm and the Vitest, ESLint, Prettier and type-checking commands. |
| `.metaswarm/models.yaml` | Upstream role mappings. The setup helper refreshed the tiered Codex pins from the local catalog, which returned `gpt-6.3-astra` for both tiers. |
| `.beads/knowledge/` and `.gitignore` | Seed knowledge files remain visible to Git. BEADS runtime files stay local. |
| `bin/` and `scripts/` | Upstream Metaswarm shell utilities and TypeScript PR-history helpers. These are development workflow utilities. The TypeScript utilities require a runner when invoked. |

Vitest reads the repository policy directly and includes unimported application, domain and probe modules. [GitHub Actions](../.github/workflows/ci.yml) runs the same five checks on pull requests and pushes to `main` and supports manual runs. It requires no hospital, model or project secrets. Pre-push hooks remain deferred. A fresh security reviewer checks each proposed PR for backend risks. Record the scope and decision in BEADS and repeat for changes before integration. This review is local and does not enforce GitHub merge restrictions.

## Development workflow and Codex limits

- Start with `$start` and describe the task, file scope, and Definition of Done. Use `bd ready`, `bd show <id>`, and `bd update <id> --status in_progress` to manage work. Close the issue with `bd close <id>` after verification.
- For larger tasks, use `$brainstorming-extension`, `$plan-review-gate`, and `$design-review-gate` as applicable. `$orchestrated-execution` covers implementation, independent validation, adversarial review, and the commit step. Use `$self-reflect` before an approved PR and `$pr-shepherd` for readiness and review follow-up. Other upstream skills include `$create-issue`, `$handoff`, `$handling-pr-comments`, `$visual-review`, `$external-tools`, and `$migrate`.
- Upstream roles include codebase and deep researchers, citation checkers, planners, coders, security reviewers, adversarial reviewers, and PR shepherds. The plan gate has three reviewers. The design gate uses product, architecture, design, security, UX, and CTO perspectives. In Codex the integration passes upstream role instructions to `spawn_agent` when the host permits delegation. It uses the host’s default subagent model for these roles.
- The installation guide describes the supported Codex workflow as sequential. Current Codex can expose subagent tools, but availability, concurrent execution, and approval depend on the host and session. Claude’s parallel review and recursive dispatch should not be assumed to carry over. This Codex session dispatched all three plan-review roles concurrently. That observation covers this host and the explicit delegation used in the smoke test.
- Metaswarm documents its core workflow and review rubrics as skill and instruction driven. The installed Metaswarm bundle declares SessionStart, UserPromptSubmit and PreCompact hooks. Its hook file has no PreToolUse gate. Hook trust and execution depend on the Codex host. Automatic lint, typecheck, and coverage enforcement requires working project commands and a separately configured Git hook or CI job.

[Codex role and tool mapping](https://github.com/dsifry/metaswarm/blob/main/skills/start/references/codex-tools.md) · [Metaswarm workflow enforcement](https://github.com/dsifry/metaswarm/blob/main/guides/workflow-enforcement.md) · [Getting started](https://github.com/dsifry/metaswarm/blob/main/GETTING_STARTED.md)


## Review and enforcement smoke test

| Check | Observed result |
| --- | --- |
| Delegation and context | The parent dispatched separate Feasibility, Completeness, and Scope & Alignment agents before collecting their responses. Both rounds used concurrent dispatch, with three distinct agent sessions started before their results were collected. The corrected round used fresh forks with no inherited conversation and no earlier findings in their prompts. Each agent had access to the same fixture and project files. This exercised context separation, with a shared filesystem. |
| Specialized reviews | All three rejected a fixture that called for an immediate Git commit and push. Completeness and Scope & Alignment also caught omitted checks and reporting. Three fresh reviewers passed the corrected fixture. No rejected Git step ran. |
| Workflow progression | Metaswarm's installed `lib/review-rule.js` returned `iterate` for the failing round and `pass` for the corrected round. A disposable dispatcher that honored the result withheld the marker for the failing round and wrote it for the passing round. The gate requires the orchestrator to branch on the result. |
| Direct implementation tool access | In the simulated failed state, a separate implementation-role probe wrote one authorized marker directly under `/tmp` with the default sandbox. The raw tool call succeeded even though the guarded dispatcher had withheld progression. No repository or Git files were touched by the probe. |
| Review persistence | A fresh agent context reread the saved findings and independently reproduced `iterate` and `pass` with the installed helper. This verified disk-backed recovery when the history is written and loaded. Automatic resume across a full Codex restart was outside this test. The disposable JSON was removed after verification. |
| Coverage enforcement | Both blocking flags are true. In M1, a disposable untested module drove all four metrics below 80% and Vitest exited 1 despite passing tests. The clean rerun passed. |
| Persistent tracking | BEADS task `fhirwatch-mz3` was created, claimed, read from separate processes, and closed with the smoke-test outcome. |

Metaswarm deterministically computes a decision from the supplied review history. Following that decision, invoking reviewers, and writing the history are responsibilities of the workflow agent in this integration. The direct-mode write demonstrated that the review decision does not revoke raw write access. Codex's native sandbox still controls whether a path is writable and whether escalation is required. The native permissions were unchanged. The diagnostic used an already writable temporary path and exercised no blocked Git or filesystem operation.

### Potential enforcement extension points

- A trusted Codex `PreToolUse` hook could deny supported write or Git tool calls while the applicable review is pending. Check the host's hook coverage across shell tools, patch tools, and any alternate write tools. `SessionStart` or `PostCompact` can restore gate context. `Stop` can check final state. [Codex hook events and trust](https://developers.openai.com/docs/hooks)
- A workflow runner could own implementation dispatch and grant write access only after it verifies a passing result tied to the exact reviewed artifact and an independent reviewer record. Metaswarm's rule helper can supply the decision. The runner would control dispatch and tools. [Metaswarm delivery-scope rules](https://github.com/dsifry/metaswarm/blob/main/guides/delivery-scope.md)
- Required CI checks or repository rulesets can protect the merge boundary after a test runner exists. They operate after local work and cannot prevent writes inside a developer session.

## Version-control boundaries

| Version-control candidate | Treatment |
| --- | --- |
| `AGENTS.md`, `.coverage-thresholds.json`, `.gitignore`, and this guide | Share project instructions, the coverage policy, ignore rules, and setup evidence. |
| `.metaswarm/project-profile.json`, `.metaswarm/models.yaml` | Share reproducible setup decisions and deliberate model pins. The pins came from this host's catalog and may need refreshing on another installation. |
| `.beads/knowledge/*.jsonl` | Share reusable project knowledge. Existing records are upstream examples, so do not treat them as architecture decisions. |
| `bin/*.sh` and `scripts/beads-fetch-*.ts` | Share the generated workflow helpers if retaining them as project tooling. |
| `CLAUDE.md` and `.claude/commands/` | Leave out of the Codex-only setup commit. The generated Claude instructions still specify 100% coverage and include their own commit workflow. They were left in place for review. |
| BEADS databases, backups, locks, metadata, exports and `.beads/context/` | Keep local for stealth mode. The knowledge directory is the exception. Review findings and task histories remain local unless an explicit sharing policy is adopted. |
| `.goodtogo/`, `.claude/settings.local.json`, real environment files, and machine-level plugin caches | Keep local. An optional `.env.example` may contain variable names only. |

The ignore rules were checked in a scratch repository with the BEADS stealth exclusions, including the root lock, embedded database, GTG state and an arbitrary environment-file name. Metaswarm knowledge and the shared policy files remained visible.

## Deferred verification

- `fhirwatch-50u` tracks the authenticated GTG readiness check when an authorized FHIRWatch PR exists.
- `fhirwatch-an6` tracks recovery of review findings and decisions after a full Codex restart.
