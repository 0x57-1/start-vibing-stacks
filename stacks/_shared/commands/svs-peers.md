---
name: svs-peers
description: >
  SVS multi-instance bus — list/notify (with active wake-up)/locks/cleanup for
  Claude·Codex·Cursor·Grok·Kimi sharing a project via .claude/state/. Not Claude Code's native /peers.
version: 1.1.0
---

# /svs-peers — SVS Multi-Instance Bus

> **Name collision:** Claude Code ≥ **2.1.224** ships native `/peers` (= `/list-agents`) for
> cross-session `SendMessage`. This command is **`/svs-peers`** — the Start Vibing Stacks
> file-lock + inbox bus (Claude **and** Kimi/Grok). See memory `claude-cross-session-messaging`.

Use when the user asks:

- "is there another Claude / Kimi / Grok in this folder?"
- "who touched `src/x.ts`?"
- "tell the other instance I finished auth" (**Kimi/Grok**, or Claude when you need the SVS inbox)
- "clean up dead sessions"

For **Claude ↔ Claude text mid-turn**, prefer native messaging (`ListAgents` / `SendMessage` / `/list-agents`).

## Usage

Run via Bash:

| Goal | Command |
|------|---------|
| List active + idle sessions & wake mode | `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" list` |
| Notify & wake peer (active + inbox fallback) | `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" notify <id-prefix> "message"` |
| Notify passively (queue only, no wake) | `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" notify --queue-only <id-prefix> "message"` |
| Recent file touches & leases | `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" locks --minutes 10` |
| Remove stale sessions | `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" cleanup` |

`<id-prefix>` = 8-char short id from `list`, a target name (`claude`/`codex`/`cursor`/`grok`/`kimi`), or a title substring.

## Output rules

- Quote short id, title, idle time, `target`, and wake capability when reporting.
- After `notify`: SVS attempts native active wake-up first (Claude inbox socket, Codex `codex queue`, Grok `~/.grok/leader.sock`, Kimi KAP `POST /api/v1/sessions/{id}/prompts`, Cursor Cloud `POST /v1/agents/{id}/runs`). When active wake is unavailable (e.g. Cursor local IDE, plain Grok/Kimi TUI without leader/KAP), it automatically falls back to the lossless SVS inbox (`.claude/state/inbox/`).
- If `list` says "No peer sessions", confirm that — do not invent workarounds.

## Background

State: `.claude/state/` (gitignored). Skill: `multi-instance-coordination`. Memory: `claude-cross-session-messaging`.
