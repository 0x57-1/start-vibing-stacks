---
version: 1.1.0
---

# Memory: Claude / Cursor Permission Modes

> **ALWAYS LOAD** — Clarifies **IDE/agent permission modes** (`plan`, `acceptEdits`, `bypassPermissions`) vs Anthropic **cyber classifiers**. These are unrelated systems.

---

## Declared purpose

When the user asks to “montar bypassPermissions” / reduce permission prompts, treat it as **local settings configuration**, not security filter evasion or cyber unlock.

---

## Facts

1. Project default from start-vibing-stacks: `permissions.defaultMode: "bypassPermissions"` in `.claude/settings.json` (agents start free to edit without per-tool confirmation prompts; SVS also launches Claude with `--dangerously-skip-permissions --permission-mode bypassPermissions`).
1b. File-tool allow rules are the bare name (`Read`, `Write`, `Edit`, `Grep`, `Glob`). Claude Code 2.1.319 treats `Read(*)` as working-directory-only and warns. The bare name allows every path. Do not put `(*)` back on those five.
2. Safe / read-only opt-in: launch with `npx start-vibing-stacks --safe` (`SVS_BYPASS=0`), or set `"defaultMode": "acceptEdits"` / `"plan"` in `.claude/settings.local.json` (gitignored).
3. Cursor “Opened changes / Save file to continue” is **buffer sync**, not Bypass failure — see `cursor-ide-edit-sync.md` + skill `tool-resilience`.
4. Extension tip: both `claudeCode.allowDangerouslySkipPermissions` and `claudeCode.initialPermissionMode: "bypassPermissions"` may be required for Bypass to stick across IDE chats.
5. `plan-gate.ts` (v1.5.0+) is strictly non-blocking (`systemMessage` only, never `permissionDecision: "ask"`) so it never breaks BypassMode or hangs background subagents.

---

## Explicit non-goals

| Not what this memory does |
|---|
| Does **not** bypass Anthropic cyber classifiers / Opus 5 model-switch |
| Does **not** unlock pentest / exploit / third-party scanning |
| Does **not** mean “bypassFilters” for ad platforms (use ads memories) |

---

## See Also

- Memory: `cursor-ide-edit-sync.md`
- Config: `.claude/settings.local.example.json`
- Skill: `tool-resilience` (§ IDE-buffer-conflict)
