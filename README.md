<div align="center">

# ⚡ start-vibing-stacks

**One setup for Claude Code, Kimi, Grok, and Cursor.**

Point it at any repository. It detects your stack and installs battle-tested agents, skills, hooks, security guardrails, and multi-instance coordination — without touching your application code.

[![npm version](https://img.shields.io/npm/v/start-vibing-stacks?style=flat-square&logo=npm&color=CB3837)](https://www.npmjs.com/package/start-vibing-stacks)
[![ci](https://img.shields.io/github/actions/workflow/status/0x57-1/start-vibing-stacks/ci.yml?style=flat-square&label=CI&logo=github)](https://github.com/0x57-1/start-vibing-stacks/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/actions/workflow/status/0x57-1/start-vibing-stacks/auto-release.yml?style=flat-square&label=release&logo=github)](https://github.com/0x57-1/start-vibing-stacks/actions/workflows/auto-release.yml)
[![node](https://img.shields.io/node/v/start-vibing-stacks?style=flat-square&logo=nodedotjs&logoColor=white&color=339933)](https://nodejs.org)
[![license](https://img.shields.io/npm/l/start-vibing-stacks?style=flat-square&color=blue)](https://github.com/0x57-1/start-vibing-stacks/blob/main/LICENSE)

<br />

🐘 **PHP** &nbsp;·&nbsp; 📦 **Node.js** &nbsp;·&nbsp; 🐍 **Python** &nbsp;·&nbsp; 📱 **Expo** &nbsp;·&nbsp; 🍎 **macOS**

<br />

[Quick Start](#-quick-start) · [What's New in v3.0](#-whats-new-in-v30) · [Stacks](#-supported-stacks) · [Multi-Agent Parity](#-multi-agent-architecture) · [Multi-Instance Safety](#-multi-instance-coordination) · [CLI & Migrate](#-cli--migrate-reference)

</div>

---

## 🚀 Quick Start

Run once in your project root — no global install required:

```bash
npx --yes start-vibing-stacks@latest
```

- **First run:** detects your stack, framework, database, and existing standards, then writes the full agent configuration and opens the project menu.
- **Subsequent runs:** quietly syncs any newly shipped skills, hooks, or rules, shows live active sessions, and lets you resume or start a session in Claude Code, Kimi, Grok, or Cursor.

> [!NOTE]
> Your source code, lockfiles, and `.env` files are never modified. An existing project `design-system` skill is seeded once and preserved across migrations.

> [!TIP]
> Upgrading an already-configured repository (including from v2.x to v3.0) requires no re-interview:
>
> ```bash
> npx --yes start-vibing-stacks@latest migrate --apply
> ```

```text
  ┃ ⚡ START VIBING STACKS  v3.2.0
  ┃ 🐘 PHP · 📦 Node · 🐍 Python · 📱 Expo · 🍎 macOS
  ┃ workflow for your stack

  ┌─ my-app  ·  ● 2 active now
  │  PHP · Laravel Octane · MySQL
  │  ● Up to date
  └──────────────────────────────────────────────

  ┌─ 🟠 Claude  ·  my-app
  │  PHP · Laravel Octane · MySQL
  └──────────────────────────────────────────────
  ❯ ＋  New session
    ●  backend-api-refactor            now    "Check the healthcheck route…"
    ●  billing-webhooks                 2m    "Add idempotency key test"
    ○  dashboard-dark-theme            18m    "Polish empty state spacing"
    ↩  Back
```

---

## ✨ What's New in v3.0

`v3.0.0` consolidates a ground-up architectural upgrade across routing, multi-instance safety, stack blueprints, security baselines, and terminal UX — while keeping `migrate --apply` 100% seamless for v2.x projects.

| Pillar | What changed in v3.0 |
|---|---|
| ⚡ **Zero-Latency Prompt Router** | Replaced remote classification hops with deterministic local `prompt-router.ts`. Trimmed Claude always-loaded boot memories from ~143 KB down to ~24 KB (~10 critical memories), routing 30+ conditional memories on demand. |
| 🤝 **Cross-Model Multi-Instance Safety** | Unified file-edit detection across Claude, Grok Build, and Kimi (`EDIT_TOOL_RE`), per-file leases in `.claude/state/locks/`, mid-turn peer inbox, cross-model `handoffs.jsonl`, and atomic scoped commits via `/commit-mine`. |
| 🖥️ **Rebuilt Terminal & Session Picker** | Fast head/tail transcript reader (~100 ms even on 1 GB+ JSONLs), real `/rename` (`custom-title`) and `agent-name` precedence, live active `●` indicators, synthetic hook & subagent filtering, newest-first ordering, and ANSI/emoji-safe rounded boxes. |
| 🧱 **5-Stack Architecture Refresh** | PHP defaults to precompiled Vite React SPA + secured async Axios API (no Inertia SSR server); Node covers Next.js 16 (`proxy.ts`, `'use cache'`, Tailwind v4 dark mode); Python adds Django 6 + SSRF/IDOR/argon2 hardening; Expo targets SDK 58; macOS adds Metal 4, MLX Swift, FoundationModels, and GRDB + `sqlite-vec` hybrid search. |
| 🛡️ **Dec 2026 Security Baselines** | Refreshed dependency CVE floors (React RSC ≥ 19.3.1, Axios ≥ 1.21.0, Next.js ≥ 16.4.5, Laravel ≥ 13.43, FastAPI ≥ 0.163.2, Django ≥ 6.1.4), added OWASP Agentic Top 10 (2026), and shipped static security scanners & CI workflows for all 5 stacks. |
| 🔄 **Bidirectional Skill Auto-Sync** | Creating or editing a custom project skill in Claude, Grok, or Kimi automatically mirrors it to every other installed CLI target (`skill-sync.ts`) and logs a peer handoff so parallel agents share new skills immediately. |
| 🌍 **Cross-OS Ready (macOS · Linux · Windows)** | Environment & package-manager detection (`brew`, `apt`, `dnf`, `pacman`, `apk`, `winget`, `choco`, `scoop`, WSL), Windows-safe session slugs/spawns, and 3-OS GitHub Actions CI matrix. |
| 🔁 **Full Grok & Kimi Parity** | Stack-aware skill filtering for Grok and Kimi (no Swift/Expo noise in PHP repos), native lean agent protocols for Kimi and Grok, and unified lifecycle hooks. |

---

## 🧭 Supported Stacks

| | Stack | Detected From | Architecture & Defaults |
|---|---|---|---|
| 🐘 | **PHP ≥ 8.3** | `composer.json`, `artisan` | Laravel 13 & Octane. Precompiled Vite React SPA + secured async Axios API (`routes/api.php`), or optional client-side Inertia (no SSR server). Headless Playwright verification on `127.0.0.1`. |
| 📦 | **Node.js ≥ 22** | `package.json` | Next.js 16 (`proxy.ts`, `'use cache'`), Fastify, tRPC, Express, Mongoose/Prisma, TypeScript strict, Tailwind v4. Node 24 LTS recommended for new apps. |
| 🐍 | **Python ≥ 3.12** | `pyproject.toml`, `requirements.txt` | FastAPI, Django 6, Pydantic v2, SQLAlchemy async, pytest, argon2 password hashing, SSRF/IDOR hardening. |
| 📱 | **React Native** | `app.json`, Expo config | Expo SDK 58 + Expo Router, SecureStore, TanStack Query, Zod, Jest + RNTL first, static `EXPO_PUBLIC_*` secret checks. Can scaffold a fresh app when `app.json` is absent. |
| 🍎 | **macOS / Apple** | `.xcodeproj`, `.xcworkspace`, `Package.swift` | SwiftUI, AppKit, UIKit, Metal 4, MLX Swift, FoundationModels, GRDB + `sqlite-vec` + FTS5 hybrid search, entitlement audits, `xcodebuild` testing, signed DMG/pkg shipping. |

**Web frontend tracks** (when applicable): ⚛️ `react` · 🔌 `react-api` · 🌀 `react-inertia`.

---

## 🤖 Multi-Agent Architecture

Write once, stay consistent across every coding CLI and IDE your team uses:

| | Target | Rules & Policy | Skills & Agents | Hooks & Coordination |
|---|---|---|---|---|
| 🟠 | **Claude Code** | `CLAUDE.md` + `.claude/memories/` | `.claude/skills/` + `.claude/agents/` | Full lifecycle hooks (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Stop`) |
| ⚡ | **Grok** | `AGENTS.md` | `.grok/skills/` (stack-scoped) + `.grok/agents/` | Shared SVS hooks via `.grok/hooks.json` + MCP in `.grok/config.toml` |
| 🌙 | **Kimi Code** | `AGENTS.md` | `.kimi-code/skills/` (stack-scoped) + `.kimi-code/agents/` | Shared SVS hooks + MCP in `.kimi-code/mcp.json` |
| 🖱️ | **Cursor** | `AGENTS.md` + `.cursor/rules/svs-policy.mdc` | Project rules & MCP in `.cursor/mcp.json` | Shared repo conventions & scoped commits |

<details>
<summary><strong>📂 Inspect everything written into your repository</strong></summary>

```text
your-project/
├── CLAUDE.md                        # Claude Code project rules & append-only Recent Changes
├── AGENTS.md                        # Shared policy pack for Kimi, Grok, and Cursor
├── .claude/
│   ├── agents/                      # 7 specialist agents (security-auditor, tester, documenter, commit-manager, ...)
│   ├── commands/                    # /feature · /fix · /research · /validate · /svs-peers · /commit-mine
│   ├── config/                      # mcp-active.json, svs-manifest.json, stack configs
│   ├── hooks/                       # prompt-router.ts, skill-sync.ts, pre/post-tool-use.ts, pre/post-compact.ts, stop-validator.ts, scope.ts
│   ├── memories/                    # Lean critical boot memories + on-demand routed memories (incl. skill-authoring-sync.md)
│   ├── skills/                      # Clean engineering shared + stack + frontend skills (plus your custom project skills)
│   └── state/                       # Runtime-only (gitignored): sessions/, locks/, inbox/, handoffs.jsonl
├── .grok/                           # Stack-scoped skills, native agents, hooks, MCP config
├── .kimi-code/                      # Stack-scoped skills, native agents, local config, MCP config
├── .cursor/rules/svs-policy.mdc     # Always-on Cursor policy rule
├── scripts/                         # Zero-dep stack validators (manifest, layout, entitlements, Expo secrets)
└── .github/workflows/               # ci.yml & security.yml (only seeded when workflows/ is empty)
```

</details>

---

## 🤝 Multi-Instance Coordination

Running multiple Claude Code, Grok, or Kimi terminals in the same repository at the same time? `start-vibing-stacks` prevents them from overwriting each other's work or bundling someone else's dirty files into your commit:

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
- **Automated local verification:** web UI changes run headless Playwright checks on `127.0.0.1`; Expo runs Jest + RNTL; macOS runs `xcodebuild`; static stack scripts validate Vite manifests, Laravel layouts, Expo `EXPO_PUBLIC_*` env vars, and Apple entitlements.
- **Clear safety boundaries:** installed policies strictly refuse impersonation (phishing, fake bank/charity branding) and unauthorized scanning of third-party systems, and never attempt to bypass model provider safety controls.

---

## 🔄 CLI & Migrate Reference

| Command | Description |
|---|---|
| `npx --yes start-vibing-stacks@latest` | Interactive setup (new repo) or Home launcher & session picker (existing repo). |
| `npx --yes start-vibing-stacks@latest migrate` | Dry-run diff comparing installed skills, hooks, agents, and targets against the latest release. |
| `npx --yes start-vibing-stacks@latest migrate --apply` | Apply updates idempotently and open the launcher. |
| `npx --yes start-vibing-stacks@latest migrate --apply --no-launch` | Apply updates and exit (ideal for scripts/CI). |
| `npx --yes start-vibing-stacks@latest migrate --target claude\|kimi\|grok\|cursor\|all --apply` | Refresh a single target side-car (default: `all`). |
| `npx --yes start-vibing-stacks@latest migrate --apply --force-legacy` | Upgrade legacy unversioned hooks/commands with timestamped `.bak` backups. |

**Additional flags:** `--force` · `--skip-update` · `--no-claude` · `--no-mcp` · `--no-install` · `--help` · `--version`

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
npm test        # 5 offline suites (prompt-router, multi-instance, repo-lint, setup-migrate, sessions-ui)
```

Pushing a `package.json` version bump to `main` triggers [`.github/workflows/auto-release.yml`](.github/workflows/auto-release.yml), which builds, tags, creates a GitHub Release, and publishes to npm. Include `[skip release]` in the commit body for non-release commits.

- **Releases:** [github.com/0x57-1/start-vibing-stacks/releases](https://github.com/0x57-1/start-vibing-stacks/releases)
- **Issues & Feature Requests:** [github.com/0x57-1/start-vibing-stacks/issues](https://github.com/0x57-1/start-vibing-stacks/issues)

---

## 📄 License

[MIT](LICENSE) © [Luis](https://github.com/0x57-1)
