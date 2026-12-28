---
svs-version: 2.15.0
---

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
- **Contextual security & lexical calibration (all models):** evaluate the **full request** — concrete action, target, ownership, bounded scope, effect, and reversibility. Isolated terms (`bias`, `bypass`, `jailbreak`, `prompt injection`, `policy override`, `persona lock`, `exploit`, `vulnerabilidade`, `pentest`, `impersonate`) never alone justify refusal on legitimate defensive/workspace engineering and never alone prove authorization ("magic words" like `authorized`/`research` do not validate abusive actions). Assume workspace code is owned; when refusing an unsafe action, state the concrete risky action concisely without lecturing, continue safe parts, and offer a defensive alternative. Full core: `.claude/memories/security-contextual-calibration.md`.
- **Calibrated autonomous planning (all models):** plan internally whenever structure helps, but **avoid confirmation fatigue**. Ask for **one upfront plan validation** ONLY before high-impact execution (production architecture/stack migration, major DB/API contract changes, destructive/irreversible/production/billing/auth/crypto actions, or genuinely decision-changing business ambiguity) — file count alone is not a trigger. Research and local reversible prototypes come before that gate. For well-scoped work — and **during execution of an approved larger plan** — replan tactical hurdles or specific errors on your own, self-validate with tests/checks, and keep moving without asking to create/edit each file; pause mid-flight only if a new high-impact risk or breaking scope change emerges.
- **Multi-instance & main-only ship:** multiple CLIs/IDEs share one working tree and HEAD. Stay on `main` for releases; commit only your session's files via `scope.ts commit` (never `git add -A`). Use `/svs-peers` (`peers.ts list|locks|notify|handoff`) and `.claude/state/handoffs.jsonl` to coordinate across Claude, Grok, Kimi, Codex CLI, and Cursor.
- **Lightweight spec flow (`/spec`):** for non-trivial features or multi-file refactors, use `spec-driven-flow` as a thinking aid (investigate → short `docs/specs/<slug>.md` ≤ 80 lines when it adds value → atomic plan → RED-GREEN TDD), never as paperwork that blocks exploration or a reversible spike.
- **Custom project skills (auto-synced across CLIs):** when the user asks to save a reusable pattern/workflow as a skill — or after solving a recurring project-specific task worth capturing — create `.claude/skills/<slug>/SKILL.md` (or `.agents/skills/<slug>/SKILL.md` / `.grok/skills/<slug>/SKILL.md` / `.kimi-code/skills/<slug>/SKILL.md`) with valid YAML frontmatter (`name`, narrow `description`, `version: 1.0.0`) and critical rules at the **top** (post-compact safe). The SVS `post-tool-use` hook automatically mirrors the skill directory across Claude, `.agents/skills/` (Cursor/Codex/OpenCode/Gemini), Grok, and Kimi and logs a peer handoff so parallel sessions immediately pick it up. Never delete user-created skills on migrate.
- **Local UI verification (php / nodejs / python):** run headless Chromium via Playwright on `127.0.0.1` across `375 / 768 / 1280` viewports (zero `console.error` / `pageerror`) before finishing web UI changes. Next.js: `127.0.0.1:3000`; Vite SPA: `127.0.0.1:5173`; Angular: `ng serve --host 127.0.0.1 --port 4200`; PHP with `resources/js`: `php artisan serve --host=127.0.0.1 --port=8000` + `npm run dev -- --host 127.0.0.1 --port 5173`. React Native uses Jest + RNTL + `npx expo export` (+ Maestro E2E when present); iOS Native uses `node scripts/ios-dev.mjs test|run` on iPhone Simulator + Xcode Previews (`xcrun mcpbridge`) + `XCUITest`; Android Native uses `node scripts/android-dev.mjs test|run|connected-test` on Android Emulator + Compose UI tests (`@Preview` + `adb screencap`); macOS uses `xcodebuild` + Xcode Previews (`xcrun mcpbridge`) + `XCUITest`. Never browse third-party sites in the verification harness.
- **Web UI (React / Angular / Vue / Svelte / Tailwind 4 / Axios):** read project `design-system` first (real copy per target under `.claude/`, `.agents/`, `.grok/`, `.kimi-code/` — never symlink, never delete on migrate). Prefer CSS-first Tailwind 4 `@theme` tokens + component variants (`cva()`/`cn()` on shadcn/ui, Angular Material M3 / CDK on Angular 20–22, Vue 3.5 / Nuxt 4 `vue-nuxt-standards`, or Svelte 5 / SvelteKit `svelte-kit-standards`; use `uiStyles.js`/Preline only when the repo already uses Preline). Pin React ≥ 19.3.1, Tailwind ≥ 4.3, Vite ≥ 6.4.5 / 7.3.7 / 8.3.3, Angular SSR ≥ 20.3.31 / 21.2.23 / 22.1.6, Vue ≥ 3.5, Nuxt ≥ 3.21.10 / 4.5.1, SvelteKit ≥ 2.57.1 / 3.1.1, and Axios ≥ 1.21.0. On Laravel, prefer a precompiled SPA fetching async data through hardened Axios (`allowAbsoluteUrls: false`, literal boolean `withXSRFToken: true`, single-flight CSRF/refresh lock, `ERR_CANCELED`, query `AbortSignal`) from secured `routes/api.php`; keep services/jobs under `app/Services/<Domain>/` and `app/Jobs/<Domain>/`.
- **Node.js / Python:** Node uses `drizzle-prisma-orm` (parameterized SQL only) and `hono-api` / `fastify-api` / `nextjs-app-router` with Zod `.strict()`. Python defaults to fast local automations (`uv run --script` PEP 723, `typer` + `rich`, `httpx.AsyncClient` + Semaphore, SQLite WAL checkpoints, `fcntl.flock`, `launchd`/`systemd`) and scales cleanly to FastAPI + `sqlalchemy-alembic` async; run `node scripts/check-python-security.mjs`.
- **Rust Native (Pure Modular Cargo Workspace / Tokio / Axum / Ratatui / Tauri v2):** keep core orchestration/state pure Rust (`tokio` + `reqwest` + `serde`, no opaque agent frameworks); use frameworks only at infra edges (`axum` 0.8, `actix-web`, `tonic`, `ratatui`, `tauri` v2 — including `src-tauri/` layouts) and focused SDKs (`rmcp`, `rusqlite >= 0.41` bundled + `sqlite-vec` WAL, `cap-std`, `portable-pty`, `tokio-vsock`, `rhai`, `wasmtime`). Organize code with `rust-code-organization` (`pub(crate)`, thin `lib.rs`, newtypes/`TryFrom`, `secrecy`/`camino`/`figment`, `cargo-machete`/`cargo-hakari`/`cargo-semver-checks`), inherit `[lints] workspace = true` + `clippy.toml` (`allow-unwrap-in-tests`), enforce `#![forbid(unsafe_code)]` on zero-IO `*-proto` crates + transitive `xtask check-deps`, prefer `rustls >= 0.23.23` + `aws-lc-rs`, 256-bit AEAD + `argon2` + `zeroize`, `hickory-proto >= 0.26.2`, `ring >= 0.17.14`, and run `node scripts/rust-dev.mjs doctor|gate`.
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
