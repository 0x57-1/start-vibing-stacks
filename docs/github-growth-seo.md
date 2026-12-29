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

### Tier 2 — Submit After Reaching ~30–50 GitHub Stars

| Target | Submission Method | Why Wait | Status |
|---|---|---|---|
| **VoltAgent/awesome-agent-skills** (~38k ⭐) | PR to `README.md` (`Add skill: 0x57-1/start-vibing-stacks`, ≤ 10-word description) | Maintainers reject brand-new repos without visible community adoption. | [ ] Waiting for ~30–50 ⭐ |
| **PatrickJS/awesome-cursorrules** (~41k ⭐) | PR adding `.mdc` rule under `rules/` + `README.md` entry | Better acceptance with existing stars & community signal (GitHub account ≥ 30 days). | [ ] Waiting for ~30–50 ⭐ |

## 4. Launch Wave Plan (Organic Stars)

1. **Seed wave (target 30–100 ⭐ before Show HN):**
   - Technical deep-dive post on **TabNews** (Brazil) covering `<1ms` deterministic prompt routing (`~143 KB → ~24 KB` boot context) and same-worktree cross-CLI file leases + `svs-peers`.
   - Share in developer Discords / communities.
2. **Global launch wave (Tuesday–Thursday, US morning / ~10:00–12:00 BRT):**
   - **Show HN:** link directly to the GitHub repo (not a landing page), problem-first title (no buzzwords), stay active in comments for 3–4 hours.
   - **Reddit (`r/ClaudeAI`, `r/cursor`, `r/opensource`, `r/coolgithubprojects`):** adapt each post to the subreddit culture, lead with concrete engineering trade-offs (honest limits like Cursor local IDE inbox fallback and `git commit -o` vs worktrees), never ask for stars.
   - **X / LinkedIn / Dev.to:** 25-second split-terminal clip showing Claude Code waking another CLI peer via `svs-peers` MCP without stomping files.
