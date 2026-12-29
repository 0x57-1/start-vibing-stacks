# GitHub Search Optimization & Discovery Playbook

Internal runbook documenting the GitHub discoverability audit, applied optimizations, and submission checklist for `0x57-1/start-vibing-stacks`.

## 1. Baseline Audit (2026-12-29)

| Signal | Before | After |
|---|---|---|
| **GitHub `description`** | Outdated (omitted Codex CLI, Rust, iOS, Android, macOS, `.agents/skills/`, peer wake-up) | 155-char technical summary (zero emojis, zero buzzwords, zero version pins) |
| **GitHub `repositoryTopics`** | `null` (0 / 20) | 20 targeted AI coding CLI / MCP / multi-agent slugs |
| **Custom Social Preview (`1280×640`)** | `false` (default gray GitHub card) | `true` (`docs/assets/social-preview.svg` + `docs/assets/social-preview.png`) |
| **GitHub Discussions** | Disabled | Enabled + pinned welcome thread ([Discussion #1](https://github.com/0x57-1/start-vibing-stacks/discussions/1)) |
| **Contributor onboarding** | Missing `CONTRIBUTING.md`, 0 starter issues | `CONTRIBUTING.md` (90 lines) + 3 verified `good first issue` issues ([#2](https://github.com/0x57-1/start-vibing-stacks/issues/2), [#3](https://github.com/0x57-1/start-vibing-stacks/issues/3), [#4](https://github.com/0x57-1/start-vibing-stacks/issues/4)) |
| **npm downloads vs. GitHub stars** | 21,041/mo npm downloads · 0 GitHub stars | Root cause documented: npm counts unauthenticated tarball fetches (mirrors, security scanners, crawlers across frequent releases) — human discovery channels were unbuilt |

## 2. Applied Repository Metadata

### Repository Description (155 chars)

```text
CLI to set up and sync .agents/skills/, MCP, hooks, file leases & peer wake-up across Claude Code, Codex CLI, Cursor, Kimi, and Grok — zero app code edits.
```

### GitHub Topics (20 / 20)

```text
claude-code, cursor, codex-cli, grok, kimi-code, agent-skills, agents-md, mcp, mcp-server, multi-agent, ai-coding-agents, ai-agents, cli, developer-tools, devsecops, code-agents, llm-tools, project-scaffolding, typescript, nodejs
```

**Design guardrails (anti-hype rubric):**
- Keep evergreen assets free of volatile release numbers (`v3.x.y`), emoji confetti, and marketing adjectives (*supercharge, turnkey, next-gen, battle-tested*).
- Do not lead top-of-funnel metadata with "post-quantum" (in this repo PQC is a markdown skill, not a crypto library).
- Keep topics focused on AI coding CLIs, open standards (`agent-skills`, `agents-md`, `mcp`), and DevTools CLI discovery rather than diluting into language library tags.

### Social Preview Asset (`1280×640`)

- Vector source: `docs/assets/social-preview.svg`
- Rendered PNG: `docs/assets/social-preview.png` (generated via `rsvg-convert -w 1280 -h 640 docs/assets/social-preview.svg -o docs/assets/social-preview.png`)
- Uploaded in GitHub **Settings → Social preview** (`usesCustomOpenGraphImage: true`).

## 3. Directory & Awesome-List Submission Checklist

### Tier 1 — Eligible Immediately

| Target | Submission URL / Method | Rules & Notes | Status |
|---|---|---|---|
| **hesreallyhim/awesome-claude-code** (~61k ⭐) | [Issue #4201](https://github.com/hesreallyhim/awesome-claude-code/issues/4201) (`recommend-resource.yml`) | Web UI form ONLY (no PR, no `gh` CLI). Automated bot passed (`validation-passed`, category `Configuration`). Waiting for maintainer review. | [x] Submitted (2026-12-29) |
| **Glama MCP Directory** | [glama.ai/mcp/servers](https://glama.ai/mcp/servers) | Submitted `svs-peers` (`https://github.com/0x57-1/start-vibing-stacks`, Runs from source). Watch email for Dockerfile instructions once approved. | [x] Submitted (2026-12-29) |
| **punkpeye/awesome-mcp-servers** (~99.7k ⭐) | PR to `README.md` | `CONTRIBUTING.md` requires a backlink/badge to the live `glama.ai/mcp/servers` listing in `README.md` before merge. Open PR right after Glama approval. | [ ] Blocked on Glama approval |
| **hao-ji-xing/awesome-cursor** | [PR #190](https://github.com/hao-ji-xing/awesome-cursor/pull/190) | Added `start-vibing-stacks` under `## Config Sync`. Waiting for maintainer review. | [x] Submitted (2026-12-29) |
| **mcp.so** | [mcp.so/submit](https://mcp.so/submit) | Web submission is now paid-only ($69 Standard / $99 Launch Boost). Skipped paid checkout. | [-] Paid-only (skipped) |
| **Smithery** | [smithery.ai/future](https://www.smithery.ai/future) | Smithery accounts, CLI, API, and self-service publishing shut down on 2026-10-31 (now a curated Arcade.dev directory). | [-] Discontinued |

#### Approved `awesome-claude-code` Submission Description (349 chars)

```text
CLI (npx start-vibing-stacks) that detects 8 stacks and configures Claude Code alongside Codex CLI, Cursor, Kimi, and Grok without modifying application code. Includes semver-versioned skills, <1ms local prompt routing, idempotent migrate --apply, offline svs doctor checks, same-worktree file leases, and zero-dep cross-CLI peer wake-up via svs-peers MCP.
```

### Tier 1B — Newly Verified Active Targets (Free, Eligible Immediately, 0-Star Minimum)

Audited live on `2026-12-29` for real maintainer PR merge velocity and `CONTRIBUTING.md` rules:

| Target | Stars / Activity | Submission URL / Method | Rules & Fit | Status |
|---|---|---|---|---|
| **TensorBlock/awesome-mcp-servers** | ~1.5k ⭐ (merges hourly) | [Issue #13677](https://github.com/TensorBlock/awesome-mcp-servers/issues/13677) → auto [PR #13679](https://github.com/TensorBlock/awesome-mcp-servers/pull/13679) | Submitted `svs-peers` via `add-mcp-server.yml`; automation bot opened PR #13679 automatically. | [x] Submitted (2026-12-29) |
| **rohitg00/awesome-claude-code-toolkit** | ~2.9k ⭐ (active 2026-12-24) | [PR #1683](https://github.com/rohitg00/awesome-claude-code-toolkit/pull/1683) | Added `start-vibing-stacks` to `## Ecosystem` table (0-star GitHub section). | [x] Submitted (2026-12-29) |
| **ai-for-developers/awesome-ai-coding-tools** | ~2.4k ⭐ (active 2026-11-29) | [PR #2158](https://github.com/ai-for-developers/awesome-ai-coding-tools/pull/2158) | Added `start-vibing-stacks` to `## CLI Tools`. | [x] Submitted (2026-12-29) |
| **spencerpauly/awesome-cursor-skills** | ~923 ⭐ (active 2026-12-25) | [PR #361](https://github.com/spencerpauly/awesome-cursor-skills/pull/361) | Added `start-vibing-stacks` under `## Cursor Resources → ### Tools`. | [x] Submitted (2026-12-29) |
| **mcpservers.org** (`wong2` directory) | ~4.4k ⭐ backing repo | [mcpservers.org/submit](https://mcpservers.org/submit) | Submitted `svs-peers (start-vibing-stacks)` on Free ($0) plan. Confirmed ("Review within 2 weeks"). | [x] Submitted (2026-12-29) |
| **agentskill.sh** | Open Agent Skills directory | [agentskill.sh/submit](https://agentskill.sh/submit) | Submitted `0x57-1/start-vibing-stacks` for automated `SKILL.md` scan & daily sync. Optional: sign in with GitHub on `agentskill.sh` to claim verified badge. | [x] Submitted (2026-12-29) |
| **PulseMCP** | Editorial MCP directory | [pulsemcp.com/submit](https://www.pulsemcp.com/submit) | Now requires a hosted `/.well-known/ai-catalog.json` on a custom domain (or outreach via `hello@pulsemcp.com`). | [-] Needs custom domain catalog |
| **Official MCP Registry** | Official Anthropic/MCP | [registry.modelcontextprotocol.io](https://registry.modelcontextprotocol.io/) | Requires adding `server.json` + running `mcp-publisher` interactive GitHub OIDC auth in a dedicated release. | [ ] Deferred (needs `server.json` release) |
| **LLMSecurity/awesome-agent-skills-security** | ~335 ⭐ (active 2026-12-23) | Tools table | Skipped (risk filter): table is exclusively primary security firewalls/scanners/sandboxes; submitting a multi-agent scaffolding CLI risks off-topic rejection. | [-] Skipped (off-topic risk) |
| **Ischca/awesome-agents-md** | ~98 ⭐ | `README.md` | Skipped (risk filter): last merged PR was `2025-05-18` (stale queue). | [-] Skipped (stale repo) |

### Tier 2 — Star-Gated Repos & Organic Distribution Waves

#### Tier 2A — GitHub Lists Unlocked by Milestones

| Unlock Gate | Target | Stars / Activity | Method & Exact Rule | Status |
|---|---|---|---|---|
| **Glama approval** | **punkpeye/awesome-mcp-servers** | ~99.7k ⭐ (daily) | Add live `glama.ai/mcp/servers` backlink/badge to `README.md`, then open PR (alphabetical, one line). | [ ] Waiting for Glama |
| **≥ 10 ⭐** | **RoggeOhta/awesome-codex-cli** | ~614 ⭐ (2026-12-24) | PR to `README.md` (`- [owner/repo](url) - One sentence. ![GitHub stars](...?style=flat-square)`). Explicit Codex CLI setup required (we have `.codex/`, `AGENTS.md`, `SKILL.md`). | [ ] Waiting for ≥ 10 ⭐ |
| **≥ 20 ⭐** | **heilcheng/awesome-agent-skills** | ~6.5k ⭐ (2026-12-28) | PR appending 1 line (`< 100 chars`) under Community Skills. Requires `SKILL.md`, `≥ 20 ⭐`, `> 14 days`. | [ ] Waiting for ≥ 20 ⭐ |
| **≥ 30–50 ⭐** | **VoltAgent/awesome-agent-skills** | ~38k ⭐ | PR to `README.md` (`Add skill: 0x57-1/start-vibing-stacks`, `≤ 10 words`). | [ ] Waiting for ~30–50 ⭐ |
| **≥ 30–50 ⭐** | **PatrickJS/awesome-cursorrules** | ~41.3k ⭐ (2026-12-29) | PR adding `.mdc` rule under `rules/` + `README.md` entry. | [ ] Waiting for ~30–50 ⭐ |
| **≥ 30–50 ⭐** | **ComposioHQ/awesome-claude-skills** | ~82.4k ⭐ | PR to `README.md` (high-backlog queue; real star count improves triage odds). | [ ] Waiting for ~30–50 ⭐ |
| **≥ 30–50 ⭐** | **travisvn/awesome-claude-skills** | ~16.2k ⭐ | PR to `README.md` (high-backlog queue). | [ ] Waiting for ~30–50 ⭐ |
| **≥ 30–50 ⭐** | **filipecalegario/awesome-vibe-coding** | ~5.5k ⭐ | PR to `README.md` (Brazilian maintainer — pairs well with TabNews seed wave). | [ ] Waiting for ~30–50 ⭐ |

#### Tier 2B — Organic Distribution Plan (0 → 50 ⭐ Seed → Global Launch)

1. **Wave 1 — Seed (target 30–50 ⭐, unlocks all Tier 2A repos):**
   - **TabNews (PT-BR):** [Published (2026-12-29)](https://www.tabnews.com.br/0x571/como-parei-de-duplicar-regras-entre-claude-code-codex-cli-e-cursor-e-cortei-83-por-cento-do-contexto-de-boot-com-router-local-1ms) — `<1ms` prompt routing (`~143 KB → ~24 KB`), file leases, and `svs-peers`.
   - **Dev.to (EN):** [Published (2026-12-29)](https://dev.to/0x571/syncing-agentsskills-mcp-hooks-and-file-leases-across-5-coding-clis-without-touching-app-code-14ga) (`#ai`, `#devtools`, `#mcp`, `#opensource`).
   - **agentskill.sh:** Claimed `@0x57-1` profile ([agentskill.sh/@0x57-1](https://agentskill.sh/@0x57-1)) and triggered re-scan after single-line `description:` YAML fix.
   - **Developer Discords (`#showcase` / `#share-your-work`):** ready-to-paste copy in `docs/launch-kit.md` §3 (Claude Developers, Cursor, MCP Official, OpenAI Codex).
   - **Free Developer Newsletters:** ready-to-send 4-sentence pitch in `docs/launch-kit.md` §4 (`hello@console.dev`, `node@cooperpress.com`, `dan@tldrnewsletter.com`, and `changelog.com/news/submit`).
2. **Wave 2 — Global Launch (Tuesday–Thursday, 10:00–12:00 BRT / US morning, after 30+ ⭐):**
   - **Show HN:** link directly to the GitHub repo (not a landing page), problem-first title (e.g., `Show HN: Sync .agents/skills, MCP, hooks, and file leases across 5 coding CLIs`), stay active in comments for 3–4 hours addressing trade-offs honestly (Cursor local IDE inbox fallback, `git commit -o` vs. git worktrees).
   - **Reddit (spaced 2–3 days apart, tailored per sub, never ask for stars):** `r/ClaudeAI`, `r/cursor`, `r/codex`, `r/mcp`, `r/opensource`, `r/coolgithubprojects`.
   - **X / LinkedIn / Bluesky:** 25-second split-terminal clip showing Claude Code waking another CLI peer via `svs-peers` MCP and committing cleanly with `scope.ts commit`.
3. **Wave 3 — Free Developer Newsletters & Curated Feeds:**
   - **Console.dev** (free submission for dev-focused CLI tools — high-signal engineering audience).
   - **PulseMCP Weekly Newsletter** (triggered via PulseMCP server submission).
   - **Node Weekly / JavaScript Weekly** (submit npm-published TypeScript CLI with zero app-code footprint).
   - **TLDR Dev / TLDR AI** & **Changelog News** (tip email with crisp 2-sentence engineering angle).
