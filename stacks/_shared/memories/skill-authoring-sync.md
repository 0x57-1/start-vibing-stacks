# Custom Skill Authoring & Cross-CLI Sync

When you finish a **non-trivial, repeatable project task** (a new API integration pattern, custom deployment pipeline, project-specific debugging playbook, code-generation convention, or domain workflow) — OR whenever the user asks to **create, add, save, or extract a skill** — package it as a reusable project skill so future sessions (across Claude, Grok, and Kimi) can reuse it automatically.

## When to propose or create a skill

- **User asks directly** ("create a skill for…", "save this as a skill", "adicione uma skill para…"): create it immediately without asking permission.
- **After completing a repeatable multi-step task** that relied on project-specific conventions, quirks, or commands not covered by existing skills: at the end of your response, briefly offer to save it as a project skill (one concise line — do not create unrequested skills silently).
- **Do NOT create a skill** for one-off bug fixes, trivial edits, or secrets/credentials. Never put API keys, tokens, private URLs, or personal identifiers inside a skill.

## Canonical location & format

Save custom project skills under `.claude/skills/<kebab-slug>/SKILL.md` (or under the active CLI's own folder: `.grok/skills/<kebab-slug>/SKILL.md` or `.kimi-code/skills/<kebab-slug>/SKILL.md` — the `post-tool-use` hook mirrors edits automatically in every direction).

Required structure:

```markdown
---
name: <kebab-slug>
version: 1.0.0
description: >
  Specific trigger description — what this skill covers and when to invoke it.
  Keep narrow so agents load it only when relevant.
---

# <Skill Title>

## Critical Rules (top 80 lines — survives context compaction)
- Rule 1 (concrete, actionable)
- Rule 2

## Procedure / Patterns
...
```

- Keep `SKILL.md` concise and self-contained (≤ 12 KB ideal; put large templates or scripts in `reference/` or `scripts/` beside `SKILL.md`).
- Put the **most important invariants in the first 80 lines** so they survive automatic post-compaction skill truncation.
- Use a unique `<kebab-slug>` that does **not** start with `svs-` (reserved for generated CLI wrappers).

## Automatic cross-CLI mirroring (Claude ↔ Grok ↔ Kimi)

Whenever **any** CLI (`claude`, `grok`, or `kimi`) creates or edits a custom skill file inside:
- `.claude/skills/<slug>/...`
- `.grok/skills/<slug>/...`
- `.kimi-code/skills/<slug>/...`

The `post-tool-use.ts` hook invokes `skill-sync.ts` automatically:
1. Mirrors the full custom skill directory (real file copies — never symlinks) into every other installed CLI target directory present in the project (`.claude/skills/`, `.grok/skills/`, `.kimi-code/skills/`).
2. Records a cross-model handoff in `.claude/state/handoffs.jsonl` so parallel sessions running on another CLI see the new/updated skill immediately.
3. `start-vibing-stacks migrate --apply` **never deletes** user-authored custom skills.
