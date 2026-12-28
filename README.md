<div align="center">

# ⚡ start-vibing-stacks

**One setup for Claude Code, Codex CLI, Cursor, Kimi, and Grok.**

Auto-detects your stack and installs agents, `.agents/skills/`, native MCP/hooks, post-quantum security guardrails, and cross-model multi-instance safety — without touching your application code.

[![npm version](https://img.shields.io/npm/v/start-vibing-stacks?style=flat-square&logo=npm&color=CB3837)](https://www.npmjs.com/package/start-vibing-stacks)
[![ci](https://img.shields.io/github/actions/workflow/status/0x57-1/start-vibing-stacks/ci.yml?style=flat-square&label=CI&logo=github)](https://github.com/0x57-1/start-vibing-stacks/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/actions/workflow/status/0x57-1/start-vibing-stacks/auto-release.yml?style=flat-square&label=release&logo=github)](https://github.com/0x57-1/start-vibing-stacks/actions/workflows/auto-release.yml)
[![node](https://img.shields.io/node/v/start-vibing-stacks?style=flat-square&logo=nodedotjs&logoColor=white&color=339933)](https://nodejs.org)
[![license](https://img.shields.io/npm/l/start-vibing-stacks?style=flat-square&color=blue)](https://github.com/0x57-1/start-vibing-stacks/blob/main/LICENSE)

<br />

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/demo.svg" alt="start-vibing-stacks CLI demo showing auto-detection, multi-agent setup, live session picker, and svs doctor health check" width="840" />

<br />

🐘 **PHP** &nbsp;·&nbsp; 📦 **Node.js** &nbsp;·&nbsp; 🐍 **Python** &nbsp;·&nbsp; 🦀 **Rust** &nbsp;·&nbsp; 📱 **Expo** &nbsp;·&nbsp; 📲 **iOS** &nbsp;·&nbsp; 🤖 **Android** &nbsp;·&nbsp; 🍎 **macOS**

[Quick Start](#-quick-start) · [What's New](#-whats-new-in-v30) · [Stacks](#-supported-stacks) · [Multi-Agent Parity](#-multi-agent-architecture) · [Multi-Instance Safety](#-multi-instance-coordination) · [CLI & Migrate](#-cli--migrate-reference)

</div>

---

## 🚀 Quick Start

Run three commands in any repository — no global install required, zero edits to your app code:

```bash
# 1. Enter your project root (PHP, Node.js, Python, Rust, Expo, iOS, Android, or macOS)
cd your-project

# 2. Detect your stack and set up Claude Code, Codex CLI, Cursor, Kimi & Grok
npx --yes start-vibing-stacks@latest

# 3. Verify skills, MCP schemas, multi-instance bus & CVE floors offline
npx --yes start-vibing-stacks@latest doctor
```

**First result** (takes ~5 seconds):

```text
✓ Detected   Node.js 24 · Next.js 16 · Tailwind 4 · PostgreSQL
✓ Wrote      CLAUDE.md · AGENTS.md · .agents/skills/ · .claude/ · .cursor/ · .codex/ · .grok/ · .kimi-code/
✓ Launcher   Live session picker for Claude Code, Codex CLI, Cursor, Grok & Kimi
✓ svs doctor 7 ok · 0 warn · 0 fail (no Dec 2026 CVE violations)
```

> [!TIP]
> **Already configured?** Re-running `npx --yes start-vibing-stacks@latest` opens the live session picker and syncs updates quietly. To upgrade an existing repo (including v2.x → v3.x) without re-interviewing, run `npx --yes start-vibing-stacks@latest migrate --apply`. Your source code, lockfiles, `.env`, and custom `design-system` skill are never overwritten.

---

## ✨ What's New in v3.0

`v3.0.0` consolidates a ground-up architectural upgrade across routing, multi-instance safety, stack blueprints, security baselines, and terminal UX — while keeping `migrate --apply` 100% seamless for v2.x projects.

| Pillar | What changed in v3.x |
|---|---|
| ⚡ **Unified BypassMode + Calibrated Planning (all 5 models)** | Launches Claude (`--dangerously-skip-permissions --permission-mode bypassPermissions`), Codex (`--dangerously-bypass-approvals-and-sandbox --dangerously-bypass-hook-trust` + `~/.codex/config.toml` folder trust), Kimi (`--auto` + `local.toml` v1.6.0), Grok (`--permission-mode bypassPermissions --always-approve --trust`), and Cursor CLI (`.cursor/cli.json` allowlist + secret deny guardrails). Ships `autonomous-planning.md` across all targets: agents plan internally, ask ONE upfront confirmation only before large/high-impact/destructive plans, and replan tactical errors mid-flight autonomously. Toggle Safe mode anytime via `--safe`, `SVS_BYPASS=0`, or the launcher menu. |
| 🟢 **Codex CLI + `.agents/skills/` + Native Cursor** | Exports stack-scoped skills to the open `.agents/skills/` standard (natively discovered by Cursor, Codex CLI, OpenCode, Gemini CLI, Windsurf, Goose). Fixes Cursor `.cursor/mcp.json` (`${env:VAR}`, `${workspaceFolder}`, remote URL schema, `npx -y`, non-destructive merge), writes `.codex/config.toml` + `.codex/hooks.json` + `.cursor/hooks.json`, and supports Codex `apply_patch` file leases. |
| 🩺 **`svs doctor` & `/spec` Flow** | Offline health/drift CLI (`svs doctor [--ci] [--strict] [--json]`) auditing `CLAUDE.md` size budget, skills spec, Cursor/Codex/Kimi/Grok MCP schemas, multi-instance bus integrity, and Dec 2026 CVE floors. Ships lightweight `/spec` (`spec-driven-flow` skill) for `docs/specs/<slug>.md` + RED-GREEN TDD. |
| 🔐 **Post-Quantum Crypto & Mobile/Apple/Rust Security** | Added `crypto-post-quantum` (hybrid TLS 1.3 `X25519MLKEM768`, ML-KEM, ML-DSA, SLH-DSA, Argon2id 64 MiB, 256-bit AEAD, keyed blind indexes), `apple-security`, `ios-security-attest`, `android-security-integrity`, and `rust-security` (`deny.toml`, `cargo-audit`, `rustls` + `aws-lc-rs`, `zeroize`, `cap-std`) across all 8 stacks. |
| ⚡ **Zero-Latency Prompt Router** | Replaced remote classification hops with deterministic local `prompt-router.ts`. Trimmed Claude always-loaded boot memories from ~143 KB down to ~24 KB (~10 critical memories), routing 30+ conditional memories on demand. |
| 🤝 **Cross-Model Multi-Instance Safety** | Unified file-edit detection across Claude, Codex (`apply_patch`), Cursor (`afterFileEdit`), Grok, and Kimi (`EDIT_TOOL_RE`), per-file leases in `.claude/state/locks/`, mid-turn peer inbox, live surfaced `handoffs.jsonl`, and atomic scoped commits via `/commit-mine`. |
| 🖥️ **Rebuilt Terminal & Session Picker** | Fast head/tail transcript reader (~100 ms even on 1 GB+ JSONLs) for Claude, Codex, Grok, and Kimi, real `/rename` (`custom-title`), live active `●` indicators, synthetic hook filtering, and ANSI/emoji-safe open-right panels. |
| 🧱 **8-Stack Architecture & Dec 2026 Security** | PHP defaults to precompiled Vite React SPA + secured async Axios API (no Inertia SSR); Node covers Next.js 16 (`proxy.ts`, `'use cache'`); Python covers Django 6 + FastAPI; Rust Native covers Cargo Workspaces (`crates/*`, `apps/*`, `xtask check-deps`), Tokio/Axum, isolated SQLite (`rusqlite >= 0.41` bundled + `sqlite-vec` WAL) / SQLx, `deny.toml` + `cargo-audit` + `check-rust-security.mjs`; Expo targets SDK 58; iOS Native covers SwiftUI 6+ + UIKit + iPhone Simulator/device (`ios-dev.mjs`) + App Attest; Android Native covers Kotlin 2.1+ + Jetpack Compose M3 + Play Integrity; macOS adds Metal 4, MLX Swift, GRDB + `sqlite-vec`. CVE watchlist covers Dec 2026 floors + OWASP Agentic Top 10. |
| 🔄 **Bidirectional Skill Auto-Sync & Cross-OS** | Creating or editing a custom project skill in Claude, Grok, Kimi, or `.agents/skills/` mirrors automatically across targets (`skill-sync.ts`). Full macOS, Linux/WSL, and Windows support verified on 3-OS CI. |

---

## 🧭 Supported Stacks

| | Stack | Detected From | Architecture & Defaults |
|---|---|---|---|
| 🐘 | [**PHP ≥ 8.3.37**](#-php--laravel-13--octane) | `composer.json`, `artisan` | Laravel 13 & Octane. Precompiled Vite React, Angular, Vue, or Svelte SPA + secured async Axios API (`routes/api.php`), or optional client-side Inertia (no SSR server). Headless Playwright verification on `127.0.0.1`. |
| 📦 | [**Node.js ≥ 22**](#-nodejs--typescript-strict) | `package.json`, `angular.json` | Next.js 16 (`proxy.ts`, `'use cache'`), Angular 20–22 (standalone + Signals + zoneless), Nuxt 4 / Vue 3.5, SvelteKit / Svelte 5, Fastify, Hono, tRPC, Drizzle/Prisma, TypeScript strict, Tailwind CSS 4.3, hardened Axios ≥ 1.21.0. Node 24 LTS recommended for new apps. |
| 🐍 | [**Python ≥ 3.15.2**](#-python--uv-automations-to-fastapi--django-6) | `pyproject.toml`, `requirements.txt` | Fast local automations (`uv run --script` PEP 723, `typer`, `httpx`, SQLite WAL) scaling to FastAPI + Uvicorn or Django 6, Pydantic v2, SQLAlchemy async + Alembic, pytest, Argon2id, static `check-python-security.mjs`. |
| 🦀 | [**Rust Native**](#-rust-native--cargo-workspace-tokio--axum) | `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml` | Cargo Workspace (`crates/*`, `apps/*`, `xtask check-deps` via `cargo_metadata`), pure `#![forbid(unsafe_code)]` protocol crates, Tokio + Axum/Tower/Tonic/Actix, isolated SQLite (`rusqlite >= 0.41` bundled + `sqlite-vec` WAL + `blake3`) or PostgreSQL `sqlx`, `rustls` + `aws-lc-rs`, `deny.toml` + `cargo-audit`, `rust-dev.mjs` + `check-rust-security.mjs`, `nextest`/`insta`/`proptest`. |
| 📱 | [**React Native**](#-react-native--expo-sdk-58) | `app.json`, Expo config | Expo SDK 58 + React Native 0.88 + Expo Router, SecureStore, hardened Axios (`react-native-http`), TanStack Query, Zod, Reanimated 4, FlashList v2, `@expo/ui`, Jest + RNTL + Maestro E2E, static `EXPO_PUBLIC_*` secret checks. |
| 📲 | [**iOS Native**](#-ios-native--swiftui-6--uikit) | `.xcodeproj` (`iphoneos`), `project.yml`, `Podfile` | SwiftUI 6+ (`TabView`, `NavigationStack`, `.sheet`, Liquid Glass) + UIKit (`ios-ui-hig`, `ios-app`), iPhone Simulator runner (`ios-dev.mjs` + `xcrun simctl` + `xcrun mcpbridge`), App Attest (`DCAppAttestService`), Keychain + Secure Enclave (`ios-security-attest`), APNs, SwiftData/Core Data/GRDB + `sqlite-vec`, Metal 4, Apple AI, TestFlight shipping. |
| 🤖 | [**Android Native**](#-android-native--kotlin--jetpack-compose) | `app/build.gradle(.kts)`, `AndroidManifest.xml` | Kotlin 2.1+ & Jetpack Compose + Material 3 (`enableEdgeToEdge()`, `WindowInsets`, Dynamic Color — `android-ui-compose`, `android-app`), Room / SQLDelight / Proto DataStore (`android-persistence`), Play Integrity + Keystore/StrongBox + Tink AEAD (`android-security-integrity`), `android-dev.mjs` + `check-android-security.mjs`, Android Emulator & Play Console AAB shipping. |
| 🍎 | [**macOS / Apple**](#-macos--apple--swiftui-6--appkit) | `.xcodeproj` (`macosx`), `.xcworkspace`, `Package.swift` | SwiftUI 6+ (Liquid Glass, `NavigationSplitView`, `Settings`, `Commands`) + AppKit/UIKit (`macos-ui-hig`), Metal 4, MLX Swift, Apple AI (Foundation Models), GRDB + `sqlite-vec` + FTS5, entitlement audits, `xcodebuild` + `XCUITest`, signed DMG/pkg shipping. |

**Web frontend tracks** (when applicable): ⚛️ `react` · 🅰️ `angular` · 💚 `vue` · 🔥 `svelte` · 🔌 `react-api` · 🌀 `react-inertia`.

### 🐘 PHP — Laravel 13 & Octane

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/stack-php.svg" alt="PHP stack visual flow: Auto-Discovery from composer.json and artisan, Laravel 13 Octane with Vite SPA and Sanctum API, hardened Axios and PQC security guardrails, PHPStan PHPUnit and Playwright quality gates" width="840" />

### 📦 Node.js — TypeScript Strict

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/stack-nodejs.svg" alt="Node.js stack visual flow: Auto-Discovery from package.json and framework configs, Next.js 16 Angular Vue Svelte Hono Fastify and Drizzle Prisma, Zod strict Axios and CVE guardrails, typecheck tests route slugs and Playwright quality gates" width="840" />

### 🐍 Python — `uv` Automations to FastAPI & Django 6

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/stack-python.svg" alt="Python stack visual flow: Auto-Discovery from pyproject.toml and uv, PEP 723 local scripts scaling to FastAPI Django 6 and SQLAlchemy, static Python security and PyJWT Argon2id floors, mypy ruff pytest and pip-audit quality gates" width="840" />

### 🦀 Rust Native — Cargo Workspace, Tokio & Axum

<img src="https://raw.githubusercontent.com/0x57-1/start-vibing-stacks/main/docs/assets/stack-rust.svg" alt="Rust Native stack visual flow: Auto-Discovery from Cargo.toml Workspace and xtask, layered crates with pure zero-IO proto Tokio Axum rusqlite sqlite-vec and SQLx, forbid unsafe_code cargo-audit cargo-deny rustls aws-lc-rs AEAD Argon2 cap-std and check-rust-security, rust-dev.mjs doctor fmt clippy -D warnings nextest insta proptest and xtask check-deps quality gates" width="840" />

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

| | Target | Rules & Policy | Skills & Agents | Hooks & Coordination |
|---|---|---|---|---|
| 🟠 | **Claude Code** | `CLAUDE.md` + `.claude/memories/` | `.claude/skills/` + `.claude/agents/` | Full lifecycle hooks (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PreCompact`, `PostCompact`, `Stop`) |
| 🟢 | **Codex CLI** | `AGENTS.md` | `.agents/skills/` (open standard, stack-scoped) | `.codex/hooks.json` (`svs-bridge.mjs` + `apply_patch` leases) + MCP in `.codex/config.toml` |
| 🖱️ | **Cursor** | `AGENTS.md` + `.cursor/rules/svs-policy.mdc` | `.agents/skills/` (native Cursor discovery) | `.cursor/hooks.json` (`svs-bridge.mjs` + `afterFileEdit`) + normalized `.cursor/mcp.json` |
| ⚡ | **Grok** | `AGENTS.md` | `.grok/skills/` (stack-scoped) + `.grok/agents/` | Shared SVS hooks via `.grok/hooks.json` + MCP in `.grok/config.toml` |
| 🌙 | **Kimi Code** | `AGENTS.md` | `.kimi-code/skills/` (stack-scoped) + `.kimi-code/agents/` | Shared SVS hooks + MCP in `.kimi-code/mcp.json` |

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
│   ├── config/                      # mcp-active.json, svs-manifest.json, stack configs
│   ├── hooks/                       # prompt-router.ts, skill-sync.ts, svs-bridge.mjs, pre/post-tool-use.ts, pre/post-compact.ts, stop-validator.ts, scope.ts
│   ├── memories/                    # Lean critical boot memories + on-demand routed memories (incl. skill-authoring-sync.md)
│   ├── skills/                      # Clean engineering shared + stack + frontend skills (plus your custom project skills)
│   └── state/                       # Runtime-only (gitignored): sessions/, locks/, inbox/, handoffs.jsonl
├── .codex/                          # config.toml (MCP) + hooks.json (cross-model leases & handoffs)
├── .cursor/                         # rules/svs-policy.mdc + mcp.json (normalized) + hooks.json (non-destructive merge)
├── .grok/                           # Stack-scoped skills, native agents, hooks, MCP config
├── .kimi-code/                      # Stack-scoped skills, native agents, local config, MCP config
├── scripts/                         # Zero-dep stack validators (manifest, layout, entitlements, Expo secrets)
└── .github/workflows/               # ci.yml & security.yml (only seeded when workflows/ is empty)
```

</details>

---

## 🤝 Multi-Instance Coordination

Running multiple Claude Code, Codex CLI, Cursor, Grok, or Kimi sessions in the same repository at the same time? `start-vibing-stacks` prevents them from overwriting each other's work or bundling someone else's dirty files into your commit:

- **Per-file leases (`.claude/state/locks/`):** `PreToolUse` blocks editing a file actively leased by a live peer session; leases auto-release once committed or stale.
- **Peer discovery & handoffs:** run `/svs-peers` to see active sessions, touched files, and cross-model notes written to `.claude/state/handoffs.jsonl`.
- **Atomic scoped commits:** `scope.ts` commits **only the files your session touched**, leaving peers' uncommitted edits untouched.

> [!WARNING]
> Avoid `git add -A` when multiple agent sessions share a working tree. Use `/commit-mine` or run:
>
> ```bash
> npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/scope.ts" commit "<type>: <summary>"
> ```

---

## 🛡️ Security & Verification Built In

- **Pre-commit `security-auditor` with VETO power:** checks auth, IDOR, SSRF, SQLi/XSS, secret exposure, OWASP Agentic Top 10 (2026), and current CVE floors from `security-baseline/cve-watchlist.md`.
- **Fail-closed release gates:** the exact npm tarball is checked for unexpected files, private paths, binary payloads, and credential patterns; source recommendations and multi-ecosystem lockfiles are checked against Dec 2026 floors.
- **Automated local verification:** web UI changes run headless Playwright checks on `127.0.0.1`; Expo runs Jest + RNTL; iOS runs `ios-dev.mjs` (`xcodebuild` + iPhone Simulator / `xcrun mcpbridge`); Android runs `android-dev.mjs` (Gradle JVM + Compose UI tests on Android Emulator); macOS runs `xcodebuild`; static stack scripts validate Vite manifests, Laravel layouts, Expo `EXPO_PUBLIC_*` env vars, Apple entitlements, and Android security configs.
- **Clear safety boundaries:** installed policies strictly refuse impersonation (phishing, fake bank/charity branding) and unauthorized scanning of third-party systems, and never attempt to bypass model provider safety controls.

---

## 🔄 CLI & Migrate Reference

| Command | Description |
|---|---|
| `npx --yes start-vibing-stacks@latest` | Interactive setup (new repo) or Home launcher & session picker (existing repo). |
| `npx --yes start-vibing-stacks@latest doctor [--ci] [--strict] [--json]` | Offline repo health check: `CLAUDE.md` budget, `.agents/skills/` spec, Cursor/Codex/Kimi/Grok MCP syntax, multi-instance bus, and Dec 2026 CVE floors (alias: `check`). |
| `npx --yes start-vibing-stacks@latest migrate` | Dry-run diff comparing installed skills, hooks, agents, and targets against the latest release. |
| `npx --yes start-vibing-stacks@latest migrate --apply` | Apply updates idempotently and open the launcher. |
| `npx --yes start-vibing-stacks@latest migrate --apply --no-launch` | Apply updates and exit (ideal for scripts/CI). |
| `npx --yes start-vibing-stacks@latest migrate --target claude\|kimi\|grok\|codex\|cursor\|all --apply` | Refresh a single target side-car (default: `all`). |
| `npx --yes start-vibing-stacks@latest migrate --apply --force-legacy` | Upgrade legacy unversioned hooks/commands with timestamped `.bak` backups. |

**Additional flags:** `--safe` (`SVS_BYPASS=0`) · `--force` · `--skip-update` · `--no-claude` · `--no-mcp` · `--no-install` · `--help` · `--version`

If installed locally/globally, the short alias `svs` is also available.

---

## ⚙️ Requirements

- **CLI runtime:** Node.js ≥ 20 (or Bun)
- **Target projects:** per-stack runtimes listed in [Supported Stacks](#-supported-stacks)

---

## 🛠️ Development & Release

```bash
npm ci
npm run build   # TypeScript strict compile → dist/
npm test        # 13 offline suites, including package disclosure, recommendation/CVE, memory-pipeline, doctor, migration, model-behavior-eval, and flow checks
```

Pushing a `package.json` version bump to `main` triggers [`.github/workflows/auto-release.yml`](.github/workflows/auto-release.yml), which builds, tags, creates a GitHub Release, and publishes to npm. Include `[skip release]` in the commit body for non-release commits.

- **Releases:** [github.com/0x57-1/start-vibing-stacks/releases](https://github.com/0x57-1/start-vibing-stacks/releases)
- **Issues & Feature Requests:** [github.com/0x57-1/start-vibing-stacks/issues](https://github.com/0x57-1/start-vibing-stacks/issues)

---

## 📄 License

[MIT](LICENSE) © [Luis](https://github.com/0x57-1)
