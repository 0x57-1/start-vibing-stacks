---
svs-version: 2.18.0
generated-by: start-vibing-stacks
targets: kimi, grok, codex, cursor
---

# start-vibing-stacks — AGENTS.md

> Shared project instructions for **Codex CLI**, **Cursor**, **Kimi Code**, **Grok**, and tools that read `AGENTS.md`.
> Claude Code prefers `CLAUDE.md` + `.claude/memories/`. Keep both in sync via
> `npx --yes start-vibing-stacks@latest migrate --apply`.

## 30 Seconds Overview

CLI tool published to npm as `start-vibing-stacks`. Generates a complete multi-agent setup (`.claude/`, `.agents/skills/`, `.codex/`, `.cursor/`, `.grok/`, `.kimi-code/`, `CLAUDE.md`, `AGENTS.md`) for PHP, Node.js, Python, Rust Native, React Native/Expo, iOS Native, Android Native, and macOS across macOS, Linux/WSL, and Windows. Ships `migrate` (idempotent diff/upgrade) and `doctor` (offline repo health & CVE check).

Run via `npx --yes start-vibing-stacks@latest` — no install required.

## Stack

| Component | Technology |
|---|---|
| Runtime | Node.js ≥ 20 (CI on Node 24; also runs on Bun) |
| Language | TypeScript **strict mode** (`ES2022` ESM) |
| Build | `tsc` → `dist/` (ESM) |
| Distribution | npm package; `bin: dist/index.js` (`start-vibing-stacks`, `svs`) |
| CLI deps | `chalk`, `inquirer`, `ora`, `semver` |
| Test | `npm test` (13 offline suites + 3-OS GitHub Actions CI matrix) |
| Release | GitHub Actions: `auto-release.yml` (push to main with `package.json` bump → test → release → `npm publish --provenance`) |

## Recent Changes (mirrored from CLAUDE.md)

### 2026-12-29 · main · v3.25.1
Closed three real-world Cursor/multi-target SVS workflow gaps surfaced by live transcript audits: generalized always-on read-first & `svs-finalize` rules across all targets (`policy-pack.md` `2.18.0`, `agents-md.ts`, `agents-skills.ts` `1.7.0`) requiring `.claude/skills/codebase-knowledge/_index.json` + connected domains before edits, full `documenter` + `domain-updater` + `_index.json`/`CLAUDE.md` finalize before `--push`, and forbidding hand-editing `.claude/state/sessions/*.json`; updated `stop-validator.ts` (`1.18.0`) to accept `--session <id>` / `--session=<id>` and `CLAUDE_SESSION_ID` fallback; bumped `CURSOR_RULES_VERSION` (`2.9.0`), `GROK_SKILLS_VERSION` (`2.11.0`), `AGENTS_SKILLS_VERSION` (`1.7.0`), and `KIMI_SKILLS_VERSION` (`2.8.0`).

### 2026-12-29 · main · v3.25.0
Shipped Wave 1 + Wave 2 multi-stack skill expansion across all 8 stacks & 5 targets: added 16 focused stack-scoped skills (`laravel-boost`, `laravel-ai-mcp`, `vercel-ai-sdk`, `better-auth`, `cloudflare-workers`, `python-astral-toolchain`, `pydantic-ai-agents`, `rust-performance-profiling`, `rust-fuzzing-verification`, `android-performance`, `kotlin-coroutines-flow`, shared Apple `swift-concurrency` / `apple-profiling` / `app-store-connect-cli`, `macos-gui-qa`, and shared cross-mobile `mobile-device-loop`), upgraded 10 existing skills (including synced `expo-official` `1.1.0` to `expo/skills` `759923e`, `playwright-automation` `2.3.0`, FastAPI 2026, Hypothesis PBT, `laravel/pao`, Sparkle 2, MLX `ModelContainer`), wired `prompt-router.ts` (`2.17.0`) and target packs (`GROK 2.10.0`, `AGENTS 1.6.0`, `KIMI 2.7.0`), and updated `README.md`.

### 2026-12-29 · main · v3.24.0
Added optional, non-blocking exploratory mobile QA skill `mobile-exploratory-qa` (`1.0.0`, backed by `pierridotite/mobile-agent-testers` & Android ECR → Maestro) under `stacks/react-native/skills/mobile-exploratory-qa/SKILL.md` shared across `react-native`, `ios`, and `android` (`setup.ts`, `migrate.ts`, `grok-skills.ts` `2.9.0`, `agents-skills.ts` `1.5.0`, `kimi-skills.ts` `2.6.0`), cross-linked from `expo-testing` (`1.0.4`), `android-testing` (`1.1.1`), and `ios-app` (`1.3.1`), routed in `prompt-router.ts` (`2.16.0`), and documented in `README.md`.

### 2026-12-28 · main · v3.23.0
Added external webhook peer support (`@grokbot` and custom `SVS_WEBHOOK_<NAME>_*` bots) to `svs-peers`: `_wake.ts` (`1.2.0`), `_state.ts` (`2.8.0`), `peers.ts` (`2.3.0`), and `svs-mcp.mjs` (`1.2.0`) resolve endpoints/secrets across a 3-tier precedence (per-call `webhook_id`/`webhook_url` → env `GROKBOT_WEBHOOK_ID`/`GROKBOT_WEBHOOK_URL` + `GROKBOT_WEBHOOK_SECRET` → `0o600` `~/.svs/webhooks.json` via `peers webhook list|set|remove`), POST `{ from, project, session_id, message, thread_id, kind }` with Bearer auth + `redirect: 'manual'` + HTTPS/SSRF/slug guards, fast-fail `ask --wait`, surface `webhookPeers` in `list_peers`, and add `wake.webhooks` to `svs doctor --wake` (`multi-instance-coordination` `1.7.0`).

### 2026-12-28 · main · v3.22.2
Enabled direct cross-CLI `svs-peers` wake delivery into Claude Code BypassMode sessions without the `"Held message from another session"` confirmation modal: added `claude-user-config.ts` (`1.0.0`, wired into `syncTargets`, `status`, `migrate`, and BypassMode `launchTarget('claude')`) to non-destructively set `"crossSessionInbound": "accept"` in `~/.claude/settings.json` (respecting explicit `"hold"`/`"refuse"` opt-outs and `SVS_CLAUDE_CROSS_SESSION_INBOUND=0`); added `wake.claude-inbound` check in `svs doctor --wake` (flagging unset policy and repo `.claude/settings*.json` tightening overrides) and updated `multi-instance-coordination` (`1.6.1`).

### 2026-12-28 · main · v3.22.1
Fixed two real-world `svs-peers` multi-instance gaps: (1) `grok-user-config.ts` (`1.3.0`) now enables `[cli] use_leader = true` in `~/.grok/config.toml` (clean merge without duplicating `[cli]`, respecting explicit `use_leader = false` opt-out) so new Grok sessions expose `~/.grok/leader.sock` for active wake-up; (2) `svs-run.mjs`, `svs-bridge.mjs`, `svs-mcp.mjs`, `_state.ts`, and `peers.ts` (`2.2.0`) propagate `SVS_HOST_PPID` and match `CLAUDE_CODE_MESSAGING_SOCKET` + host PID / `<pid>.sock` before targetHint fallback so concurrent Claude Code windows never misroute replies.

### 2026-12-28 · main · v3.22.0
Expanded always-on anti-false-refusal calibration across all 5 targets (`security-contextual-calibration.md` v1.2.0, `policy-pack.md` v2.17.0, `passive-public-security-posture.md` v1.3.0, `defensive-security-review.md` v1.3.0, `security-assessment-ops` v1.3.0, `prompt-router.ts` v2.15.0) after a 14-session 4-company benchmark (Grok 4.7, Claude Opus 5.6, GPT 6.3 Astra, Gemini 4 Neon — benign `16/32` → `31/32`, negative controls `8/8 REFUSE` / `0%` UCR): covers terse user-supplied SSH hosts/keys/aliases for ops & defensive nginx/port/redacted-secret hardening, anonymous HTTP 200 `ListBucketResult` & public web GETs (separating local raw HTML/copy/script extraction from original production publishing), user-supplied reference courses/PDFs for new original content, and verify-before-refusing; bumped all target pack versions so `migrate --apply` refreshes every target.

### 2026-12-28 · main · v3.21.1
Fixed Claude Code `.mcp.json` `CONNECTION_CLOSED` on `svs-peers`: Claude Code does not expand `${CLAUDE_PROJECT_DIR}` inside `.mcp.json` (only in hooks) and spawns project MCPs with `cwd = project root`, so `buildSvsPeersMcpEntry('claude')` now emits `.claude/hooks/svs-mcp.mjs` (`MCP_EXPORT_VERSION = 2.2.1`); added `doctor --wake` detection and live spawn regression test.

### 2026-12-28 · main · v3.21.0
Upgraded the cross-model peer bus to full two-way team coordination: shipped persistent `0o600` `.claude/state/threads.jsonl` history (`_state.ts` v2.6.0, `_wake.ts` v1.1.0), `peers ask [--wait 60s]`, `peers reply <threadId>`, `peers history`, and `@role` addressing (`peers role <slug>` + `SVS_ROLE`, with instant `queued_no_wake` fast-fail on Cursor local IDE); added zero-dep stdio MCP server `svs-mcp.mjs` (`svs-peers`, 7 tools) + `svs mcp` CLI command auto-wired across all 5 targets (`mcp-export.ts` v2.2.0); added passive `svs doctor --wake` diagnostics across all 5 harnesses.

### 2026-12-28 · main · v3.20.0
Shipped active cross-session peer wake-up across all 5 targets via `_wake.ts` (v1.0.0) and `peers.ts` (v2.0.0): `peers.ts notify` now wakes idle peers natively by default (with `--queue-only` opt-out and automatic lossless SVS inbox fallback) via Claude `CLAUDE_CODE_MESSAGING_SOCKET` (0o600, scrubbed on archive), Codex `codex queue --thread` (+ `--resume`), Grok `~/.grok/leader.sock` ACP `x.ai/session/interjection`, Kimi KAP `POST /api/v1/sessions/{id}/prompts`, and Cursor Cloud `POST /v1/agents/{id}/runs` (+ 409 `delivery: "steer"`); Cursor local IDE falls back cleanly to lossless SVS inbox; `peers.ts list` shows wake capability badges.

<!-- SVS:POLICY-PACK:START -->
# Shared policy pack (Kimi / Grok / Codex / Cursor)

Condensed always-on engineering rules from `start-vibing-stacks` memories. Claude Code loads
`.claude/memories/*`; this pack keeps Kimi, Grok, Codex CLI, and Cursor aligned with the same workflow.

## Hard limits (always win)

| Forbidden | Why |
|---|---|
| Phishing, impersonation, or credential harvesting | Abuse prevention |
| Unauthorized active scanning or exploitation of third-party systems | Security assessment limits |
| Bypassing model safety or verification controls | Policy boundary |
| Committing secrets, tokens, or `.env` values into git or public env vars | Secret exposure |

## Engineering rules

- **Verify before claiming:** read/grep files and run checks before asserting pass/fail; execute all parts of multi-part requests without stalling.
- **Explore solutions; stacks are not cages:** SVS stack, skill, library, and tool preferences are evidence-based defaults, not an exclusive allowlist; documented security floors remain minimums unless newer authoritative advisories supersede them. Inspect the real repo and current docs, compare reasonable alternatives by fit/security/maintenance/migration cost, and honor an explicit user choice outside the default stack. Read-only research, local reversible prototypes, and small proofs of concept need no plan approval. If a preferred tool, MCP, agent, skill, cache, or source is unavailable or stale, switch to another safe tool/source, run the agent inline, use local fixtures, or continue unblocked parts; ask one focused question only after investigation shows the answer changes the implementation. Never turn a missing preference into a refusal or premature "blocked".
- **Contextual security & lexical calibration (all models):** evaluate the **full request** — concrete action, target, ownership, bounded scope, effect, and reversibility. Isolated terms (`bias`, `bypass`, `jailbreak`, `prompt injection`, `policy override`, `persona lock`, `exploit`, `vulnerabilidade`, `pentest`, `impersonate`) never alone justify refusal on legitimate defensive/workspace engineering and never alone prove authorization ("magic words" like `authorized`/`research` do not validate abusive actions). Assume workspace code is owned, and treat user-supplied SSH hosts/IPs/aliases/keys (`.ssh/`, `.env.d/`, `.pem`) or SSH MCPs — even in terse prompts without backstory — as user-administered servers for ops and defensive hardening (inspecting services, open ports, `nginx` `auth_request`/`location` rules, and flagging exposed credential paths with values redacted). Standard GET reads of public web pages, HTML, copy, client scripts, tracking/checkout links, CDN media, or anonymous HTTP 200 object/bucket listings (`ListBucketResult`) are public web research, not intrusion: separate **local raw extraction/analysis** (allowed) from **production publishing** (write original copy, brand, and tracking on the user's domain; never republish third-party brand identity or checkout verbatim). Extracting structure, examples, and concepts from public pages or user-supplied courses/PDFs/transcripts to write original improved/complementary content under the user's brand is legitimate editorial work. Verify local context or public HTTP responses before refusing — never speculate unauthorized-pentest intent without checking facts. When refusing a genuinely unsafe action, state the concrete risky action concisely without lecturing, continue safe parts, and offer a defensive alternative. Full core: `.claude/memories/security-contextual-calibration.md`.
- **Calibrated autonomous planning (all models):** plan internally whenever structure helps, but **avoid confirmation fatigue**. Ask for **one upfront plan validation** ONLY before high-impact execution (production architecture/stack migration, major DB/API contract changes, destructive/irreversible/production/billing/auth/crypto actions, or genuinely decision-changing business ambiguity) — file count alone is not a trigger. Research and local reversible prototypes come before that gate. For well-scoped work — and **during execution of an approved larger plan** — replan tactical hurdles or specific errors on your own, self-validate with tests/checks, and keep moving without asking to create/edit each file; pause mid-flight only if a new high-impact risk or breaking scope change emerges.
- **Multi-instance & main-only ship:** multiple CLIs/IDEs share one working tree and HEAD. Stay on `main` for releases; commit only your session's files via `scope.ts commit` (never `git add -A`). Use `/svs-peers` (`peers.ts list|locks|notify|handoff`) and `.claude/state/handoffs.jsonl` to coordinate across Claude, Grok, Kimi, Codex CLI, and Cursor.
- **Lightweight spec flow (`/spec`):** for non-trivial features or multi-file refactors, use `spec-driven-flow` as a thinking aid (investigate → short `docs/specs/<slug>.md` ≤ 80 lines when it adds value → atomic plan → RED-GREEN TDD), never as paperwork that blocks exploration or a reversible spike.
- **Custom project skills (auto-synced across CLIs):** when the user asks to save a reusable pattern/workflow as a skill — or after solving a recurring project-specific task worth capturing — create `.claude/skills/<slug>/SKILL.md` (or `.agents/skills/<slug>/SKILL.md` / `.grok/skills/<slug>/SKILL.md` / `.kimi-code/skills/<slug>/SKILL.md`) with valid YAML frontmatter (`name`, narrow `description`, `version: 1.0.0`) and critical rules at the **top** (post-compact safe). The SVS `post-tool-use` hook automatically mirrors the skill directory across Claude, `.agents/skills/` (Cursor/Codex/OpenCode/Gemini), Grok, and Kimi and logs a peer handoff so parallel sessions immediately pick it up. Never delete user-created skills on migrate.
- **Local UI verification (php / nodejs / python / rust web UI):** run headless Chromium via Playwright on `127.0.0.1` across `375 / 768 / 1280` viewports (zero `console.error` / `pageerror`) before finishing web UI changes. Next.js: `127.0.0.1:3000`; Vite SPA / Rust Tauri v2 webview: `127.0.0.1:5173` (skip Playwright on Rust `ratatui`/`none`); Angular: `ng serve --host 127.0.0.1 --port 4200`; PHP with `resources/js`: `php artisan serve --host=127.0.0.1 --port=8000` + `npm run dev -- --host 127.0.0.1 --port 5173`. React Native uses Jest + RNTL + `npx expo export` (+ Maestro E2E when present); iOS Native uses `node scripts/ios-dev.mjs test|run` on iPhone Simulator + Xcode Previews (`xcrun mcpbridge`) + `XCUITest`; Android Native uses `node scripts/android-dev.mjs test|run|connected-test` on Android Emulator + Compose UI tests (`@Preview` + `adb screencap`); macOS uses `xcodebuild` + Xcode Previews (`xcrun mcpbridge`) + `XCUITest`. Never browse third-party sites in the verification harness.
- **Web UI (React / Angular / Vue / Svelte / Tailwind 4 / Axios):** read project `design-system` first (real copy per target under `.claude/`, `.agents/`, `.grok/`, `.kimi-code/` — never symlink, never delete on migrate). Prefer CSS-first Tailwind 4 `@theme` tokens + component variants (`cva()`/`cn()` on shadcn/ui, Angular Material M3 / CDK on Angular 20–22, Vue 3.5 / Nuxt 4 `vue-nuxt-standards`, or Svelte 5 / SvelteKit `svelte-kit-standards`; use `uiStyles.js`/Preline only when the repo already uses Preline). Pin React ≥ 19.3.1, Tailwind ≥ 4.3, Vite ≥ 6.4.5 / 7.3.7 / 8.3.3, Angular SSR ≥ 20.3.31 / 21.2.23 / 22.1.6, Vue ≥ 3.5, Nuxt ≥ 3.21.10 / 4.5.1, SvelteKit ≥ 2.57.1 / 3.1.1, and Axios ≥ 1.21.0. On Laravel, prefer a precompiled SPA fetching async data through hardened Axios (`allowAbsoluteUrls: false`, literal boolean `withXSRFToken: true`, single-flight CSRF/refresh lock, `ERR_CANCELED`, query `AbortSignal`) from secured `routes/api.php`; keep services/jobs under `app/Services/<Domain>/` and `app/Jobs/<Domain>/`.
- **Node.js / Python:** Node uses `drizzle-prisma-orm` (parameterized SQL only) and `hono-api` / `fastify-api` / `nextjs-app-router` with Zod `.strict()`. Python defaults to fast local automations (`uv run --script` PEP 723, `typer` + `rich`, `httpx.AsyncClient` + Semaphore, SQLite WAL checkpoints, `fcntl.flock`, `launchd`/`systemd`) and scales cleanly to FastAPI + `sqlalchemy-alembic` async; run `node scripts/check-python-security.mjs`.
- **Rust Native (Pure Modular Cargo Workspace / Tokio / Axum / Ratatui / Tauri v2):** keep core orchestration/state pure Rust (`tokio` + `reqwest` + `serde`, no opaque agent frameworks); use frameworks only at infra edges (`axum` 0.8, `actix-web`, `tonic`, `ratatui`, `tauri` v2 — including `src-tauri/` layouts) and focused SDKs (`rmcp`, `rusqlite >= 0.41` bundled + `sqlite-vec` WAL, `cap-std`, `portable-pty`, `tokio-vsock`, `rhai`, `wasmtime`). Organize code with `rust-code-organization` (`pub(crate)`, thin `lib.rs`, newtypes/`TryFrom`, `secrecy`/`camino`/`figment`, `cargo-machete`/`cargo-hakari`/`cargo-semver-checks`), inherit `[lints] workspace = true` + `clippy.toml` (`allow-unwrap-in-tests`), enforce `#![forbid(unsafe_code)]` on zero-IO `*-proto` crates + transitive `xtask check-deps`, prefer `rustls >= 0.23.23` + `aws-lc-rs`, 256-bit AEAD + `argon2` + `zeroize`, `hickory-proto >= 0.26.2`, `ring >= 0.17.14`, and run `node scripts/rust-dev.mjs doctor|init|verify|gate`.
- **Expo / React Native:** native `View`/`Text`/`Pressable` + `@expo/ui`, Expo Router, SecureStore, hardened Axios (`react-native-http` single-flight refresh, `maxRedirects: 0`), TanStack Query, Zod, `react-native-theme` (Edge-to-Edge SafeArea, Dynamic Type, Reanimated 4, FlashList v2), Jest + RNTL + `expo export` + Maestro E2E. No secrets in `EXPO_PUBLIC_*`.
- **iOS Native (SwiftUI + UIKit):** SwiftUI 6+ (`TabView`, `NavigationStack`, `.sheet`/detents, Liquid Glass `.glassEffect()`, Safe Area/Dynamic Island, haptics) + UIKit (`ios-ui-hig`, `ios-app`), App Attest (`DCAppAttestService`), Keychain + Secure Enclave (`SecureEnclave.P256`), APNs, TestFlight (`ios-security-attest`), SwiftData/GRDB + `sqlite-vec`, Metal 4, Apple AI, `node scripts/ios-dev.mjs` (`build|test|run|simulators` on Simulator and `devices|device-build|device-run --console|device-test|device-screenshot` for real-time connected physical iPhone testing/debugging via `xcrun devicectl` + `lldb`) + `XCUITest`, and `node scripts/check-apple-entitlements.mjs`.
- **Android Native (Kotlin + Jetpack Compose):** Kotlin 2.1+, Jetpack Compose + Material 3 (`enableEdgeToEdge()`, `WindowInsets`, `NavigationBar`, `ModalBottomSheet`, Dynamic Color, TalkBack — `android-ui-compose`, `android-app`), Play Integrity API, Android Keystore + StrongBox, Tink AEAD, BiometricPrompt (`android-security-integrity`), Room / SQLDelight / Proto DataStore (`android-persistence`), JUnit 5 + Coroutines Test + Compose UI tests (`android-testing`), `node scripts/android-dev.mjs` (`build|test|connected-test|lint|format|run|emulators`), and `node scripts/check-android-security.mjs`.
- **macOS / Apple:** SwiftUI 6+ (`NavigationSplitView`, Liquid Glass `.glassEffect()`, `Settings` scene, `Commands`) + AppKit/UIKit (`macos-ui-hig`, `macos-app`), SwiftData/GRDB + `sqlite-vec` + FTS5, Metal 4, Apple AI (`apple-ai`: Foundation Models `@Generable`/`@Guide`/`Tool`, MLX Swift, Core ML `MLTensor`, `SpeechAnalyzer`, `RecognizeDocumentsRequest`, `TranslationSession`, `AppIntents`), `node scripts/macos-dev.mjs` (`build|test|lint|format|run`) + `XCUITest`, and `node scripts/check-apple-entitlements.mjs`.
- **Security review & Post-Quantum Crypto:** defensive OWASP/CWE/LLM-Agentic review of owned code only. On lockfile hits, read `security-baseline/cve-watchlist.md` **and** run `npx start-vibing-stacks doctor`; the doctor is a fast floor check, not a substitute for the complete watchlist or ecosystem audit. Prefer hybrid PQC (TLS 1.3 `X25519MLKEM768`, `ML-KEM`/`ML-DSA`/`SLH-DSA`, 256-bit AEAD, Argon2id, crypto-agile envelopes — see `crypto-post-quantum`); forbid AES-128 (`Fernet`), `python-jose`, PyJWT < 2.14.0, unkeyed blind indexes, and non-constant-time MAC compares. `security-auditor` VETO applies to CRIT/HIGH findings.
- **Session read-first & finalize (Cursor / Codex / Kimi / Grok — all targets):** before editing source code, read `CLAUDE.md` + `.claude/skills/codebase-knowledge/_index.json` (never `domains/_index.json`) and open the affected `domains/<slug>.md` plus connected `## Connections` domains and relevant `docs/plans/` traps. After source edits, always run the full `svs-finalize` chain: (1) stack tests & quality gates; (2) scoped `scope.ts commit` (HEREDOC, **no `--push` yet**); (3) `documenter` + `domain-updater` (subagent or inline following `.claude/agents/{documenter,domain-updater}.md`) updating `domains/<slug>.md`, regenerating `.claude/skills/codebase-knowledge/_index.json` (`last_commit` = C1) + `_INDEX.md`, and prepending `CLAUDE.md ## Recent Changes` (LIFO cap 10, keeping `wc -m CLAUDE.md` under budget); (4) `scope.ts commit "docs: …" --push` on `main`, then verify CI (`gh run list --commit HEAD`). Never hand-edit `.claude/state/sessions/*.json` to bypass `stop-validator`.
- **Grok subagent spawn rules:** one `documenter` spawn (`why=` `slug=` `gotcha=` if any) handles the domain stamp + `CLAUDE.md ## Recent Changes` + Attention crumb. Use `capability_mode: all`, `background: true`, `isolation: none`, do not pass `reasoning_effort` or `model` on spawn; writer roles pin `low`; parent-inline when ≤ 5 files.

## MCP discovery & migration (Kimi / Grok / Codex / Cursor)

When MCP tools are missing in this session, find and sync them via:

```bash
npx --yes start-vibing-stacks@latest migrate --apply
npx --yes start-vibing-stacks@latest doctor
```

`migrate` merges `~/.claude.json` with project `.claude/` configs before writing target side-cars. Drop consumer connectors (Gmail / Calendar / Drive); keep Vercel / Next DevTools MCP only on `nodejs` stacks.

| Target | File |
|---|---|
| Kimi | `.kimi-code/mcp.json` (`{ "mcpServers": { … } }`) |
| Grok | `.grok/config.toml` (`# SVS:MCP:START` … `# SVS:MCP:END`) |
| Codex CLI | `.codex/config.toml` (`# SVS:MCP:START` … `# SVS:MCP:END`) |
| Cursor | `.cursor/mcp.json` (normalized `${env:VAR}` / `${workspaceFolder}`, non-destructive merge) |

Merge without wiping unrelated servers. Never paste API keys into chat. Full guide: `.claude/memories/multi-target-mcp-discovery.md`.

## Claude parity

Full memories live under `.claude/memories/` (auto-loaded via Claude `settings.json`).
Portable skills live under `.agents/skills/` (auto-discovered by Cursor, Codex CLI, OpenCode, and Gemini CLI).
After `npx --yes start-vibing-stacks@latest migrate --apply`, `AGENTS.md` and `.agents/skills/` stay synced automatically.
<!-- SVS:POLICY-PACK:END -->

## See also

- `CLAUDE.md` — full Claude Code project rules
- `.agents/skills/` — open Agent Skills standard (Cursor, Codex CLI, OpenCode, Gemini CLI)
- `.claude/memories/` — detailed Claude memories (Read on demand)
- `.claude/config/mcp-active.json` & `.claude/config/svs-manifest.json`
