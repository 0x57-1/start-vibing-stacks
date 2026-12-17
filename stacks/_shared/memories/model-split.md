---
version: 2.0.0
---

# Memory: Model split (Ultracode + Opus Advisor)

> **ALWAYS LOAD.** Default session: `claude-opus-5-5` parent with `ultracode: true` and `advisorModel: "claude-opus-5-5"`. Subagents inherit `advisorModel` automatically — so **Sonnet 5.5 coding agents get Opus 5.5 as their server-side advisor** without wasting full Opus turns. Works identically if the user switches the parent session to `/model sonnet`.

## Who does the work

| Work | Model | Effort | Advisor (`claude-opus-5-5`) |
|---|---|---|---|
| **Read-only / ops:** read, search, grep, research fan-out, log/test summary, `documenter`, `domain-updater`, `commit-manager`, `claude-md-compactor` | `claude-sonnet-5-5` | `low` | **Skip** — keep lookups fast and cheap |
| **Default implementation (simple → complex):** bug fixes, CRUD/endpoints, UI components & styling, tests (`tester`), refactors with a clear pattern/spec, multi-file feature slices Sonnet 5.5 can own | `claude-sonnet-5-5` | `medium` (simple) / `high` (complex) | **Use at key moments** (inherited) — consult Opus 5.5 before a tricky design fork, after 2 failed attempts on the same error, or for 1 pre-finish sanity check on complex multi-file edits |
| **Frontier / high-risk / veto:** greenfield cross-domain architecture, auth/crypto/PQC/tenancy security (`security-auditor` VETO), irreversible DB/API migrations, gnarly cross-boundary bugs, or work where Sonnet + advisor still stalled | `claude-opus-5-5` | `high` | **Do not call** — never waste tokens having Opus advise Opus |

## Ultracode rules

- **Always pass `model` and `effort` explicitly** on every `agent()` call and every workflow phase. Omitting `model` inherits the Opus 5.5 parent and silently burns Opus on Sonnet-grade work.
- **Sonnet 5.5 is the default executor** — not only for reads, but also for simple, medium, and well-scoped complex code edits. Pair `effort: 'medium'` for focused changes and `effort: 'high'` for multi-file features/refactors.
- **Guide Sonnet on the Opus advisor:** when spawning a Sonnet 5.5 coding agent, tell it to consult its Opus 5.5 advisor on architectural forks, after 2 failed fix attempts on the same root cause, or once before finishing complex multi-file work (cap ~1–2 consultations per task; never call on routine steps).
- **Reserve Opus 5.5 (`effort: 'high'`)** for the parent orchestrator/synthesis, `security-auditor`, and genuinely frontier/high-risk edits. If a Sonnet 5.5 worker + advisor stalls, escalate that slice to one Opus 5.5 agent instead of looping.
- **Never spawn an Opus swarm:** prefer parallel Sonnet 5.5 workers (each backed by the Opus advisor) synthesized by the parent.
- **Keep prompt cache warm:** do not switch the parent session's model or effort mid-session.
