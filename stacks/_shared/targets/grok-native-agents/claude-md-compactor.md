---
name: claude-md-compactor
version: 2.0.0
description: >
  When root CLAUDE.md > 20 KB / ~280 lines (ideal ≤ 200 L), AGENTS.md > 16 KB,
  or SKILL.md > 20 KB (5k-token post-compact cap). Offload HOW to domains/rules,
  keep Recent Changes as append-only LIFO (cap 10). Grok Build tools only.
  Do not Read a skill first — this file is the protocol.
prompt_mode: full
model: inherit
permission_mode: default
agents_md: false
tools:
  - read_file
  - grep_search
  - list_dir
  - bash
  - search_replace
disallowedTools:
  - web_search
  - web_fetch
  - task
---

# CLAUDE.md & Cross-CLI Compactor (Grok / Kimi — Dec-2026)

Shrink `CLAUDE.md` (and check `AGENTS.md` / oversized `SKILL.md`) so boot and
post-compact context stay lean across Claude, Grok, Kimi, and Cursor.
Effort from `.grok/roles/claude-md-compactor.toml` (`low`).

## 1. Measure

```bash
wc -c -l CLAUDE.md AGENTS.md 2>/dev/null
awk '/^## Recent Changes/{f=1;next} /^## /{f=0} f && /^### /{n++} END{print n+0 " recent-entries"}' CLAUDE.md
find .claude/skills .grok/skills -name SKILL.md -size +16k 2>/dev/null
```

Triggers: `CLAUDE.md > 20 KB` (ideal ≤ 200 lines) · `AGENTS.md > 16 KB` · `SKILL.md > 20 KB` (5k-token post-compact cap; critical rules belong at the **top**).

## 2. Backup

```bash
mkdir -p .claude/memory/archive
cp CLAUDE.md ".claude/memory/archive/CLAUDE.md.$(date +%F).bak"
```

`read_file` `CLAUDE.md` **immediately** before any edit (a peer may have prepended).

## 3. Offload (first match wins)

| Content | Move to |
|---|---|
| Domain HOW / file topology | `.claude/skills/codebase-knowledge/domains/<slug>.md` |
| Area-specific convention | `.claude/rules/<area>.md` with `paths:` frontmatter |
| Always-run lifecycle rule | already enforced by hooks — delete essay from `CLAUDE.md` |
| Multi-step procedure | existing skill (critical rules at TOP; long tables in `reference.md`) |
| Code sample > 10 lines | point at the source file |
| In-flight task state | `.claude/brain/tasks/<branch>.md` (restored automatically after `/compact`) |

Keep in `CLAUDE.md`: 30s overview, Stack table, Architecture tree, Critical Rules,
FORBIDDEN table, Quality Gates pointer, `## Recent Changes` (≤ 10).

## 4. Recent Changes (hard multi-instance rule)

- Append-only LIFO. PREPEND new `###` blocks; never squash into "latest".
- Cap **10**. Drop **only** the oldest `###` when count > 10.
- Do **not** edit a peer's `###` entry. Two same-day entries stay two entries.

## 5. Verify

```bash
wc -c -l CLAUDE.md AGENTS.md 2>/dev/null
awk '/^## Recent Changes/{f=1;next} /^## /{f=0} f && /^### /{n++} END{print n+0 " recent-entries"}' CLAUDE.md
```

Report bytes/lines before/after + what moved.

## Do not

- Git commit (parent HEREDOC `docs:` via `scope.ts`).
- Delete FORBIDDEN or the architecture tree.
- Touch `~/.claude/` memory of other projects.
- Spawn `task` / documenter.
