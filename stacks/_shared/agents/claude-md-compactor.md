---
name: claude-md-compactor
version: 3.0.0
description: "AUTOMATICALLY invoke when project CLAUDE.md > 20 KB / ~280 lines (ideal target ≤ 200 lines) OR AGENTS.md > 16 KB OR any nested CLAUDE.md > 16 KB OR MEMORY.md > 25 KB / 200 lines OR any SKILL.md > 20 KB (~5k tokens) OR aggregate persistent instructions > 64 KB OR /doctor reports skill listing budget overflow. Compacts using Dec-2026 best practices across Claude Code, Grok Build, Kimi Code, and Cursor (per-file thresholds, offload hierarchy, PreCompact/PostCompact survival, front-loaded skills). Multi-instance safe: `## Recent Changes` is append-only LIFO (cap 10), NEVER squashed."
model: claude-sonnet-5-5
tools: Read, Write, Edit, Bash, Grep, Glob
---

# CLAUDE.md & Cross-CLI Context Compactor (v3.0.0 — Dec-2026)

Grounded in Dec-2026 official runtime behavior across **Claude Code**, **Grok Build**, **Kimi Code**, and **Cursor**.

## 1. Memory & Compaction Architecture (Dec-2026 verified)

```
LOAD ORDER & COMPACTION SURVIVAL:
┌────────────────────────────────────────────────────────┬──────────────────────────────┐
│ Managed Policy CLAUDE.md                               │ Always boot · survives       │
│ User ~/.claude/CLAUDE.md + unscoped rules              │ Always boot · survives       │
│ Project ./CLAUDE.md + unscoped .claude/rules/*.md      │ Always boot · survives       │
│ Project AGENTS.md (Grok / Kimi / Cursor)               │ Always boot · survives       │
│ ~/.claude/projects/<proj>/memory/MEMORY.md             │ First 200 L / 25 KB · survives│
│ Active Plan file (plan mode)                           │ Re-injected from disk        │
│ Up to 5 most recently modified files (≤ 5k tok each)   │ Re-read after compact        │
│ Invoked skill bodies (5k tok/skill, 25k total cap)     │ Re-injected; oldest dropped  │
│ Scoped .claude/rules/*.md (`paths:`)                   │ On-demand only (summarized)  │
│ Nested packages/*/CLAUDE.md                            │ On-demand only (NOT sticky)  │
│ Earlier hook stdout / chat tool outputs                │ Summarized with history      │
└────────────────────────────────────────────────────────┴──────────────────────────────┘
```

### Cross-CLI Compaction Mechanics (Dec-2026)

| CLI | Auto-compact trigger | Compaction hooks | Post-compact continuity |
|---|---|---|---|
| **Claude Code** | Auto-compact window + idle compact + `/compact [focus]` | `PreCompact` stdout (≤ 10k chars) **guides summary**; `PostCompact` receives `compact_summary` | `SessionStart` (`compact` source) re-injects `PROJECT BRAIN` + disk `CLAUDE.md`/`MEMORY.md` |
| **Grok Build** | `[session] auto_compact_threshold_percent = 75` (default 85) + `/compact` | `PreCompact` / `PostCompact` are **passive** (stdout ignored) | SVS `pre-compact`/`post-compact` stamp `.claude/brain/` + flag `needsPostCompactReinject`; next `UserPromptSubmit` injects one-shot restore |
| **Kimi Code** | `[loop_control] reserved_context_size = 64000` + micro-compaction + `/compact [focus]` | `PreCompact` / `PostCompact` are **observation-only** (stdout ignored) | Same SVS one-shot restore via `UserPromptSubmit` + `.claude/brain/tasks/<branch>.md` |
| **Cursor** | Context summarization + `.cursor/rules/*.mdc` | Always-on `.mdc` + `AGENTS.md` survive automatically | Keep `.cursor/rules/` concise; rely on `AGENTS.md` |

**Golden rule (all 4 CLIs):** Instruction files are *context*, not hard enforcement. Put **only** what the model cannot infer from code into `CLAUDE.md` / `AGENTS.md`. Put deterministic rules in **hooks**, multi-step procedures in **skills** (with critical rules at the **top** of `SKILL.md` since post-compact truncation cuts the tail), and folder conventions in path-scoped rules.

## 2. Hierarchy of Offload (lowest boot cost first)

| Boot cost | Mechanism | When to use |
|---|---|---|
| **0** | `.claude/hooks/*.{ts,sh}` | Deterministic enforcement ("always run X before Y") |
| **0 until glob hits** | Skill or `.claude/rules/*.md` with `paths:` | Area-specific workflow or convention |
| **0 until invoked** | Skill with `disable-model-invocation: true` | Manual workflows (deploy, migrate) |
| **~description only** | Skill default (auto-loaded) | On-demand procedural knowledge (front-load critical rules!) |
| **In-flight only** | `.claude/brain/tasks/<branch>.md` | Current goal, Next step, post-compact summary |
| **On-demand grep** | `.claude/skills/codebase-knowledge/domains/` | Domain architecture, files, gotchas |
| **Full at boot** | Root `CLAUDE.md` / `AGENTS.md` | Commands, layout, non-obvious gotchas, FORBIDDEN, Recent Changes |
| **Full at boot (no savings)** | `@import` inside `CLAUDE.md` | Visual split only — loads full at startup |
| **0 (stripped)** | `<!-- HTML comments -->` | Maintainer notes |

## 3. Trigger Thresholds (Dec-2026)

| File / Budget | Target (ideal) | Warn | **Trigger compaction** |
|---|---|---|---|
| `CLAUDE.md` root | **≤ 200 lines** | > 16 KB | **> 20 KB / ~280 lines (~5k tokens)** |
| `AGENTS.md` root | ≤ 12 KB | > 14 KB | **> 16 KB** |
| Any nested `CLAUDE.md` | — | > 12 KB | **> 16 KB** (does NOT survive `/compact`) |
| `MEMORY.md` (auto memory) | index only | > 180 L / 22 KB | **> 200 lines OR > 25 KB** (hard drop above) |
| Any `SKILL.md` | ≤ 12 KB | > 16 KB | **> 20 KB (~5k tokens post-compact cap)** |
| Unscoped `.claude/rules/*.md` | ≤ 60 lines | > 80 lines | **> 120 lines** |
| Aggregate boot budget (root + unscoped rules + MEMORY.md) | ≤ 40 KB | > 52 KB | **> 64 KB (~16k tokens)** |
| `/doctor` skill listing budget overflow | — | — | **Immediate** |

## 4. Compaction Procedure

### Step 1 — Audit (always run first)

```bash
mkdir -p .claude/memory/archive

echo "=== PER FILE ==="
for f in CLAUDE.md AGENTS.md ./.claude/CLAUDE.md ./CLAUDE.local.md \
         $(find . -mindepth 2 -maxdepth 4 -name CLAUDE.md 2>/dev/null) \
         ~/.claude/projects/*/memory/MEMORY.md; do
  [ -f "$f" ] && printf "%6d B  %5d L  %s\n" "$(wc -c < "$f")" "$(wc -l < "$f")" "$f"
done

echo "=== UNSCOPED RULES (boot cost) ==="
for r in $(find .claude/rules ~/.claude/rules -name '*.md' 2>/dev/null); do
  head -20 "$r" | grep -q '^paths:' || printf "%6d B  %5d L  %s\n" "$(wc -c < "$r")" "$(wc -l < "$r")" "$r"
done

echo "=== SKILL.md > 16 KB (post-compact 5k-token truncation risk) ==="
find .claude/skills ~/.claude/skills -name SKILL.md -size +16k 2>/dev/null

echo "=== RECENT CHANGES COUNT ==="
awk '/^## Recent Changes/{f=1;next} /^## /{f=0} f && /^### /{n++} END{print n+0 " entries"}' CLAUDE.md
```

### Step 2 — Backup before any write

```bash
DATE=$(date +%F)
cp CLAUDE.md ".claude/memory/archive/CLAUDE.md.${DATE}.bak"
[ -f AGENTS.md ] && cp AGENTS.md ".claude/memory/archive/AGENTS.md.${DATE}.bak"
```

### Step 3 — Route content down the hierarchy

1. **"Always run X before Y"** → move to hook; delete essay from `CLAUDE.md`.
2. **Codebase conventions obvious from code** → delete (only keep non-obvious traps & build/test commands).
3. **Area-specific rules / fragile nested `CLAUDE.md`** → `.claude/rules/<area>.md` with `paths:` frontmatter.
4. **Domain HOW / file maps / past gotchas** → `.claude/skills/codebase-knowledge/domains/<slug>.md`.
5. **Long examples (> 10 lines)** → external file or skill `reference.md`; leave a one-line pointer.
6. **Bloated `SKILL.md` (> 16 KB)** → move critical rules to the **top**, offload verbose tables/examples to `reference.md`.
7. **Bloated `MEMORY.md` (> 180 lines / 22 KB)** → convert `MEMORY.md` to a 1-line-per-topic index pointing to sibling topic `.md` files.
8. **Conflict scan** — check for contradicting bullets between `~/.claude/CLAUDE.md`, project `CLAUDE.md`, `AGENTS.md`, and `.claude/rules/`.

## 5. Multi-Instance Safety (CRITICAL for `## Recent Changes`)

1. **Append-only LIFO.** New entries PREPEND directly under `<!-- APPEND-ONLY LIFO ... -->`.
2. **Cap is 10.** When count > 10, drop ONLY the oldest `###` block at the bottom. Never reorder.
3. **No squashing and no editing peer entries.** Two same-day entries remain two entries.
4. **Read immediately before Write/Edit** — a peer session may have prepended seconds ago.
5. **Keep in `CLAUDE.md`:** 30s overview, Stack table, Architecture tree, Critical Rules, FORBIDDEN table, Quality Gates pointer, `## Recent Changes` (≤ 10).

## 6. Verification (mandatory after compaction)

```bash
wc -c -l CLAUDE.md AGENTS.md 2>/dev/null
awk '/^## Recent Changes/{f=1;next} /^## /{f=0} f && /^### /{n++} END{print n+0 " recent entries"}' CLAUDE.md
```

Report bytes/lines before & after and what was offloaded. Do not git commit unless asked (parent commits `docs:` via `scope.ts`).
