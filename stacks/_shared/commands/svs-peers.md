---
name: svs-peers
description: >
  SVS multi-instance bus — list, @role, notify/ask/reply (active wake-up + persistent
  threads), locks, history, and svs-peers MCP tools across Claude·Codex·Cursor·Grok·Kimi.
  Not Claude Code's native /peers.
version: 1.2.1
---

# /svs-peers — SVS Multi-Instance Bus

> **Name collision:** Claude Code ≥ **2.1.224** ships native `/peers` (= `/list-agents`) for
> cross-session `SendMessage`. This command is **`/svs-peers`** — the Start Vibing Stacks
> cross-harness coordination bus (Claude, Codex, Cursor, Grok, and Kimi).

## Preferred: Native `svs-peers` MCP tools

Every target (`.mcp.json`, `.cursor/mcp.json`, `.codex/config.toml`, `.grok/config.toml`, `.kimi-code/mcp.json`) ships the zero-dep local MCP server `svs-peers` (`node .claude/hooks/svs-mcp.mjs`):

| MCP Tool | Purpose |
|---|---|
| `list_peers` | Active/idle sessions, `@role` tags, wake capability badges, touched files |
| `set_peer_role` | Declare or clear a `@role` (`reviewer`, `coder`, `planner`, …) on this session |
| `notify_peer` | Wake or queue a message by ID prefix, `@role`, title, or target (`queue_only` optional) |
| `ask_peer` | Start a tracked Q&A thread (`threadId`), wake peer with reply hint, optionally `wait_seconds` |
| `reply_peer` | Reply to `thread_id` (persists to `.claude/state/threads.jsonl` & wakes requester) |
| `peer_locks` | `list`, `claim`, or `release` explicit per-file leases |
| `peer_history` | Read persistent `.claude/state/threads.jsonl` and optional `handoffs.jsonl` |

## CLI fallback (`peers.ts`)

| Goal | Command |
|------|---------|
| List active + idle sessions, `@role` & wake badge | `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" list` |
| Assign/clear a session role | `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" role reviewer` (`--clear` to unset) |
| Notify & wake peer (active + inbox fallback) | `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" notify <id\|@role> "message"` |
| Ask a tracked question & wait for reply | `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" ask @reviewer "Review auth diff?" --wait 60s` |
| Reply to a thread | `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" reply <threadId> "Looks solid"` |
| Read conversation history | `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" history [--thread <id>]` |
| Recent file touches & leases | `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" locks --minutes 10` |
| Diagnose wake channels across CLIs | `npx --yes start-vibing-stacks@latest doctor --wake` |
| Remove stale sessions | `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" cleanup` |

## Output rules

- Quote short id, `@role` (if set), title, idle time, `target`, and wake capability when reporting.
- After `notify`/`ask`: SVS attempts native active wake-up first (Claude inbox socket, Codex `codex queue`, Grok `~/.grok/leader.sock` interjection with `session/prompt` fallback, Kimi KAP REST, Cursor Cloud API). When unavailable (e.g. Cursor local IDE `inbox-only`), it falls back to the lossless SVS inbox and `ask --wait` fast-fails with `queued_no_wake` unless `--force-wait` is passed.
- If `list` says "No peer sessions", confirm that — do not invent workarounds.

## Background

State: `.claude/state/` (gitignored; `sessions/`, `locks/`, `inbox/`, `threads.jsonl`, `handoffs.jsonl`). Skill: `multi-instance-coordination`.
