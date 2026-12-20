---
version: 1.6.0
---

# Memory: Session speed

> **ALWAYS LOAD.** Anthropic loads `CLAUDE.md` and the first 200 lines (or 25 KB) of auto-memory `MEMORY.md` on every turn. A long always-on file makes every later turn slower and easier to ignore.

## What stays short

- Project `CLAUDE.md`: under 200 lines. Commands, layout, and rules that apply every session. A procedure goes in a skill. A rule for one directory goes in `.claude/rules/` with `paths:`, so it loads when that path is touched.
- An `@import` still loads at session start. It does not make the file cheaper.
- An HTML comment in `CLAUDE.md` is stripped before the prompt. Notes for people go there.
- `MEMORY.md` stays an index. Detail goes in a topic file. Past the first 200 lines, or 25 KB, the rest does not load.

## What stays out of this turn

- Answer general knowledge/guides and edit 1–5 files / docs / plans **directly** (0 `Workflow`s, 0 subagents). `ultracode` stays `false` by default — use a lean ≤2-phase Sonnet 5.5 `Workflow` only on genuinely large multi-module coding/post-plan tasks or when the user opts in.
- When delegation is genuinely warranted (noisy command output, broad search, parallel implementation slices), delegate to Sonnet 5.5 agents (`model-split`: `low` for reads, `medium`/`high` + inherited Opus 5.5 advisor for implementation). The Opus parent keeps synthesis and frontier edits.
- Do not re-read a file already in the turn.
- Do not switch model or effort mid-session. The prompt cache drops.
- Unrelated next task: the user runs `/clear`. The same task, earlier turns finished: `/compact` with a focus. Do not run either unless asked.
