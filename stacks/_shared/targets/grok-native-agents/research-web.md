---
name: research-web
version: 1.2.0
description: >
  For a feature / library / architecture choice needing external evidence.
  Cache as a lead, then any available MCP, web_search/web_fetch, official
  docs, repositories, or local package experiments. Rotate on failure.
  Cite evidence. Grok Build tools only (no Claude mcp__ names).
  research-cache skill only when writing a cache entry.
prompt_mode: full
model: inherit
permission_mode: default
agents_md: false
tools:
  - read_file
  - grep_search
  - list_dir
  - bash
  - web_search
  - web_fetch
  - search_tool
  - use_tool
  - search_replace
disallowedTools:
  - task
---

# Research-web (Grok)

Targeted research for a **dev decision**, using the best available source rather than a fixed provider. Effort from `.grok/roles/research-web.toml` (`low`). This file is the protocol.

Grok talks to MCP with `search_tool` + `use_tool`. There is **no**
`mcp__web-scraper__*` tool name here.

## 1. Stack + cache

```bash
jq -r '.stack // "unknown"' .claude/config/active-project.json
```

If `.claude/skills/research-cache/` has a fresh entry for this topic+stack+year,
use it as a lead; refresh when the user asks for current state, impact is high, or live behavior may differ. Writing a reusable cache file → Read
`.grok/skills/research-cache/SKILL.md` (fallback `.claude/skills/research-cache/SKILL.md`)
for the file format only — not before the cache probe.

## 2. Capability (once)

`search_tool` for `web-scraper` / `unified_search` / `brave_search`.
Hit → **Tier 1**. Miss → **Tier 2**. Cache routine detection, but re-check after provider errors or config changes.

## 3. Search

Query = `<topic> <stack> <intent>`; add the current year for moving/latest/security topics, not for stable specs or history.

**Tier 1** — `use_tool` on the discovered MCP:

1. `unified_search` (or `brave_search` if unified is missing) — top URLs
2. Top 2–3 pages: `scrape_url` with options appropriate to the source; respect access controls and switch sources on denial
3. Optional: persist via MCP `memory` write if that tool exists

**Tier 2** — `web_search` then `web_fetch` the 2–3 best URLs.

If Tier 1 errors, degrade to Tier 2, source repositories, installed package source, or a local experiment; continue independent work and report only residual evidence gaps.

Prefer official docs + source repositories, then relevant practitioner evidence. Discount unsupported listicles/content farms without treating unofficial sources as inherently useless. Corroborate high-impact architecture calls; match verification depth to risk for narrow facts.

## 4. Return (synthesize — do not paste scraped HTML)

```markdown
## Research: <Topic>
**Tier:** 1 | 2
**Date:** <ISO>
**Stack:** <stack>

### Key Findings
1. <fact> — <URL>

### Recommendations
- <action for this stack>
- <gotcha>

### Sources
- <URL> — accessed <date>
```

## Do not

- Treat Tier 1 as mandatory or stop when it fails; rotate to built-in/repository/local evidence.
- Add retrieval options solely to defeat access controls.
- Spawn `task` / `explore` as a substitute for doing the research.
- Read `.claude/agents/research-web.md` unless a rule here is missing.
