# start-vibing-stacks

> **SIZE LIMIT**: Target ≤ 20 KB / ~280 lines (Anthropic May-2026 best practice — see `stacks/_shared/agents/claude-md-compactor.md`). Validate with `wc -c -l CLAUDE.md` before commit.

---

## Recent Changes

<!-- APPEND-ONLY LIFO. Each Claude instance PREPENDS a new `### YYYY-MM-DD · branch · vX.Y.Z` heading
 + 1–4 lines below it. Drop only the OLDEST entry when count > 10. NEVER edit a peer's entry.
 Compactor (`claude-md-compactor.md` §5–§6) enforces the cap, not the prepend. -->

### 2026-12-28 · main · v3.20.0
Shipped active cross-session peer wake-up across all 5 targets via new zero-dep `stacks/_shared/hooks/_wake.ts` (v1.0.0) and `peers.ts` (v2.0.0): `peers.ts notify` now wakes idle peers natively by default (with `--queue-only` opt-out and automatic lossless SVS inbox fallback) using Claude Code's per-session inbox socket (`CLAUDE_CODE_MESSAGING_SOCKET` + `CLAUDE_CODE_MESSAGING_TOKEN`, stored `0o600` in `_state.ts` v2.5.0 and scrubbed on archive, captured in `session-start.ts` v1.6.0 / `user-prompt-submit.ts` v1.42.0), Codex CLI `codex queue --thread` (+ `--resume` retry), Grok Build `~/.grok/leader.sock` 4-byte BE framed ACP `x.ai/session/interjection`, Kimi Code local KAP REST (`POST /api/v1/sessions/{id}/prompts`), and Cursor Cloud Agents API (`POST /v1/agents/{id}/runs` + 409 `delivery: "steer"`); Cursor local IDE has no external wake IPC and falls back cleanly to the lossless SVS inbox; `peers.ts list` now displays live wake capability badges; added live socket/HTTP/CLI E2E tests in `test/flow-simulation.test.ts`.

### 2026-12-28 · main · v3.19.2
Fixed Cursor bridge silent peer-inbox & post-compact restore loss: `svs-bridge.mjs` (v2.2.0) now tags Cursor `beforeSubmitPrompt` and observe-only `afterFileEdit` with `svs_can_deliver_context: false` (since Cursor's schema only accepts `additional_context` on `sessionStart`, `postToolUse`, and `postToolUseFailure`), `user-prompt-submit.ts` (v1.41.0) and `post-tool-use.ts` (v2.2.0) preserve queued inbox messages and `needsPostCompactReinject` on non-delivering events and deliver them on any `postToolUse` / `postToolUseFailure` tool call (including non-edit `Read`/`Grep`/`Shell` without recording file touches/leases, with an O(1) pure-Node fast-path in `svs-bridge.mjs` when empty), and `hooks-export.ts` (`HOOKS_EXPORT_VERSION = 2.2.0`) unscoped Cursor `postToolUse` and wired `postToolUseFailure`; added full E2E regressions in `test/flow-simulation.test.ts` and `test/cursor-codex-doctor.test.ts`.

### 2026-12-28 · main · v3.19.1
Closed transitive npm dependency CVEs reported on TuxCare CVE Tracker: raised `package.json` `semver` floor from `^7.6.0` → `^7.8.6` (directly closes `CVE-2026-137201` ReDoS in range parsing + `CVE-2022-25883` / `CVE-2015-8855` at the manifest level), upgraded `inquirer` `^9.2.0` → `^14.3.2` (migrated `type: 'list'` → `type: 'select'` in `wizard.ts`/`reopen.ts`, dropped `@types/inquirer`, clean `ExitPromptError` exit in `index.ts`), `ora` `^7.0.0` → `^9.4.1`, and `chalk` `^5.3.0` → `^5.6.2` — removing 42 legacy transitive packages including `color-convert` (`CVE-2025-59162`), `color-name` (`CVE-2025-59145`), `bl` (`CVE-2020-8244`), and `ansi-regex@5` (`CVE-2021-3807`); added runtime dependency floor assertions in `test/package-security.test.ts`.

### 2026-12-28 · main · v3.19.0
Closed all Round 3 4-model audit gaps (Claude Opus 5.6, GPT 6.3 Astra, Grok 4.7, Claude Sonnet 5.6) for turnkey Rust execution across all 5 targets: shipped `stacks/rust/config/quality-gates.json` + `active-project.json#commands` (`setup.ts`/`migrate.ts`/`quality-gate`/`commit-manager`/`tester`/`documenter`/`final-check.ts`); upgraded `rust-dev.mjs` (v2.0.0 — subdir root discovery, `init [--scaffold]`, `check-workspace`, `verify -p`, `fix -p`, Tauri `run`) & `check-rust-security.mjs` (v1.3.0 — `SecretString` CWE-532 fix, `[lints]`, `sqlx::raw_sql`); fixed Tauri v2 Vue/Svelte/Angular/React parity, MCP web-only gating, `.cursor/cli.json`, frontend-aware `prompt-router.ts` (v2.14.0), and live `scripts/check-rust-snippets.mjs` (`cargo fmt --check` + `clippy -D warnings` + `cargo test` + `xtask check-deps` + negative tests) + CI job.

### 2026-12-27 · main · v3.18.1
Closed the remaining P1/P2 findings from Claude Opus 5.6's empirical Round 2 Rust compilation audit (`cargo clippy`/`cargo deny`): added conditional Linux Tauri v2 system libraries (`libwebkit2gtk-4.1-dev`, etc.) when `src-tauri/Cargo.toml` exists in `stacks/rust/workflows/ci.yml`, granted `checks: write` in `stacks/rust/workflows/security.yml` for `rustsec/audit-check`, allowed `CC0-1.0` (`rhai`/`tiny-keccak`) in `rust-security` `deny.toml` (v1.2.1), switched `rust-persistence` (v1.1.1) to `#[expect(unsafe_code, reason = ...)]`, updated `toml = "1.2"` in `rust-workspace` (v1.2.1), refined `rust-code-organization` (v1.0.1 — `TenantSlug` `TryFrom`, `cargo-vet` wording, `M-SMALLER-CRATES` note), and widened `prompt-router.ts` (v2.13.1) for natural EN/PT module/crate refactor phrases.

### 2026-12-27 · main · v3.18.0
Hardened the `rust` stack after a 2-round multi-model audit (Claude Opus 5.6, GPT 6.3 Astra, Grok 4.7) with live `rustc`/`clippy`/`cargo-deny` verification: shipped `rust-code-organization` (v1.0.0 — synthesizing Microsoft Pragmatic Rust Guidelines, Rust API Guidelines, and `cargo-machete`/`cargo-hakari`/`cargo-semver-checks`/`cargo-vet`/`secrecy`/`camino`/`etcetera`/`figment`/`bon`/`rstest`); fixed `xtask check-deps` (`--filter-platform` host-tuple + `.as_ref()` + `Normal`/`Build` edges), `clippy.toml` (`allow-unwrap-in-tests`), `[lints] workspace = true`, `undocumented_unsafe_blocks = "deny"`, `TimeoutLayer::with_status_code`, `reqwest 0.13` `rustls`, `sqlite-vec` `rc == SQLITE_OK`, Tauri `State<'_, Arc<...>>`, and `deny.toml`; upgraded `rust-dev.mjs` (v1.2.1), `check-rust-security.mjs` (v1.2.1 — two-pass `Cargo.lock` authority, scoped SQL/Command/Tauri capability checks), `ci.yml`/`security.yml` (`--strict`, `src-tauri/`), `detector.ts` (`src-tauri/` beats `package.json`+`tsconfig.json`), `doctor.ts` (recursive `Cargo.lock`), `ratatui` non-web isolation, `tauri-v2` 5-target React parity, `prompt-router.ts` (v2.13.0), `security-auditor` (v2.12.0), and `policy-pack` (v2.15.0).

### 2026-12-27 · main · v3.17.0
Upgraded the `rust` stack to a generic pure-modular architecture with dedicated internal-infra guides and `svs doctor` Cargo CVE parity: added `rust-systems-infra` (v1.0.0 — pure Rust core on `tokio`+`reqwest`+`serde` without opaque agent frameworks, plus `cap-std`, `portable-pty`, `tokio-vsock`, `rhai`, `wasmtime`, `rmcp`, `ignore`/`grep-searcher`/`tree-sitter`) and `rust-ui-tui-tauri` (v1.0.0 — `ratatui` TEA/panic-restore + `tauri` v2 typed IPC/capabilities/CSP/`ts-rs`); upgraded `rust-workspace`, `rust-async-axum` (Axum 0.8 `/{id}`), `rust-security` (Egress/DNS/mTLS/Vault/Tauri), `rust-native.md`, `stack.json` (`ratatui`/`tauri-v2`), `rust-dev.mjs` (`doc`/`coverage`/`tauri-cli`), and `check-rust-security.mjs` (`tauri.conf.json`, secret `Debug` derive, `rustls`/`ring` floors); wired `ecosystem: 'cargo'` (`CARGO_SECURITY_FLOORS` + `Cargo.lock`/`Cargo.toml` scanning) into `security-floors.ts`, `doctor.ts`, `cve-watchlist.md`, `prompt-router.ts` (v2.12.0), `grok-skills.ts`, `policy-pack.md` (v2.14.0), and offline tests.

### 2026-12-27 · main · v3.16.0
Added dedicated 8th stack `rust` (Rust Native — Cargo Workspace, Tokio, Axum/Actix/Tonic, SQLite+`sqlite-vec`/SQLx): shipped `stacks/rust/` (`stack.json`, `rust-native.md`, 5 skills `rust-workspace`/`rust-async-axum`/`rust-persistence`/`rust-security`/`rust-testing`, `rust-dev.mjs` doctor/gate/xtask runner, `check-rust-security.mjs` static gate, `ci.yml`/`security.yml`), `templates/CLAUDE-rust.md`, and `docs/assets/stack-rust.svg`; wired `rust` across `detector.ts` (`Cargo.toml` + `detectRustFramework`), `wizard.ts`, `reopen.ts`, `index.ts`, `memories-canon.ts`, `migrate.ts`, `doctor.ts`, `grok-skills.ts`, `prompt-router.ts` (v2.11.0), `domain-mapping.json` (v1.4.0), `security-auditor` (v2.11.0 / Grok v2.4.0), `tester` (v1.10.0), `documenter`, `policy-pack` (v2.13.0), `README.md`, and offline tests.

### 2026-12-20 · main · v3.15.1
Upgraded `workflow-guard.ts` (v1.1.0) to hybrid intelligent mode: keeps `ultracode: false` by default and blocks `Workflow` on Q&A, guides/how-tos, short acknowledgments, `.md`/plan-only updates, and explicit negations, while automatically allowing 1 lean ≤ 2-phase `Workflow` with explicit `model: 'claude-sonnet-5-5'` (backed by inherited Opus 5.5 advisor) on genuinely complex multi-module coding tasks, post-plan approvals (`ExitPlanMode` / plan approval), explicit user opt-in, or `/effort ultracode` / `.claude/settings.local.json`; updated `_state.ts` (v2.4.0), `user-prompt-submit.ts` (v1.39.0), `plan-gate.ts` (v1.8.0), `model-split.md` (v2.2.0), `session-speed.md` (v1.6.0), and hybrid E2E tests in `test/setup-migrate.test.ts`.

### 2026-12-20 · main · v3.15.0
Fixed runaway multi-phase Claude Code `ultracode` Workflow loops (1M+ tokens burned on simple Q&A, guides, and single-file doc edits): flipped default `ultracode` from `true` → `false` in `src/setup.ts` and migrated legacy SVS `ultracode: true` → `false` in `src/migrate.ts` (so Claude Code stops injecting *"token cost is not a constraint — run Workflows by default"*, while still allowing per-session `/effort ultracode` or `.claude/settings.local.json`); shipped `PreToolUse` `stacks/_shared/hooks/workflow-guard.ts` (v1.0.0, matcher `Workflow` — enforces opt-in-only Workflow, explicit `model:` on every `agent()`, ≤ 2 phases, and max 1 Workflow/turn); updated `_state.ts` (v2.3.0), `user-prompt-submit.ts` (v1.38.0), `plan-gate.ts` (v1.7.0), `model-split.md` (v2.1.0), `session-speed.md` (v1.5.0), and added unit/e2e tests in `test/setup-migrate.test.ts`.

---

## 30 Seconds Overview

CLI tool published to npm as `start-vibing-stacks`. Generates a complete `.claude/` setup (agents, skills, hooks, commands, configs) and `CLAUDE.md` for a target project, parametrized by stack (PHP / Node.js / Python / Rust Native / React Native / iOS Native / Android Native / macOS). Auto-detects existing project standards (lint configs, lockfiles, env shapes) and either adapts to them or seeds defaults. Also ships a `migrate` subcommand that diffs installed skill versions against the bundled package and upgrades outdated ones.

Run via `npx start-vibing-stacks` — no install required.

---

## Stack

| Component | Technology |
|---|---|
| Runtime | Node.js ≥ 20 (CI on Node 24; also runs on Bun) |
| Language | TypeScript **strict mode** (`ES2022` ESM) |
| Build | `tsc` → `dist/` (gitignored, shipped to npm via `prepublishOnly`) |
| CLI deps | `chalk`, `inquirer`, `ora`, `semver` |
| Test | `npm test` (13 offline suites) |
| Release | GitHub Actions: `auto-release.yml` (push to main with `package.json` bump → test → tag/release → `npm publish --provenance`) |

---

## Architecture

```
start-vibing-stacks/
├── CLAUDE.md / AGENTS.md / README.md / package.json
├── src/
│   ├── index.ts, detector.ts, scanner.ts, installer.ts, setup.ts, migrate.ts, doctor.ts
│   ├── mcp.ts, sessions.ts, reopen.ts, platform.ts, ui.ts, types.ts
│   └── targets/                # agents-md, agents-skills, grok-skills, mcp-export, hooks-export, sync, manifest, launch
├── stacks/
│   ├── _shared/                # agents (7), commands (/spec, /feature, ...), config, hooks (svs-bridge, prompt-router, skill-sync, scope, ...), memories, skills, targets
│   ├── frontend/{react,react-inertia}/skills/
│   └── {php,nodejs,python,react-native,ios,android,macos}/ # stack.json, skills/, scripts/, workflows/, memories/
├── templates/                  # CLAUDE-{php,nodejs,python,react-native,ios,android,macos,default}.md
├── test/                       # 13 offline suites
└── .github/workflows/          # ci.yml (3-OS), auto-release.yml, publish.yml
```

---

## How `setup.ts` Decides What to Copy

1. Copies `stacks/_shared/{agents,skills,hooks,config,commands,memories}` → `.claude/`.
2. Copies `stacks/{stack}/skills` + `stacks/frontend/{fe}/skills` + stack `config/` & `memories/`.
3. Copies `stacks/{stack}/scripts/` & `stacks/_shared/scripts/` → `<project>/scripts/` (non-destructive) and `workflows/` if `.github/workflows/` is empty.
4. Writes `.claude/settings.json` (using `$CLAUDE_PROJECT_DIR` for hook paths) and `CLAUDE.md` (if missing).
5. Runs `syncTargets()` → `AGENTS.md`, `.agents/skills/`, `.codex/{config.toml,hooks.json}`, `.cursor/{rules/svs-policy.mdc,mcp.json,hooks.json}`, `.grok/*`, `.kimi-code/*`, and `.claude/config/svs-manifest.json`.

**Rule:** `stack.json` `frameworks[].skills` / `databases[].skills` are declarative metadata — `setup.ts` copies the whole stack folder and relies on narrow `description:` frontmatter for runtime loading.

---

## Critical Rules

### Generated hook commands MUST use `$CLAUDE_PROJECT_DIR`

```ts
// CORRECT — works regardless of Claude's CWD
command: 'npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/stop-validator.ts"'

// WRONG — breaks when CWD is a subfolder of the project
command: 'npx tsx .claude/hooks/stop-validator.ts'
```

This is enforced in `src/setup.ts` (lines ~263, 274). Any new hook added to the generated `settings.json` must follow the same pattern. The anti-pattern is documented globally as "Relative paths in permission patterns" (CLAUDE.md NRY).

### Skill placement decides scope

| Folder | Loads in |
|---|---|
| `stacks/_shared/skills/` | Every generated project (Node, Python, PHP, RN) |
| `stacks/{stack}/skills/` | Every project for that stack |
| `stacks/frontend/{fe}/skills/` | Every project that picks that frontend |

Polyglot skills in `_shared/` MUST show examples in multiple languages (mirror `database-migrations/SKILL.md` pattern: SQL + Node + Python + PHP). Stack-specific skills MAY assume the stack's language.

### Skill `description:` frontmatter is the auto-load trigger

Narrow descriptions prevent memory pollution. Example of correct narrowness:

```yaml
description: PostgreSQL SQL-level design and tuning — JSONB, partial/expression
indexes, partitioning, EXPLAIN, isolation levels, connection pooling. Use when
designing Postgres schemas or debugging Postgres query performance. Complements
the per-stack ORM skill and database-migrations.
```

Wrong (too broad):
```yaml
description: PostgreSQL patterns
```

### No content duplication across skills

When a topic is owned by an existing skill, the new one **cross-references** it via "See Also". Example: `postgres-patterns §12` (SQL injection PG-specifics) explicitly defers generic SQL-injection rules to `security-baseline §A03`.

### Versioned skills

Every `SKILL.md` MUST have `version:` in frontmatter. The `migrate` subcommand uses `semver` to detect drift between installed and bundled skills. Bumping a skill's `version:` is a breaking change for existing projects (they get the upgrade notice).

---

## Release Process

1. Edit `src/`, `stacks/`, `templates/` as needed.
2. Bump `package.json` `version` (semver: feat=minor, fix=patch, breaking=major).
3. Single commit titled `<type>: <summary> — vX.Y.Z`. The auto-release workflow uses the title as the GitHub Release title.
4. `git push origin main`. **Do not ask to commit/publish** after a versioned change (memory `execute-ship-ops` 1.5 — standing order 2026-08-19).
5. `auto-release.yml` detects the version change, builds via `npm ci && npm run build`, creates the tag/release, and runs `npm publish`. Total runtime ~17–25s.
6. Verify via `npm view start-vibing-stacks version` (may take a moment to propagate the local cache; `curl https://registry.npmjs.org/start-vibing-stacks/latest` is authoritative).

`dist/` is **gitignored** but **shipped to npm** via `package.json#files: ["dist/", ...]` and the `prepublishOnly` build hook. Do not commit it.

To opt out of release on a commit (e.g., docs-only): include `[skip release]` in the commit body. To skip if version unchanged: handled automatically.

---

## Quality Gates

```bash
npm run build   # tsc strict — MUST pass
npm test        # 13 offline suites (prompt-router, multi-instance, repo-lint, setup-migrate, package-security, library-recommendations, memory-optimization, sessions-ui, compaction, skill-sync-platform, cursor-codex-doctor, flow-simulation, model-behavior-eval)
```

Manual smoke test before release:
```bash
mkdir /tmp/svs-test && cd /tmp/svs-test && npm init -y
node /path/to/start-vibing-stacks/dist/index.js
```

---

## FORBIDDEN

| Action | Reason |
|---|---|
| Relative paths in generated hook commands | Breaks when Claude's CWD is a subfolder (cost us a v2.7.4 patch) |
| Editing `dist/` by hand | Gets clobbered by next `npm run build` |
| Committing `dist/` | gitignored; CI builds fresh on release |
| Adding a `_shared/` skill that duplicates topic of existing one | Memory bloat; agents see two sources, pick wrong one |
| Skipping `version:` in a new `SKILL.md` | `migrate` subcommand can't track drift |
| Stack-specific code in `_shared/skills/` | Polyglot only; show multi-language examples |
| Bumping major without checking `migrate` impact on existing users | Forces full re-setup |
| `git push --force` on `main` | Breaks the auto-release flow if a tag was created |
| Hardcoding absolute paths to `/Users/...` in shipped code | Won't work on other machines / CI |
| Verbose comments narrating obvious code | Same rule as everywhere — comments explain *why*, not *what* |

---

## Configuration

- `package.json` — version source of truth; `files` allowlist for npm
- `tsconfig.json` — strict mode, ESM, `dist/` outDir
- `.npmignore` — defense in depth against shipping source/secrets
- `stacks/{stack}/stack.json` — declares frameworks, databases, skills, qualityGates, requirements per stack
- `stacks/_shared/config/mcp-servers.json` — base MCP server set (context7, sequential-thinking, memory, etc.)

---

## NRY (Never Repeat Yourself)

- **Relative paths in hook commands** — always `$CLAUDE_PROJECT_DIR` for project hooks, `$HOME` for user-global hooks; test from a subdir CWD.
- **Skipping build / manual GitHub Releases** — `prepublishOnly` builds; `auto-release.yml` handles tag/release/npm publish from `package.json` bump.
- **Forgetting `version:` bumps** — bump `SKILL.md` `version:` and hook `@sv-version:` so `migrate` surfaces changes.
- **Trusting `manualChunks` / `splitChunks` silently** — entry chunks override grouping silently; ship manifest cross-check validators (e.g. `check-vite-manifest.mjs`).
- **Multi-instance file stomping & mixed commits** — `.claude/state/` uses atomic writes (`.tmp` + `rename`); never run `git add -A` in shared trees — commit via `/commit-mine` or `scope.ts commit`.
- **`## Recent Changes` LIFO & chain renames** — PREPEND only (cap 10), never edit peers' entries; any rename across CLAUDE.md/hooks requires `rg` audit and bumping `commit-manager → documenter → domain-updater` together.
- **`migrate` completeness & skill companions** — every shipped hook/command/target/runtime artefact must be reachable via idempotent `migrate --apply`, and `copySkillBundle` must ship companion files (skipping only `domains/`, `cache/`, `_index.json`).
- **Cursor/Codex target schemas** — `.cursor/mcp.json` requires `${env:VAR}` / `${workspaceFolder}` / `npx -y` and NO `"type": "http"` on remote servers; `.codex/hooks.json` forbids `"decision": "approve"` on Stop; all target merges must preserve user entries.

---

## Setup Notes (this repo's own dev environment)

This repo intentionally does **not** install its own generated `.claude/` (would be circular). The `.claude/settings.local.json` exists for local plugin enablement only.

## Project Standards

- **Runtime:** Node.js ≥ 20.0.0 (cross-platform: macOS, Linux/WSL, Windows)
- **Language:** TypeScript strict mode (`ES2022` ESM)
- **CI:** `.github/workflows/ci.yml` runs `npm ci && npm run build && npm test` on Ubuntu, macOS, and Windows; `auto-release.yml` gates npm publish on `npm test`.

