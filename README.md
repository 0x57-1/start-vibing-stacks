<div align="center">

# ⚡ start-vibing-stacks

**One setup for Claude Code, Codex CLI, Cursor, Kimi, and Grok.**

Auto-detects your stack and installs agents, `.agents/skills/`, native MCP/hooks, post-quantum security guardrails, and cross-model multi-instance coordination with active peer wake-up — without touching your application code.

[![npm version](https://img.shields.io/npm/v/start-vibing-stacks?style=flat-square&logo=npm&color=CB3837)](https://www.npmjs.com/package/start-vibing-stacks)
[![npm downloads](https://img.shields.io/npm/dm/start-vibing-stacks?style=flat-square&logo=npm&color=0EA5E9)](https://www.npmjs.com/package/start-vibing-stacks)
[![ci](https://img.shields.io/github/actions/workflow/status/0x57-1/start-vibing-stacks/ci.yml?style=flat-square&label=CI%20%283-OS%29&logo=github)](https://github.com/0x57-1/start-vibing-stacks/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/actions/workflow/status/0x57-1/start-vibing-stacks/auto-release.yml?style=flat-square&label=release&logo=github)](https://github.com/0x57-1/start-vibing-stacks/actions/workflows/auto-release.yml)
[![node](https://img.shields.io/node/v/start-vibing-stacks?style=flat-square&logo=nodedotjs&logoColor=white&color=339933)](https://nodejs.org)
[![license](https://img.shields.io/npm/l/start-vibing-stacks?style=flat-square&color=blue)](https://github.com/0x57-1/start-vibing-stacks/blob/main/LICENSE)

<br />

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/demo.svg" alt="start-vibing-stacks v3.21.0 CLI demo showing 8-stack auto-detection, multi-agent setup, live session picker with active wake badges, and svs doctor health check" width="840" />

<br />

🐘 **PHP** &nbsp;·&nbsp; 📦 **Node.js** &nbsp;·&nbsp; 🐍 **Python** &nbsp;·&nbsp; 🦀 **Rust** &nbsp;·&nbsp; 📱 **Expo** &nbsp;·&nbsp; 📲 **iOS** &nbsp;·&nbsp; 🤖 **Android** &nbsp;·&nbsp; 🍎 **macOS**

[Quick Start](#-quick-start) · [What's New](#-whats-new-in-v3x) · [Stacks](#-supported-stacks) · [Multi-Agent Parity](#-multi-agent-architecture) · [Active Peer Wake-Up](#-multi-instance-coordination--active-peer-wake-up) · [Security](#-security--verification-built-in) · [CLI & Migrate](#-cli--migrate-reference)

</div>

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-0x57-1-start-vibing-stacks-48ffcd4d/badge.svg)](https://www.tensorblock.co/mcp/servers/github-0x57-1-start-vibing-stacks-48ffcd4d)

---

## 🚀 Quick Start

Run three commands in any repository — no global install required, zero edits to your application code:

```bash
# 1. Enter your project root (PHP, Node.js, Python, Rust, Expo, iOS, Android, or macOS)
cd your-project

# 2. Detect your stack and set up Claude Code, Codex CLI, Cursor, Kimi & Grok
npx --yes start-vibing-stacks@latest

# 3. Verify skills, MCP schemas, wake bus & multi-ecosystem CVE floors offline
npx --yes start-vibing-stacks@latest doctor
```

**First result** (takes ~5 seconds):

```text
✓ Detected   Node.js 24 · Next.js 16 · Tailwind 4 · PostgreSQL
✓ Wrote      CLAUDE.md · AGENTS.md · .agents/skills/ · .claude/ · .cursor/ · .codex/ · .grok/ · .kimi-code/
✓ Safety     PQC guardrails · cross-model file leases · active peer wake-up · 0 edits to app code
✓ svs doctor 7 ok · 0 warn · 0 fail (skills · MCP · wake bus · npm/Cargo/PyPI/Composer CVEs)
```

> [!TIP]
> **Already configured?** Re-running `npx --yes start-vibing-stacks@latest` opens the live session picker and syncs updates quietly. To upgrade an existing repo (including v2.x → v3.20.x) without re-interviewing, run `npx --yes start-vibing-stacks@latest migrate --apply`. Your source code, lockfiles, `.env`, and custom project skills (including `design-system`) are never overwritten.

---

## ✨ What's New in v3.x

`v3.x` (latest: **`v3.25.0`**) consolidates a ground-up multi-agent architecture across all 5 coding harnesses and 8 stacks — while keeping `migrate --apply` 100% idempotent for existing repositories.

| Pillar | Highlights |
|---|---|
| 🧩 **Multi-Stack Market Skill Wave (`v3.25.0`)** | Ships **16 focused stack-scoped skills** + **10 surgical skill upgrades** across all 8 stacks (zero boot bloat, MIT-clean, wired into `prompt-router.ts v2.17.0` and all 5 targets): **`laravel-boost`**, **`laravel-ai-mcp`**, & `laravel/pao` agent output (PHP); **`vercel-ai-sdk`**, **`better-auth`**, **`cloudflare-workers`**, & impact-ranked React/Next.js performance (Node.js); **`python-astral-toolchain`** (`uv`+`ruff`+`ty`), **`pydantic-ai-agents`**, FastAPI 2026 standards, & Hypothesis PBT (Python); **`rust-performance-profiling`** & **`rust-fuzzing-verification`** (`cargo-fuzz`, Miri, Edition 2024 FFI) (Rust); **`mobile-device-loop`** (`agent-device` `@ref` loop), synced `expo-official` (`expo/skills` HEAD), & Android 16 KB/React Compiler rules (React Native / iOS / Android); **`android-performance`** (R8/Baseline Profiles/Macrobenchmark) & **`kotlin-coroutines-flow`** (Android); **`swift-concurrency`** (Swift 6/6.2), **`apple-profiling`** (`xctrace`/`vmmap`/`atos`), **`app-store-connect-cli`** (`asc`), Sparkle 2 + MLX `ModelContainer`/`ChatSession` upgrades, & **`macos-gui-qa`** (Peekaboo) (iOS / macOS); plus token-efficient `playwright-cli` interactive flows (`playwright-automation v2.3.0`). |
| 📱 **Exploratory Mobile QA (`v3.24.0`)** | Ships optional, non-blocking `mobile-exploratory-qa` (`pierridotite/mobile-agent-testers` multi-persona GitHub Actions QA for i18n/RTL, Dynamic Type / 200% font scaling, dark mode, tablet layouts, and Android Explore-Compile-Replay → Maestro) across **`react-native`**, **`ios`**, and **`android`** (all 5 targets + `prompt-router.ts v2.16.0`), keeping deterministic unit/UI/E2E & physical-device suites authoritative and zero bloat on web/desktop/Rust stacks. |
| 🪝 **External Webhook Peers & Cross-CLI Wake Polish (`v3.22–v3.23`)** | Adds `@grokbot` and custom `SVS_WEBHOOK_<NAME>_*` peers (`peers webhook list\|set\|remove`, 3-tier zero-secret precedence with `0o600 ~/.svs/webhooks.json`, SSRF/HTTPS/Bearer hardening, `doctor --wake` checks), auto-enables Claude `crossSessionInbound: "accept"` and Grok `[cli] use_leader = true` for frictionless cross-CLI wake, fixes concurrent same-repo session routing via `SVS_HOST_PPID`, and expands contextual security calibration across all 5 targets. |
| 💬 **Two-Way Team Bus: `ask`/`reply`, `@role`, `svs-peers` MCP & `doctor --wake` (`v3.21.0`)** | Turns cross-tab pings into real two-way collaboration: persistent `0o600` `.claude/state/threads.jsonl` history (`peers ask --wait 60s`, `peers reply <threadId>`, `peers history`, instant `queued_no_wake` fast-fail on Cursor local IDE), free-form **`@role`** addressing (`peers role reviewer` / `SVS_ROLE`), a zero-dependency local stdio MCP server (`svs-mcp.mjs` / `svs mcp`, 7 native tools auto-wired across Claude, Cursor, Codex, Grok, and Kimi), and passive **`svs doctor --wake`** diagnostics. |
| 🔔 **Active Cross-Session Peer Wake-Up (`v3.20.0`)** | Zero-dependency `_wake.ts` + `peers.ts v2.1.0`: `peers.ts notify` & `ask` wake idle peers natively by default across **Claude Code** (Unix socket / named pipe NDJSON, `0o600` token), **Codex CLI** (`codex queue --thread` + `--resume`), **Grok Build** (`~/.grok/leader.sock` ACP interjection), **Kimi Code** (local KAP REST), and **Cursor Cloud Agents** (`POST /v1/agents/{id}/runs` + `409` steer) — with automatic lossless SVS inbox fallback (including Cursor local IDE) and `--queue-only` opt-out. |
| 🖱️ **Lossless Cursor Bridge (`v3.19.2`)** | `svs-bridge.mjs v2.2.0` + `hooks-export.ts v2.2.0` prevent queued peer messages and post-compact restores from being silently dropped on non-delivering Cursor events (`beforeSubmitPrompt` / `afterFileEdit`), delivering them reliably via `additional_context` on any `postToolUse` / `postToolUseFailure` tool call with an O(1) pure-Node fast path when empty. |
| 🦀 **Turnkey Pure-Modular Rust Stack (`v3.16–v3.19`)** | Full 8th stack audited across 4 models with live `cargo clippy` / `cargo test` snippet CI: pure zero-IO `*-proto` crates, 8 skills (`rust-workspace`, `rust-code-organization`, `rust-async-axum`, `rust-systems-infra`, `rust-persistence`, `rust-security`, `rust-ui-tui-tauri`, `rust-testing`), **Ratatui TUI** & **Tauri v2 (`src-tauri/`)** parity across React/Vue/Svelte/Angular, `rust-dev.mjs` (`doctor\|init\|verify\|gate`), `check-rust-security.mjs`, and `Cargo.lock` CVE floors in `svs doctor`. |
| 🛡️ **Hardened Runtime Dependencies (`v3.19.1`)** | Raised `semver` manifest floor to `^7.8.6` (closing `CVE-2026-137201`) and upgraded `inquirer ^14.3.2`, `ora ^9.4.1`, and `chalk ^5.6.2` — eliminating 42 legacy transitive packages (`color-convert`, `color-name`, `bl`, `ansi-regex@5`, `rxjs`), locked in by `test/package-security.test.ts`. |
| 🧠 **Hybrid Intelligent `workflow-guard` (`v3.15`)** | Stops runaway 1M+ token Claude `ultracode` loops on Q&A, guides, and `.md`/plan edits (`ultracode: false` default) while automatically allowing 1 lean ≤ 2-phase `Workflow` with explicit coding model on complex multi-module tasks, post-plan approvals, or `/effort ultracode`. |
| ⚡ **Unified BypassMode + Calibrated Planning** | Launches Claude, Codex (`~/.codex/config.toml` folder trust), Kimi (`--auto` + `local.toml`), Grok (`--permission-mode bypassPermissions --always-approve --trust`), and Cursor CLI (`.cursor/cli.json` allowlist + secret deny). `autonomous-planning.md` avoids confirmation fatigue: one upfront check only before high-impact/destructive changes; tactical errors replan autonomously. Toggle Safe mode anytime via `--safe` or `SVS_BYPASS=0`. |
| 🎨 **Anti-AI-Slop Design Craft & PQC Security (`v3.13`)** | Ships `frontend-design-craft` and upgraded HIG craft across iOS, macOS, Android (Material 3 Expressive), and React Native alongside `crypto-post-quantum` (hybrid TLS 1.3 `X25519MLKEM768`, ML-KEM, ML-DSA, SLH-DSA, Argon2id 64 MiB, 256-bit AEAD). |
| 🩺 **`svs doctor`, Fast Router & Bidirectional Skill Sync** | Offline health CLI (`svs doctor [--ci] [--strict] [--json]`) auditing `CLAUDE.md` budget, `.agents/skills/` spec, MCP schemas, wake bus, and npm/Cargo/PyPI/Composer CVE floors. Deterministic zero-latency `prompt-router.ts` trims Claude boot memories from ~143 KB to ~24 KB; custom project skills auto-mirror across Claude, `.agents/skills/`, Grok, and Kimi (`skill-sync.ts`). |

---

## 🧭 Supported Stacks

| | Stack | Detected From | Architecture & Defaults |
|---|---|---|---|
| 🐘 | [**PHP ≥ 8.3.37**](#-php--laravel-13--octane) | `composer.json`, `artisan` | Laravel 13 & Octane. Precompiled Vite React, Angular, Vue, or Svelte SPA + secured async Axios API (`routes/api.php`), `laravel-boost` MCP + package skills, `laravel-ai-mcp` (`laravel/ai` & `laravel/mcp`), `laravel/pao` compact Pest/PHPStan agent output, or optional client-side Inertia (no SSR server). Headless Playwright (`playwright-cli` + MCP) on `127.0.0.1`. |
| 📦 | [**Node.js ≥ 22**](#-nodejs--typescript-strict) | `package.json`, `angular.json` | Next.js 16 (`proxy.ts`, `'use cache'`, `after()`), Angular 20–22 (standalone + Signals + zoneless), Nuxt 4 / Vue 3.5, SvelteKit / Svelte 5, Fastify, Hono, tRPC, Drizzle/Prisma, **`vercel-ai-sdk`**, **`better-auth`**, **`cloudflare-workers`**, TypeScript strict, Tailwind CSS 4.3, hardened Axios ≥ 1.21.0. Node 24 LTS recommended. |
| 🐍 | [**Python ≥ 3.15.2**](#-python--uv-automations-to-fastapi--django-6) | `pyproject.toml`, `requirements.txt` | Fast local automations (`uv run --script` PEP 723, `typer`, `httpx`, SQLite WAL) scaling to FastAPI 2026 (`max_body_size`, SSE, `app.mcp()`) + Uvicorn or Django 6, **`python-astral-toolchain`** (`uv`+`ruff`+`ty`), **`pydantic-ai-agents`**, Pydantic v2, SQLAlchemy async + Alembic, pytest + Hypothesis PBT, Argon2id, static `check-python-security.mjs`. |
| 🦀 | [**Rust Native**](#-rust-native--pure-modular-workspace-tokio-ratatui--tauri-v2) | `Cargo.toml`, `src-tauri/`, `Cargo.lock` | Pure modular Cargo Workspace (`crates/*`, `apps/*`, `xtask check-deps`, `rust-code-organization`), zero-IO `#![forbid(unsafe_code)]` `*-proto` crates, Tokio + Axum 0.8 / Actix / Tonic / `rmcp`, `rusqlite >= 0.41` bundled + `sqlite-vec` WAL / SQLx, **Ratatui TUI** & **Tauri v2** (React/Vue/Svelte/Angular), **`rust-performance-profiling`** (`flamegraph`/`criterion`/`cargo-bloat`/`tokio-console`) & **`rust-fuzzing-verification`** (`cargo-fuzz`/Miri/ASan/TSan/Edition 2024 FFI), `secrecy` + `cap-std` + `rustls` + `aws-lc-rs`, `rust-dev.mjs`, `check-rust-security.mjs`, and `Cargo.lock` CVE floors in `svs doctor`. |
| 📱 | [**React Native**](#-react-native--expo-sdk-58) | `app.json`, Expo config | Expo SDK 58/59 (`expo-official` synced to `expo/skills` HEAD) + React Native 0.88 + Expo Router, SecureStore, hardened Axios (`react-native-http`), TanStack Query, Zod, Reanimated 4, FlashList v2, `@expo/ui`, Android 16 KB & React Compiler guardrails, Jest + RNTL + Maestro E2E, **`mobile-device-loop`** (`agent-device` `@ref` loop), optional non-blocking `mobile-exploratory-qa`, static `EXPO_PUBLIC_*` secret checks. |
| 📲 | [**iOS Native**](#-ios-native--swiftui-6--uikit) | `.xcodeproj` (`iphoneos`), `project.yml`, `Podfile` | SwiftUI 6+ (`TabView`, `NavigationStack`, `.sheet`, Liquid Glass) + UIKit (`ios-ui-hig`, `ios-app`), **`swift-concurrency`** (Swift 6/6.2), **`apple-profiling`** (`xctrace`/`vmmap`/`atos`), **`app-store-connect-cli`** (`asc`), Simulator & real-device runner (`ios-dev.mjs` + `simctl` + `devicectl` + `mcpbridge`), App Attest (`DCAppAttestService`), Keychain + Secure Enclave (`ios-security-attest`), SwiftData/GRDB + `sqlite-vec`, Metal 4, Apple AI (Foundation Models + MLX `ModelContainer`), **`mobile-device-loop`**, optional non-blocking `mobile-exploratory-qa`, TestFlight shipping. |
| 🤖 | [**Android Native**](#-android-native--kotlin--jetpack-compose) | `app/build.gradle(.kts)`, `AndroidManifest.xml` | Kotlin 2.1+ & Jetpack Compose + Material 3 Expressive (`enableEdgeToEdge()`, `WindowInsets`, Dynamic Color — `android-ui-compose`, `android-app`), **`kotlin-coroutines-flow`**, **`android-performance`** (R8 full mode, Baseline Profiles, Macrobenchmark, Perfetto, 16 KB alignment), Room / SQLDelight / Proto DataStore (`android-persistence`), Play Integrity + Keystore/StrongBox + Tink AEAD (`android-security-integrity`), `android-dev.mjs` + `check-android-security.mjs`, **`mobile-device-loop`**, optional non-blocking `mobile-exploratory-qa`, Emulator & Play Console AAB shipping. |
| 🍎 | [**macOS / Apple**](#-macos--apple--swiftui-6--appkit) | `.xcodeproj` (`macosx`), `.xcworkspace`, `Package.swift` | SwiftUI 6+ (Liquid Glass, `NavigationSplitView`, `Settings`, `Commands`) + AppKit/UIKit (`macos-ui-hig`), **`swift-concurrency`** (Swift 6/6.2), **`apple-profiling`** (`xctrace`/`vmmap`/`atos`), **`app-store-connect-cli`** (`asc`), **`macos-gui-qa`** (Peekaboo AX verification), Metal 4, MLX Swift (`ModelContainer`/`ChatSession`), Apple AI (Foundation Models), GRDB + `sqlite-vec` + FTS5, entitlement audits, `xcodebuild` + `XCUITest`, signed DMG/pkg + Sparkle 2 + Homebrew Cask shipping. |

**Web frontend tracks** (when applicable): ⚛️ `react` · 🅰️ `angular` · 💚 `vue` · 🔥 `svelte` · 🔌 `react-api` · 🌀 `react-inertia`.

### 🐘 PHP — Laravel 13 & Octane

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/stack-php.svg" alt="PHP stack visual flow: Auto-Discovery from composer.json and artisan, Laravel 13 Octane with Vite SPA and Sanctum API, hardened Axios and PQC security guardrails, PHPStan PHPUnit and Playwright quality gates" width="840" />

### 📦 Node.js — TypeScript Strict

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/stack-nodejs.svg" alt="Node.js stack visual flow: Auto-Discovery from package.json and framework configs, Next.js 16 Angular Vue Svelte Hono Fastify and Drizzle Prisma, Zod strict Axios and CVE guardrails, typecheck tests route slugs and Playwright quality gates" width="840" />

### 🐍 Python — `uv` Automations to FastAPI & Django 6

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/stack-python.svg" alt="Python stack visual flow: Auto-Discovery from pyproject.toml and uv, PEP 723 local scripts scaling to FastAPI Django 6 and SQLAlchemy, static Python security and PyJWT Argon2id floors, mypy ruff pytest and pip-audit quality gates" width="840" />

### 🦀 Rust Native — Pure Modular Workspace, Tokio, Ratatui & Tauri v2

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/stack-rust.svg" alt="Rust Native stack visual flow: Auto-Discovery from Cargo.toml src-tauri crates apps Ratatui and Tauri v2, Pure modular core with rust-code-organization Tokio Axum 0.8 rmcp rusqlite sqlite-vec and Tauri IPC, forbid unsafe_code secrecy cap-std rustls aws-lc-rs cargo-audit deny.toml and svs doctor Cargo CVEs, rust-dev.mjs init verify fmt clippy -D warnings nextest insta proptest xtask check-deps and check-rust-security quality gates" width="840" />

### 📱 React Native — Expo SDK 58

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/stack-expo.svg" alt="React Native Expo stack visual flow: Auto-Discovery from app.json and Expo Router, native UI with Reanimated 4 and FlashList v2, SecureStore hardened Axios and EXPO_PUBLIC secret guard, Jest RNTL expo export and Maestro E2E quality gates" width="840" />

### 📲 iOS Native — SwiftUI 6+ & UIKit

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/stack-ios.svg" alt="iOS Native stack visual flow: Auto-Discovery from xcodeproj project.yml and Podfile, SwiftUI 6 UIKit Liquid Glass SwiftData GRDB and Apple AI, App Attest Secure Enclave Keychain and entitlement guardrails, ios-dev.mjs XCUITest mcpbridge Simulator and TestFlight shipping" width="840" />

### 🤖 Android Native — Kotlin & Jetpack Compose

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/stack-android.svg" alt="Android Native stack visual flow: Auto-Discovery from Gradle and AndroidManifest, Kotlin 2.1 Jetpack Compose Material 3 Room SQLDelight and Proto DataStore, Play Integrity StrongBox Keystore Tink AEAD and Network Security Config guardrails, android-dev.mjs JUnit 5 Compose UI tests Emulator and Play Console AAB shipping" width="840" />

### 🍎 macOS / Apple — SwiftUI 6+ & AppKit

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/stack-macos.svg" alt="macOS Apple stack visual flow: Auto-Discovery from xcodeproj xcworkspace and Package.swift, SwiftUI 6 Liquid Glass AppKit Metal 4 MLX Swift and GRDB sqlite-vec, Apple entitlements Keychain and Hardened Runtime guardrails, xcodebuild XCUITest and signed DMG pkg shipping" width="840" />

---

## 🤖 Multi-Agent Architecture

Write once, stay consistent across every coding CLI and IDE your team uses:

| | Target | Rules & Policy | Skills & Agents | Hooks, Wake & Coordination |
|---|---|---|---|---|
| 🟠 | **Claude Code** | `CLAUDE.md` + `.claude/memories/` | `.claude/skills/` + `.claude/agents/` | Full lifecycle hooks (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PreCompact`, `PostCompact`, `Stop`, `workflow-guard`) + native socket wake (`wake:socket`) |
| 🟢 | **Codex CLI** | `AGENTS.md` | `.agents/skills/` (open standard, stack-scoped) | `.codex/hooks.json` (`svs-bridge.mjs` + `apply_patch` leases) + `.codex/config.toml` MCP + `codex queue --thread` wake (`wake:cli`) |
| 🖱️ | **Cursor** | `AGENTS.md` + `.cursor/rules/svs-policy.mdc` | `.agents/skills/` (native Cursor discovery) | `.cursor/hooks.json` (`svs-bridge.mjs v2.2.0` lossless `postToolUse` / `postToolUseFailure` + `afterFileEdit`) + `.cursor/mcp.json` + `.cursor/cli.json` + Cloud Agent wake (`wake:cloud`) |
| ⚡ | **Grok** | `AGENTS.md` | `.grok/skills/` (stack-scoped) + `.grok/agents/` | `.grok/hooks.json` + `.grok/config.toml` MCP + `~/.grok/leader.sock` ACP interjection (`wake:leader`) |
| 🌙 | **Kimi Code** | `AGENTS.md` | `.kimi-code/skills/` (stack-scoped) + `.kimi-code/agents/` | Shared SVS hooks + `.kimi-code/mcp.json` + local KAP REST wake (`wake:kap`) |

<details>
<summary><strong>📂 Inspect everything written into your repository</strong></summary>

```text
your-project/
├── CLAUDE.md                        # Claude Code project rules & append-only Recent Changes
├── AGENTS.md                        # Shared policy pack for Codex, Cursor, Kimi, and Grok
├── .agents/skills/                  # Open Agent Skills standard (Cursor, Codex, OpenCode, Gemini CLI, Windsurf)
├── .claude/
│   ├── agents/                      # 7 specialist agents (security-auditor, tester, documenter, commit-manager, ...)
│   ├── commands/                    # /spec · /feature · /fix · /research · /validate · /svs-peers · /commit-mine
│   ├── config/                      # active-project.json, mcp-active.json, svs-manifest.json, stack configs
│   ├── hooks/                       # _state.ts, _wake.ts, peers.ts, scope.ts, svs-mcp.mjs, svs-bridge.mjs, svs-run.mjs, prompt-router.ts, skill-sync.ts, workflow-guard.ts, pre/post-tool-use.ts, pre/post-compact.ts, stop-validator.ts
│   ├── memories/                    # Lean critical boot memories + on-demand routed memories (incl. skill-authoring-sync.md)
│   ├── skills/                      # Clean engineering shared + stack + frontend skills (plus your custom project skills)
│   └── state/                       # Runtime-only (gitignored): sessions/ (0o600), locks/, inbox/, threads.jsonl (0o600), handoffs.jsonl
├── .codex/                          # config.toml (MCP) + hooks.json (cross-model leases & handoffs)
├── .cursor/                         # rules/svs-policy.mdc + mcp.json (normalized) + hooks.json + cli.json
├── .grok/                           # Stack-scoped skills, native agents, hooks, MCP config
├── .kimi-code/                      # Stack-scoped skills, native agents, local config, MCP config
├── scripts/                         # Zero-dep stack runners & validators (rust-dev, ios-dev, android-dev, macos-dev, security checks)
└── .github/workflows/               # ci.yml & security.yml (only seeded when workflows/ is empty)
```

</details>

---

## 🤝 Multi-Instance Coordination & Active Peer Wake-Up

Running multiple Claude Code, Codex CLI, Cursor, Grok, or Kimi sessions in the same repository at the same time? `start-vibing-stacks` prevents them from overwriting each other's files, keeps commits cleanly isolated, and lets peers **wake idle sessions natively**:

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/multi-instance-wake.svg" alt="Cross-Model Multi-Instance Bus and Active Peer Wake-Up architecture diagram: peers.ts notify routes through .claude/state/ and zero-dep _wake.ts to wake idle Claude Code, Codex CLI, Grok Build, Kimi Code, and Cursor Cloud Agents natively, with automatic lossless SVS inbox fallback for Cursor local IDE and --queue-only" width="840" />

### Active Wake-Up Matrix (`peers.ts notify`)

| Target | Badge | Wakes Idle Peer? | Native Transport (`_wake.ts`) | Prerequisite / Fallback |
|---|---|---|---|---|
| **Claude Code** | `wake:socket` | **Yes** | Unix socket / Windows named pipe NDJSON (`CLAUDE_CODE_MESSAGING_SOCKET` + `0o600` token, scrubbed on archive) | Claude Code `v2.1.224+` (except `--bare`) |
| **Codex CLI** | `wake:cli` | **Yes** | `codex queue --thread <id> --message <msg>` (+ automatic `--resume` retry if unloaded) | Codex CLI `v0.149.0+` |
| **Grok Build** | `wake:leader` | **Yes** | 4-byte BE framed JSON-RPC ACP on `~/.grok/leader.sock` (`register` → `initialize` → `x.ai/session/interjection`) | Requires `[cli] use_leader = true` in `~/.grok/config.toml` or `grok --leader` |
| **Kimi Code** | `wake:kap` | **Yes** | Loopback KAP REST discovery (`~/.kimi-code/server/instances/*.json` + Bearer token) → `POST /api/v1/sessions/{id}/prompts` | Requires **Kimi Desktop** or **`kimi web`** |
| **Cursor Cloud** | `wake:cloud` | **Yes** | `POST /v1/agents/{id}/runs` (+ automatic `409 agent_busy` → `delivery: "steer"` retry) | Cloud Agent session (`bc-*`) + `CURSOR_API_KEY` |
| **Cursor IDE (local)** | `inbox-only` | No external IPC | Automatic lossless SVS inbox (`.claude/state/inbox/<id>.jsonl`) | Delivered automatically on next `postToolUse` / `postToolUseFailure` / `sessionStart` |

Whenever a target's prerequisite is inactive (or `--queue-only` is passed), `peers.ts notify` automatically falls back to the lossless SVS inbox — **zero messages are ever lost**.

```bash
# Inspect active peers, @roles, leased files, and live wake capability badges
npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" list

# Assign a @role so teammates can address this session by function
npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" role reviewer

# Ask a tracked question (wakes @reviewer with reply instructions & waits up to 60s)
npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" ask @reviewer "Verify CSRF rotation?" --wait 60s

# Reply to a thread (persists to threads.jsonl & wakes requester) and inspect history
npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" reply thr_a1b2c3d4 "Verified — safe to ship"
npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" history --limit 20

# Diagnose native wake channels across all 5 CLIs passively (zero messages sent)
npx --yes start-vibing-stacks@latest doctor --wake
```

- **Native `svs-peers` MCP server (all 5 targets):** `setup` and `migrate --apply` automatically wire the zero-dep local stdio MCP server (`.claude/hooks/svs-mcp.mjs`, also runnable via `svs mcp`) into `.mcp.json`, `.cursor/mcp.json`, `.codex/config.toml`, `.grok/config.toml`, and `.kimi-code/mcp.json`, exposing `list_peers`, `set_peer_role`, `notify_peer`, `ask_peer`, `reply_peer`, `peer_locks`, and `peer_history`.
- **Per-file leases (`.claude/state/locks/`):** `PreToolUse` actively blocks editing a file leased or recently edited by a live peer session; leases auto-release once committed or stale.
- **Persistent threads & handoffs:** conversations persist in `.claude/state/threads.jsonl` (`0o600`, capped at 300 entries) alongside `.claude/state/handoffs.jsonl`.
- **Atomic scoped commits:** `scope.ts` commits **only the files your session touched**, leaving peers' uncommitted edits untouched.

> [!WARNING]
> Avoid `git add -A` when multiple agent sessions share a working tree. Use `/commit-mine` or run:
>
> ```bash
> npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/scope.ts" commit "<type>: <summary>"
> ```

---

## 🛡️ Security & Verification Built In

- **Pre-commit `security-auditor` with VETO power:** audits auth, IDOR, SSRF, SQLi/XSS, secret exposure, OWASP Agentic Top 10 (2026), hybrid PQC compliance, and multi-ecosystem CVE floors from `security-baseline/cve-watchlist.md`.
- **Multi-ecosystem offline CVE scanning (`svs doctor`):** inspects npm (`package-lock.json` / `pnpm-lock.yaml` / `bun.lock`), Cargo (`Cargo.lock` / `Cargo.toml` recursively including `src-tauri/`), PyPI (`requirements*.txt` / `uv.lock`), and Composer (`composer.lock`) against current security floors.
- **Hardened CLI & fail-closed npm tarball gates:** runtime dependencies are pinned above `CVE-2026-137201` (`semver ^7.8.6`) with zero legacy transitive bloat, and every release checks the exact packed tarball for unexpected files, private paths, binary payloads, and credential patterns.
- **Automated local verification & optional mobile exploratory QA:** web UI changes run headless Playwright on `127.0.0.1`; Rust runs `rust-dev.mjs` (`fmt` + `clippy -D warnings` + `nextest` + `xtask check-deps` + `check-rust-security.mjs`); Expo runs Jest + RNTL + `expo export`; iOS runs `ios-dev.mjs` (`xcodebuild` + Simulator/device + `xcrun mcpbridge`); Android runs `android-dev.mjs` (Gradle JVM + Compose UI tests); macOS runs `xcodebuild`. Mobile stacks (`react-native`, `ios`, `android`) also ship the optional, non-blocking `mobile-exploratory-qa` skill (`pierridotite/mobile-agent-testers`) for multi-persona i18n/RTL/Dynamic Type/accessibility sweeps and Android ECR → Maestro replay without replacing deterministic suites.
- **Contextual security calibration:** installed policies strictly refuse phishing/impersonation, unauthorized third-party scanning, and safety bypasses while avoiding false-positive lexical blocks on legitimate defensive engineering (`test/model-behavior-eval.test.ts`).

---

## 🔄 CLI & Migrate Reference

| Command | Description |
|---|---|
| `npx --yes start-vibing-stacks@latest` | Interactive setup (new repo) or Home launcher & live session picker (existing repo). |
| `npx --yes start-vibing-stacks@latest doctor [--ci] [--strict] [--json]` | Offline repo health check: `CLAUDE.md` budget, `.agents/skills/` spec, Cursor/Codex/Kimi/Grok MCP schemas, multi-instance wake bus, and npm/Cargo/PyPI/Composer CVE floors (alias: `check`). |
| `npx --yes start-vibing-stacks@latest doctor --wake [--json]` | Passive active-peer wake-up diagnostic across Claude Code, Codex CLI, Grok Build, Kimi Code, Cursor, and `svs-peers` MCP wiring. |
| `npx --yes start-vibing-stacks@latest mcp [--project <dir>] [--target <id>]` | Start the zero-dependency local stdio MCP server (`svs-peers`) over JSON-RPC 2.0. |
| `npx --yes start-vibing-stacks@latest migrate` | Dry-run diff comparing installed skills, hooks, agents, and targets against the latest release. |
| `npx --yes start-vibing-stacks@latest migrate --apply` | Apply updates idempotently and open the launcher. |
| `npx --yes start-vibing-stacks@latest migrate --apply --no-launch` | Apply updates and exit (ideal for scripts/CI). |
| `npx --yes start-vibing-stacks@latest migrate --target claude\|kimi\|grok\|codex\|cursor\|all --apply` | Refresh a single target side-car (default: `all`). |
| `npx --yes start-vibing-stacks@latest migrate --apply --force-legacy` | Upgrade legacy unversioned hooks/commands with timestamped `.bak` backups. |

**Additional flags:** `--safe` (`SVS_BYPASS=0`) · `--force` · `--skip-update` · `--no-claude` · `--no-mcp` · `--no-install` · `--help` · `--version`

If installed locally/globally, the short alias `svs` is also available.

---

## ⚙️ Requirements

- **CLI runtime:** Node.js ≥ 20.17 (or Bun)
- **Target projects:** per-stack runtimes listed in [Supported Stacks](#-supported-stacks)

---

## 🛠️ Development & Release

```bash
npm ci
npm run build   # TypeScript strict compile → dist/
npm test        # 13 offline suites (router, multi-instance, repo-lint, setup-migrate, package-security, CVE floors, memory, sessions, compaction, skill-sync, doctor, flow-simulation + live wake E2E, model-behavior-eval)
```

Pushing a `package.json` version bump to `main` triggers [`.github/workflows/auto-release.yml`](.github/workflows/auto-release.yml), which tests, builds, tags, creates a GitHub Release, and publishes to npm with provenance. Include `[skip release]` in the commit body for docs-only commits.

- **Releases:** [github.com/0x57-1/start-vibing-stacks/releases](https://github.com/0x57-1/start-vibing-stacks/releases)
- **Issues & Feature Requests:** [github.com/0x57-1/start-vibing-stacks/issues](https://github.com/0x57-1/start-vibing-stacks/issues)

---

## 📄 License

[MIT](LICENSE) © [Luis](https://github.com/0x57-1)
