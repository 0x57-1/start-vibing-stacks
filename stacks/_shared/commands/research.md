---
name: research
description: Research best practices using research-web with cache, available tools, diverse sources, and local verification.
version: 1.1.0
---

# /research — Research Best Practices

Always read `.claude/config/active-project.json` first to know the active stack.

| # | Step | Tool / Skill |
|---|---|---|
| 1 | **Cache lookup** — check `.claude/skills/research-cache/cache/<topic>.md` first. Use fresh entries as leads; re-verify current/high-impact questions | `research-cache` |
| 2 | **Capability probe** — identify available MCP and built-in search/fetch tools; no provider is mandatory | `research-web` |
| 3 | **Search** — use the best available engine, then rotate tools/sources on failure instead of stopping | `research-web` |
| 4 | **Source evaluation** — prefer official docs/source repositories, then relevant practitioner evidence; match corroboration depth to decision risk | (you) |
| 5 | **Deep read / reproduce** — fetch useful pages, inspect installed package source, or run a small local experiment when that resolves the question better | `research-web` |
| 6 | **Document reusable findings** — when valuable across sessions, write `.claude/skills/research-cache/cache/<topic>.md` with date · expiry · sources · TL;DR · actionable rules | `research-cache` |
| 7 | **Promote** — if any rule applies project-wide, propose adding it to `CLAUDE.md` (do NOT auto-edit; surface the proposal) | (you) |

Each cache entry has frontmatter `expires_on:` so a future session can detect stale notes without re-reading the body.
