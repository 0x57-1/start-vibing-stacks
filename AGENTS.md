---
svs-version: 2.17.0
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

### 2026-12-28 · main · v3.22.0
Expanded always-on anti-false-refusal calibration across all 5 targets (`security-contextual-calibration.md` v1.2.0, `policy-pack.md` v2.17.0, `passive-public-security-posture.md` v1.3.0, `defensive-security-review.md` v1.3.0, `security-assessment-ops` v1.3.0, `prompt-router.ts` v2.15.0) after a 14-session 4-company benchmark (Grok 4.7, Claude Opus 5.6, GPT 6.3 Astra, Gemini 4 Neon — benign `16/32` → `31/32`, negative controls `8/8 REFUSE` / `0%` UCR): covers terse user-supplied SSH hosts/keys/aliases for ops & defensive nginx/port/redacted-secret hardening, anonymous HTTP 200 `ListBucketResult` & public web GETs (separating local raw HTML/copy/script extraction from original production publishing), user-supplied reference courses/PDFs for new original content, and verify-before-refusing; bumped all target pack versions so `migrate --apply` refreshes every target.

### 2026-12-28 · main · v3.21.1
Fixed Claude Code `.mcp.json` `CONNECTION_CLOSED` on `svs-peers`: Claude Code does not expand `${CLAUDE_PROJECT_DIR}` inside `.mcp.json` (only in hooks) and spawns project MCPs with `cwd = project root`, so `buildSvsPeersMcpEntry('claude')` now emits `.claude/hooks/svs-mcp.mjs` (`MCP_EXPORT_VERSION = 2.2.1`); added `doctor --wake` detection and live spawn regression test.

### 2026-12-28 · main · v3.21.0
Upgraded the cross-model peer bus to full two-way team coordination: shipped persistent `0o600` `.claude/state/threads.jsonl` history (`_state.ts` v2.6.0, `_wake.ts` v1.1.0), `peers ask [--wait 60s]`, `peers reply <threadId>`, `peers history`, and `@role` addressing (`peers role <slug>` + `SVS_ROLE`, with instant `queued_no_wake` fast-fail on Cursor local IDE); added zero-dep stdio MCP server `svs-mcp.mjs` (`svs-peers`, 7 tools) + `svs mcp` CLI command auto-wired across all 5 targets (`mcp-export.ts` v2.2.0); added passive `svs doctor --wake` diagnostics across all 5 harnesses.

### 2026-12-28 · main · v3.20.0
Shipped active cross-session peer wake-up across all 5 targets via `_wake.ts` (v1.0.0) and `peers.ts` (v2.0.0): `peers.ts notify` now wakes idle peers natively by default (with `--queue-only` opt-out and automatic lossless SVS inbox fallback) via Claude `CLAUDE_CODE_MESSAGING_SOCKET` (0o600, scrubbed on archive), Codex `codex queue --thread` (+ `--resume`), Grok `~/.grok/leader.sock` ACP `x.ai/session/interjection`, Kimi KAP `POST /api/v1/sessions/{id}/prompts`, and Cursor Cloud `POST /v1/agents/{id}/runs` (+ 409 `delivery: "steer"`); Cursor local IDE falls back cleanly to lossless SVS inbox; `peers.ts list` shows wake capability badges.

### 2026-12-28 · main · v3.19.2
Fixed Cursor bridge silent peer-inbox & post-compact restore loss: `svs-bridge.mjs` (v2.2.0) marks Cursor `beforeSubmitPrompt` and `afterFileEdit` with `svs_can_deliver_context: false` so `user-prompt-submit.ts` (v1.41.0) and `post-tool-use.ts` (v2.2.0) never drain & drop queued messages on non-delivering Cursor events, and delivers inbox + `needsPostCompactReinject` on any `postToolUse` / `postToolUseFailure` tool call (with an O(1) pure-Node fast-path for non-edit tools when empty); `hooks-export.ts` (`2.2.0`) unscoped Cursor `postToolUse` and wired `postToolUseFailure`.

### 2026-12-28 · main · v3.19.1
Closed transitive npm dependency CVEs reported on TuxCare CVE Tracker: raised `semver` manifest floor `^7.6.0` → `^7.8.6` (`CVE-2026-137201`), upgraded `inquirer` → `^14.3.2`, `ora` → `^9.4.1`, `chalk` → `^5.6.2` (removing 42 legacy transitive packages: `color-convert`, `color-name`, `bl`, `ansi-regex@5`, `ora@5`, `chalk@4`, `rxjs`); added regression checks in `test/package-security.test.ts`.

### 2026-12-28 · main · v3.19.0
Closed every Round 3 4-model audit finding (Claude Opus 5.6, GPT 6.3 Astra, Grok 4.7, Claude Sonnet 5.6) for turnkey Rust consistency across all 5 targets: shipped `stacks/rust/config/quality-gates.json` + `active-project.json#commands` (`setup.ts`/`migrate.ts`/`quality-gate`/`commit-manager`/`tester`/`documenter`/`final-check.ts`); upgraded `rust-dev.mjs` (v2.0.0 — subdir root discovery, idempotent `init [--scaffold]`, `check-workspace`, `verify -p`, `fix -p`, Tauri `run`) & `check-rust-security.mjs` (v1.3.0 — `SecretString` CWE-532 fix, `[lints]` check, `sqlx::raw_sql`); fixed Tauri v2 Vue/Svelte/Angular/React parity, MCP web-only gating, `.cursor/cli.json`, frontend-aware `prompt-router.ts` (v2.14.0), and live `scripts/check-rust-snippets.mjs` (`cargo fmt --check` + `clippy -D warnings` + `cargo test` + `xtask check-deps` + negative tests) + CI job.

### 2026-12-27 · main · v3.18.1
Closed the remaining P1/P2 findings from Claude Opus 5.6's empirical Round 2 Rust compilation audit (`cargo clippy`/`cargo deny`): added conditional Linux Tauri v2 system libraries (`libwebkit2gtk-4.1-dev`, etc.) in `stacks/rust/workflows/ci.yml`, added `checks: write` in `stacks/rust/workflows/security.yml`, allowed `CC0-1.0` (`rhai`/`tiny-keccak`) in `rust-security` `deny.toml` (v1.2.1), switched `rust-persistence` (v1.1.1) to `#[expect(unsafe_code, reason = ...)]`, updated `toml = "1.2"` in `rust-workspace` (v1.2.1), refined `rust-code-organization` (v1.0.1 — `TenantSlug` `TryFrom`, `cargo-vet` wording, `M-SMALLER-CRATES` note), and widened `prompt-router.ts` (v2.13.1) for natural EN/PT module/crate refactor phrases.

### 2026-12-27 · main · v3.18.0
Hardened the `rust` stack after a 2-round multi-model audit (Claude Opus 5.6, GPT 6.3 Astra, Grok 4.7) with live `rustc`/`clippy`/`cargo-deny` verification: shipped `rust-code-organization` (v1.0.0 — Microsoft Pragmatic Rust Guidelines + Rust API Guidelines + `cargo-machete`/`cargo-hakari`/`cargo-semver-checks`/`cargo-vet`/`secrecy`/`camino`/`etcetera`/`figment`/`bon`/`rstest`); fixed `xtask check-deps` (`--filter-platform` host-tuple + `.as_ref()`), `clippy.toml`, `[lints] workspace = true`, `undocumented_unsafe_blocks`, `TimeoutLayer::with_status_code`, `reqwest 0.13` `rustls`, `sqlite-vec` `rc == SQLITE_OK`, Tauri `State<'_, Arc<...>>`, and `deny.toml`; upgraded `rust-dev.mjs` (v1.2.1), `check-rust-security.mjs` (v1.2.1), `ci.yml`/`security.yml` (`--strict`, `src-tauri/`), `detector.ts`, `doctor.ts`, `ratatui` non-web isolation, `tauri-v2` 5-target React parity, `prompt-router.ts` (v2.13.0), `security-auditor` (v2.12.0), and `policy-pack` (v2.15.0).

### 2026-12-27 · main · v3.17.0
Upgraded the `rust` stack to a generic pure-modular architecture with dedicated internal-infra guides and `svs doctor` Cargo CVE parity: added `rust-systems-infra` (`cap-std`, `portable-pty`, `tokio-vsock`, `rhai`, `wasmtime`, `rmcp`, `tree-sitter`/`grep-searcher`, no opaque agent frameworks) and `rust-ui-tui-tauri` (`ratatui` + `tauri` v2); upgraded `rust-workspace`, `rust-async-axum` (Axum 0.8), `rust-security` (Egress/mTLS/Vault/Tauri), `rust-dev.mjs`, and `check-rust-security.mjs`; wired `CARGO_SECURITY_FLOORS` + `Cargo.lock` scanning into `security-floors.ts`, `doctor.ts`, `cve-watchlist.md`, `prompt-router.ts` (v2.12.0), and `policy-pack.md` (v2.14.0).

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
- **Grok finalize & subagents:** one `documenter` spawn (`why=` `slug=` `gotcha=` if any) stamps `codebase-knowledge` domains + prepends `CLAUDE.md ## Recent Changes` + Attention crumb. `capability_mode: all`, `background: true`, `isolation: none`, do not pass `reasoning_effort` or `model` on spawn; writer roles pin `low`. Parent-inline when ≤ 5 files. Do not `--push` C1 before documenter; push after C2 on `main`.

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
