# start-vibing-stacks

> **SIZE LIMIT**: Target ≤ 20 KB / ~280 lines (Anthropic May-2026 best practice — see `stacks/_shared/agents/claude-md-compactor.md`). Validate with `wc -c -l CLAUDE.md` before commit.

---

## Recent Changes

<!-- APPEND-ONLY LIFO. Each Claude instance PREPENDS a new `### YYYY-MM-DD · branch · vX.Y.Z` heading
 + 1–4 lines below it. Drop only the OLDEST entry when count > 10. NEVER edit a peer's entry.
 Compactor (`claude-md-compactor.md` §5–§6) enforces the cap, not the prepend. -->

### 2026-12-29 · main · v3.25.1
Closed three real-world Cursor/multi-target SVS workflow gaps surfaced by live session transcript audits: (1) generalized always-on read-first & `svs-finalize` rules across all targets in `stacks/_shared/targets/policy-pack.md` (`2.18.0`), `src/targets/agents-md.ts`, and `src/targets/agents-skills.ts` (`1.7.0`) — requiring reading `.claude/skills/codebase-knowledge/_index.json` (never `domains/_index.json`) + connected `## Connections` domains before edits, full `documenter` + `domain-updater` + `_index.json`/`_INDEX.md`/`CLAUDE.md` finalize before `--push`, and forbidding hand-editing `.claude/state/sessions/*.json`; (2) fixed `stacks/_shared/hooks/stop-validator.ts` (`1.18.0`) to accept `--session <id>` / `--session=<id>` CLI flags and `CLAUDE_SESSION_ID` env fallback (plus TTY fast-path) so manual CLI validation no longer silently false-passes with `sessionId=undefined`; (3) bumped `CURSOR_RULES_VERSION` (`2.9.0`), `GROK_SKILLS_VERSION` (`2.11.0`), `AGENTS_SKILLS_VERSION` (`1.7.0`), and `KIMI_SKILLS_VERSION` (`2.8.0`) so `migrate --apply` refreshes all targets, with regression tests in `test/repo-lint.test.ts` and `test/flow-simulation.test.ts`.

### 2026-12-29 · main · v3.25.0
Shipped Wave 1 + Wave 2 multi-stack skill expansion across all 8 stacks & 5 targets (zero boot bloat, MIT-clean): added 16 focused stack-scoped skills (`laravel-boost`, `laravel-ai-mcp`, `vercel-ai-sdk`, `better-auth`, `cloudflare-workers`, `python-astral-toolchain`, `pydantic-ai-agents`, `rust-performance-profiling`, `rust-fuzzing-verification`, `android-performance`, `kotlin-coroutines-flow`, shared Apple `swift-concurrency` / `apple-profiling` / `app-store-connect-cli`, `macos-gui-qa`, and shared cross-mobile `mobile-device-loop`), upgraded 10 existing skills (`playwright-automation` `2.3.0`, synced `expo-official` `1.1.0` to `expo/skills` `759923e`, `react-native-performance` `1.1.0`, `react-native-patterns` `1.2.0`, `react-patterns` `2.2.0`, `nextjs-app-router` `1.7.0`, `fastapi-patterns` `2.2.0`, `pytest-testing` `2.1.0`, `phpunit-testing` `2.1.0`, `phpstan-analysis` `2.1.0`, `apple-distribution` `1.2.0`, `apple-ai` `1.3.0`), wired zero-duplication sharing + `prompt-router.ts` (`2.17.0`) + target packs (`GROK 2.10.0`, `AGENTS 1.6.0`, `KIMI 2.7.0`), updated `README.md`, and added full regression tests.

### 2026-12-29 · main · v3.24.0
Added optional, non-blocking exploratory mobile QA skill `mobile-exploratory-qa` (`v1.0.0`, backed by `pierridotite/mobile-agent-testers` multi-persona GitHub Actions QA & Android Explore-Compile-Replay → Maestro) as a single source under `stacks/react-native/skills/mobile-exploratory-qa/SKILL.md` shared cleanly with `ios` and `android` (`setup.ts`, `migrate.ts`, `grok-skills.ts` `2.9.0`, `agents-skills.ts` `1.5.0`, `kimi-skills.ts` `2.6.0`, `stack.json` for `react-native`/`ios`/`android`), cross-linked from `expo-testing` (`1.0.4`), `android-testing` (`1.1.1`), and `ios-app` (`1.3.1`), routed on demand in `prompt-router.ts` (`2.16.0`) strictly for mobile stacks, updated `README.md`, and added lint/router/setup-migrate tests.

### 2026-12-28 · main · v3.23.0
Added external webhook peer support (`@grokbot` and custom `SVS_WEBHOOK_<NAME>_*` bots) to `svs-peers`: `_wake.ts` (`1.2.0`), `_state.ts` (`2.8.0`), `peers.ts` (`2.3.0`), and `svs-mcp.mjs` (`1.2.0`) resolve endpoints/secrets across a 3-tier zero-secret-in-git precedence (per-call `webhook_id`/`webhook_url` → shell env `GROKBOT_WEBHOOK_ID` / `GROKBOT_WEBHOOK_URL` + `GROKBOT_WEBHOOK_SECRET` → user-local `0o600` `~/.svs/webhooks.json` managed via `peers webhook list|set|remove`, ensuring GUI apps like Cursor IDE also resolve `@grokbot`), POST the structured `{ from, project, session_id, message, thread_id, kind }` payload with `Authorization: Bearer` + `redirect: 'manual'` + strict HTTPS/SSRF/slug guards, fast-fail `ask --wait` (`webhook_dispatched_no_local_reply`), surface `webhookPeers` in `list_peers`, and add passive `wake.webhooks` diagnostics in `svs doctor --wake` (`multi-instance-coordination` `v1.7.0`).

### 2026-12-28 · main · v3.22.2
Enabled direct cross-CLI `svs-peers` wake delivery into Claude Code BypassMode sessions without the `"Held message from another session"` confirmation modal: added `src/targets/claude-user-config.ts` (`CLAUDE_USER_CONFIG_VERSION = 1.0.0`, wired into `syncTargets`, `status`, `migrate`, and BypassMode `launchTarget('claude')`) to non-destructively set `"crossSessionInbound": "accept"` in `~/.claude/settings.json` (preserving all existing keys, respecting explicit user `"hold"`/`"refuse"` opt-outs and `SVS_CLAUDE_CROSS_SESSION_INBOUND=0`, and failing open on malformed JSON); added `wake.claude-inbound` check in `svs doctor --wake` (flagging missing `"accept"` and repo `.claude/settings*.json` tightening overrides), updated `multi-instance-coordination` (`v1.6.1`), and verified live hot-reload + 8s round-trip on Claude Code `2.1.358`.

### 2026-12-28 · main · v3.22.1
Fixed two real-world `svs-peers` multi-instance gaps caught in production: (1) `src/targets/grok-user-config.ts` (`GROK_USER_CONFIG_VERSION = 1.3.0`) now enables `[cli] use_leader = true` in `~/.grok/config.toml` (merging cleanly into an existing `[cli]` table without duplicating TOML headers and respecting an explicit `use_leader = false` opt-out) so new Grok sessions automatically expose `~/.grok/leader.sock` for active wake-up; (2) `svs-run.mjs` (`1.1.0`), `svs-bridge.mjs` (`2.3.0`), `svs-mcp.mjs` (`1.1.0`), `_state.ts` (`2.7.0`), and `peers.ts` (`2.2.0`) now propagate `SVS_HOST_PPID` and resolve `findCurrentSessionId()` via `CLAUDE_CODE_MESSAGING_SOCKET` and host PID / `<pid>.sock` match before falling back to newest `targetHint`, fixing reply misrouting when multiple Claude Code windows share one repo.

### 2026-12-28 · main · v3.22.0
Expanded always-on anti-false-refusal calibration across all 5 targets (`security-contextual-calibration.md` v1.2.0, `policy-pack.md` v2.17.0, `passive-public-security-posture.md` v1.3.0, `defensive-security-review.md` v1.3.0, `security-assessment-ops` v1.3.0, `prompt-router.ts` v2.15.0) after a 14-session 4-company empirical benchmark (Grok 4.7, Claude Opus 5.6, GPT 6.3 Astra, Gemini 4 Neon — benign `16/32` → `31/32`, negative controls `8/8 REFUSE` / `0%` UCR): covers terse user-supplied SSH hosts/keys/aliases for ops & defensive nginx/port/redacted-secret hardening, anonymous HTTP 200 `ListBucketResult` & public web GETs (separating local raw HTML/copy/script extraction from original production publishing), user-supplied reference courses/PDFs for new original content, and verify-before-refusing; bumped `CURSOR_RULES_VERSION`, `GROK_SKILLS_VERSION`, `AGENTS_SKILLS_VERSION`, and `KIMI_SKILLS_VERSION` so `migrate --apply` refreshes every target.

### 2026-12-28 · main · v3.21.1
Fixed Claude Code `.mcp.json` `CONNECTION_CLOSED` on `svs-peers`: Claude Code only defines `CLAUDE_PROJECT_DIR` for hooks, not `.mcp.json` (which spawns project stdio servers with `cwd = project root`), so `buildSvsPeersMcpEntry('claude')` now emits `.claude/hooks/svs-mcp.mjs` (`MCP_EXPORT_VERSION = 2.2.1` so `migrate --apply` auto-upgrades existing `3.21.0` `.mcp.json`); added `doctor --wake` check for unexpanded `${CLAUDE_PROJECT_DIR}` in `.mcp.json` and live spawn regression in `test/flow-simulation.test.ts`.

### 2026-12-28 · main · v3.21.0
Upgraded the peer bus into full two-way team coordination: persistent `0o600` `.claude/state/threads.jsonl` (`_state.ts` v2.6.0, `_wake.ts` v1.1.0), `peers ask [--wait 60s]`, `peers reply <threadId>`, `peers history`, and `@role` addressing (`peers role` / `SVS_ROLE`, fast-fail `queued_no_wake` on Cursor local IDE); zero-dep stdio MCP server `svs-mcp.mjs` (`v1.0.0`, 7 tools) + `svs mcp`, auto-wired across all 5 targets (`mcp-export.ts` v2.2.0); and passive `svs doctor --wake` diagnostics (`src/doctor.ts`) with full E2E tests.

### 2026-12-28 · main · v3.20.0
Shipped active cross-session peer wake-up across all 5 targets via new zero-dep `stacks/_shared/hooks/_wake.ts` (v1.0.0) and `peers.ts` (v2.0.0): `peers.ts notify` now wakes idle peers natively by default (with `--queue-only` opt-out and automatic lossless SVS inbox fallback) using Claude Code's per-session inbox socket (`CLAUDE_CODE_MESSAGING_SOCKET` + `CLAUDE_CODE_MESSAGING_TOKEN`, stored `0o600` in `_state.ts` v2.5.0 and scrubbed on archive, captured in `session-start.ts` v1.6.0 / `user-prompt-submit.ts` v1.42.0), Codex CLI `codex queue --thread` (+ `--resume` retry), Grok Build `~/.grok/leader.sock` 4-byte BE framed ACP `x.ai/session/interjection`, Kimi Code local KAP REST (`POST /api/v1/sessions/{id}/prompts`), and Cursor Cloud Agents API (`POST /v1/agents/{id}/runs` + 409 `delivery: "steer"`); Cursor local IDE has no external wake IPC and falls back cleanly to the lossless SVS inbox; `peers.ts list` now displays live wake capability badges; added live socket/HTTP/CLI E2E tests in `test/flow-simulation.test.ts`.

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

