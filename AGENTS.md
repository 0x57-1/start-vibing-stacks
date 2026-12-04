---
svs-version: 2.0.0
generated-by: start-vibing-stacks
targets: kimi, grok, cursor
---

# start-vibing-stacks — AGENTS.md

> Shared project instructions for **Kimi Code**, **Grok**, and tools that read `AGENTS.md`.
> Claude Code prefers `CLAUDE.md` + `.claude/memories/`. Keep both in sync via
> `npx --yes start-vibing-stacks@latest migrate --apply`.

## 30 Seconds Overview

CLI tool published to npm as `start-vibing-stacks`. Generates a complete `.claude/` setup (agents, skills, hooks, commands, configs) and `CLAUDE.md` for a target project, parametrized by stack (PHP / Node.js / Python / React Native / macOS) across macOS, Linux/WSL, and Windows. Auto-detects existing project standards and ships a `migrate` subcommand that diffs and upgrades installed skills, hooks, and agents.

Run via `npx --yes start-vibing-stacks@latest` — no install required.

## Stack

| Component | Technology |
|---|---|
| Runtime | Node.js ≥ 20 (macOS, Linux/WSL, Windows) |
| Language | TypeScript **strict mode** |
| Build | `tsc` → `dist/` (ESM) |
| Distribution | npm package; `bin: dist/index.js` |
| CLI deps | `chalk`, `inquirer`, `ora`, `semver` |
| Test | `npm test` (7 offline suites + 3-OS GitHub Actions CI matrix) |
| Release | GitHub Actions: `auto-release.yml` (push to main with `package.json` bump → test → release → `npm publish`) |

## Recent Changes (mirrored from CLAUDE.md)

### 2026-12-04 · main · v3.3.0
Added `crypto-post-quantum` (v1.0.0) and `apple-security` (v1.0.0) skills, updated
2026 crypto/JWT CVEs (`PyJWT`, `python-jose`, `cryptography`, `@fastify/jwt`,
`expo-jwt`, OpenSSL 3.5.10+), hardened crypto rules across all 5 stacks (keyed
blind indexes, 256-bit AEAD, Argon2id 64 MiB, PQ TLS 1.3 `X25519MLKEM768`,
ML-KEM/ML-DSA/SLH-DSA), and wired on-demand crypto routing in `prompt-router.ts`.

### 2026-12-04 · main · v3.2.2
Re-enabled `auto-release.yml` with `workflow_dispatch`, updated `package.json`
author social link (`x.com/0x57_1`), and verified public release & 3-OS CI badges.

### 2026-12-04 · main · v3.2.1
Fixed Windows CRLF (`\r\n`) frontmatter parsing across `migrate.ts`, target
exporters, and `test/repo-lint.test.ts` so all 3 OS runners (Ubuntu, macOS,
Windows) pass CI cleanly.

### 2026-12-04 · main · v3.2.0
Removed personal/niche packs & memories and scrubbed all private host/project names;
added `skill-authoring-sync.md` + bidirectional custom skill auto-sync (`skill-sync.ts`)
across Claude/Grok/Kimi; added cross-OS support (`src/platform.ts` for macOS/Linux/WSL/Windows)
and 3-OS GitHub Actions CI + release test gate.

### 2026-12-04 · main · v3.1.1
Replaced right-bordered terminal boxes with open-right panels (`┃`, `┌─`, `│`,
`└─`) in `src/ui.ts` and `README.md` so emoji widths never misalign on GitHub or
in any terminal emulator.

### 2026-12-04 · main · v3.1.0
Retired unused meta-agents (7 operational agents across Claude/Grok/Kimi), upgraded
`claude-md-compactor` to Dec-2026 practices, and shipped cross-CLI long-session
compaction (Claude `PreCompact` stdout guidance + `PostCompact`, Grok 75% threshold
+ memory, Kimi `[loop_control]` headroom, one-shot `UserPromptSubmit` restore).

### 2026-12-04 · main · v3.0.0
Major release: zero-latency `prompt-router`, lean boot memories, cross-model
multi-instance leases & handoffs, Dec 2026 5-stack security & architecture refresh,
rebuilt ~100 ms CLI/session picker UX, and complete GitHub README overhaul.

### 2026-12-04 · main · v2.134.0
Rebuilt CLI terminal UX & session picker: fast head/tail transcript reader
(~100 ms), real `/rename` (`custom-title`) & `agent-name` names, synthetic hook &
subagent filtering, live active dots, newest-first order, unified single-picker
layout, and ANSI-safe rounded boxes.

### 2026-12-04 · main · v2.133.0
Replaced remote `jev-judge` with zero-latency `prompt-router.ts`; trimmed Claude boot
memories (~143 KB → ~24 KB critical + on-demand routing); hardened Claude/Grok/Kimi
file leases + `handoffs.jsonl` + `_index.json` multi-instance guard; fixed Grok/Kimi
stack-skill & agent parity; added RN/macOS security workflows+scripts & 4 test suites.

### 2026-12-04 · main · v2.132.0
All 5 stacks hardened: PHP precompiled React SPA + async Axios (no Inertia SSR)
& Octane/Auditable/CSP fixes; Next 16 `proxy.ts`/`'use cache'` & Tailwind v4
dark mode; Python SSRF/IDOR/Django 6/argon2; Apple/Expo AI + Metal 4 + MLX Swift
+ `sqlite-vec` hybrid search + UIKit/AppKit + Expo SDK 58.

<!-- SVS:POLICY-PACK:START -->
# Shared policy pack (Kimi / Grok / Cursor)

Condensed always-on engineering rules from `start-vibing-stacks` memories. Claude Code loads
`.claude/memories/*`; this pack keeps Kimi, Grok, and Cursor aligned with the same workflow.

## Hard limits (always win)

| Forbidden | Why |
|---|---|
| Phishing, impersonation, or credential harvesting | Abuse prevention |
| Unauthorized active scanning or exploitation of third-party systems | Security assessment limits |
| Bypassing model safety or verification controls | Policy boundary |
| Committing secrets, tokens, or `.env` values into git or public env vars | Secret exposure |

## Engineering rules

- **Verify before claiming:** read/grep files and run checks before asserting pass/fail; execute all parts of multi-part requests without stalling.
- **Multi-instance & main-only ship:** multiple CLIs share one working tree and HEAD. Stay on `main` for releases; commit only your session's files via `scope.ts commit` (never `git add -A`). Use `/svs-peers` and `.claude/state/handoffs.jsonl` to coordinate across Claude, Grok, and Kimi.
- **Custom project skills (auto-synced across CLIs):** when the user asks to save a reusable pattern/workflow as a skill — or after solving a recurring project-specific task worth capturing — create `.claude/skills/<slug>/SKILL.md` (or `.grok/skills/<slug>/SKILL.md` / `.kimi-code/skills/<slug>/SKILL.md`) with valid YAML frontmatter (`name`, narrow `description`, `version: 1.0.0`) and critical rules at the **top** (post-compact safe). The SVS `post-tool-use` hook automatically mirrors the skill directory across Claude, Grok, and Kimi and logs a peer handoff so parallel sessions immediately pick it up. Never delete user-created skills on migrate.
- **Local UI verification (php / nodejs / python):** run headless Chromium via Playwright on `127.0.0.1` before finishing web UI changes. PHP with `resources/js`: `php artisan serve --host=127.0.0.1 --port=8000` + `npm run dev -- --host 127.0.0.1 --port 5173`. React Native uses Jest + RNTL; macOS uses `xcodebuild`. Never browse third-party sites in the verification harness.
- **React / Laravel UI:** read project `design-system` first (copy per target — never symlink, never delete on migrate). Apply CSS-first tokens → recipe `.js` → `<Button variant size>`. On Laravel, prefer a **precompiled Vite React SPA** fetching async data via Axios from secured `routes/api.php` endpoints (no Inertia SSR server; client-side `Inertia::render` optional). Keep services and jobs under `app/Services/<Domain>/` and `app/Jobs/<Domain>/`, and run `node scripts/check-laravel-layout.mjs`. Current floors: React ≥ 19.3.1, Tailwind ≥ 4.3, Axios ≥ 1.21.0 (`allowAbsoluteUrls: false`).
- **Expo / React Native:** native `View`/`Text`, Expo Router, SecureStore, TanStack Query, Zod, Jest + RNTL. No secrets in `EXPO_PUBLIC_*`.
- **macOS / Apple:** SwiftUI + AppKit/UIKit, SwiftData/GRDB + `sqlite-vec` + FTS5, Metal 4, MLX Swift / FoundationModels, `xcodebuild` tests, entitlement checks.
- **Security review & Post-Quantum Crypto:** defensive OWASP/CWE review of owned code only. Check `security-baseline/cve-watchlist.md` on lockfile hit. Prefer hybrid PQC (TLS 1.3 `X25519MLKEM768`, `ML-KEM`/`ML-DSA`/`SLH-DSA`, 256-bit AEAD, Argon2id, crypto-agile envelopes — see `crypto-post-quantum`); forbid AES-128 (`Fernet`), unkeyed blind indexes, and non-constant-time MAC compares. `security-auditor` VETO applies to CRIT/HIGH findings.
- **Grok finalize & subagents:** one `documenter` spawn (`why=` `slug=` `gotcha=` if any) stamps `codebase-knowledge` domains + prepends `CLAUDE.md ## Recent Changes` + Attention crumb. `capability_mode: all`, `background: true`, `isolation: none`, do not pass `reasoning_effort` or `model` on spawn; writer roles pin `low`. Parent-inline when ≤ 5 files. Do not `--push` C1 before documenter; push after C2 on `main`.

## MCP discovery & migration (Kimi / Grok / Cursor)

When MCP tools are missing in this session, find and sync them via:

```bash
npx --yes start-vibing-stacks@latest migrate --apply
```

`migrate` merges `~/.claude.json` with project `.claude/` configs before writing target side-cars. Drop consumer connectors (Gmail / Calendar / Drive); keep Vercel / Next DevTools MCP only on `nodejs` stacks.

| Target | File |
|---|---|
| Kimi | `.kimi-code/mcp.json` (`{ "mcpServers": { … } }`) |
| Grok | `.grok/config.toml` (`# SVS:MCP:START` … `# SVS:MCP:END`) |
| Cursor | `.cursor/mcp.json` |

Merge without wiping unrelated servers. Never paste API keys into chat. Full guide: `.claude/memories/multi-target-mcp-discovery.md`.

## Claude parity

Full memories live under `.claude/memories/` (auto-loaded via Claude `settings.json`).
After `npx --yes start-vibing-stacks@latest migrate --apply`, `AGENTS.md` stays synced automatically.
<!-- SVS:POLICY-PACK:END -->

## See also

- `CLAUDE.md` — full Claude Code project rules
- `.claude/memories/` — detailed always-on Claude memories (Read on demand from Kimi/Grok)
- `.kimi-code/skills/` — same curated set as `.grok/skills/`, plus Kimi `svs-policy`, `svs-dev-process`, `svs-document`, `svs-memory-index`
- `.claude/memories/skill-authoring-sync.md` — custom project skill creation & automatic cross-CLI sync
- `.claude/memories/multi-target-mcp-discovery.md` — find/migrate MCP → Kimi/Grok/Cursor
- `.claude/config/mcp-active.json` — Claude MCP source for `migrate --apply`
- `.claude/config/svs-manifest.json` — package/target freshness
- `.grok/skills/svs-dev-process/SKILL.md` — same process as a Grok-native skill
