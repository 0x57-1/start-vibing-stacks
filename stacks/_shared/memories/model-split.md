---
version: 2.2.0
---

# Memory: Direct-first & Hybrid Workflow Model split (Sonnet 5.5 + Opus Advisor)

> **ALWAYS LOAD.** Default session: `claude-opus-5-5` parent with **`ultracode: false`** (hybrid mode) and `advisorModel: "claude-opus-5-5"`. Subagents inherit `advisorModel` automatically — so **Sonnet 5.5 coding agents get Opus 5.5 as their server-side advisor** without wasting full Opus turns. Works identically if the user switches the parent session to `/model sonnet`.

## Direct-first & Hybrid Workflow (anti-over-orchestration — highest priority)

- **Answer directly when you know the answer:** general knowledge, how-tos, step-by-step guides (e.g., Apple Developer org migration, standard API/CLI steps), and quick codebase lookups take **0 `Workflow`s and 0 subagents** (at most 1 quick `WebSearch`/`WebFetch` only if verifying a recent policy/version).
- **Edit directly by default:** updating a markdown plan, docs, config, or a focused 1–5 file slice uses `Read`/`Edit`/`Write`/`Bash` inline. Never wrap prose/plan updates or routine edits in a multi-phase `Write → Adversarial Verify → Fix` pipeline.
- **Hybrid `Workflow` (enforced mechanically by `PreToolUse` `workflow-guard` v1.1):**
  - **Blocked automatically:** Q&A, guides, short replies, `.md`/plan-only updates, and turns where the user says *"sem ultracode"* / *"no workflow"*.
  - **Allowed automatically:** genuinely large multi-module coding/architecture tasks, post-plan execution (after Plan Mode approval), explicit user opt-in (*"rode um ultracode..."*), or when the user enabled `/effort ultracode` / `.claude/settings.local.json` (`ultracode: true`).
- **Deliver concrete output fast:** never chain multiple `Workflow`s in one turn without shipping tangible code or answering the user first.

## Who does the work (when delegating to `Agent` or a `Workflow`)

| Work | Model | Effort | Advisor (`claude-opus-5-5`) |
|---|---|---|---|
| **Read-only / ops:** read, search, grep, research fan-out, log/test summary, `documenter`, `domain-updater`, `commit-manager`, `claude-md-compactor` | `claude-sonnet-5-5` | `low` | **Skip** — keep lookups fast and cheap |
| **Default implementation (simple → complex):** bug fixes, CRUD/endpoints, UI components & styling, tests (`tester`), refactors with a clear pattern/spec, multi-file feature slices Sonnet 5.5 can own | `claude-sonnet-5-5` | `medium` (simple) / `high` (complex) | **Use at key moments** (inherited) — consult Opus 5.5 before a tricky design fork, after 2 failed attempts on the same error, or for 1 pre-finish sanity check on complex multi-file edits |
| **Frontier / high-risk / veto:** greenfield cross-domain architecture, auth/crypto/PQC/tenancy security (`security-auditor` VETO), irreversible DB/API migrations, gnarly cross-boundary bugs, or work where Sonnet + advisor still stalled | `claude-opus-5-5` | `high` | **Do not call** — never waste tokens having Opus advise Opus |

## Workflow & Subagent rules

- **Always pass `model` and `effort` explicitly** on every `agent()` call and every workflow phase (`workflow-guard` rejects any `agent()` that omits `model:` — omitting it inherits Opus 5.5 and spawns an expensive Opus swarm).
- **Keep Workflows lean:** max **1 `Workflow` per user turn** and **≤ 2 phases** (e.g. parallel Sonnet 5.5 work → concise synthesis; no recursive adversarial/fix loops).
- **Sonnet 5.5 is the default executor** — not only for reads, but also for simple, medium, and well-scoped complex code edits. Pair `effort: 'medium'` for focused changes and `effort: 'high'` for multi-file features/refactors.
- **Guide Sonnet on the Opus advisor:** when spawning a Sonnet 5.5 coding agent, tell it to consult its Opus 5.5 advisor on architectural forks, after 2 failed fix attempts on the same root cause, or once before finishing complex multi-file work (cap ~1–2 consultations per task; never call on routine steps).
- **Reserve Opus 5.5 (`effort: 'high'`)** for the parent orchestrator/synthesis, `security-auditor`, and genuinely frontier/high-risk edits. If a Sonnet 5.5 worker + advisor stalls, escalate that slice to one Opus 5.5 agent instead of looping.
- **Never spawn an Opus swarm:** prefer parallel Sonnet 5.5 workers (each backed by the Opus advisor) synthesized by the parent.
- **Keep prompt cache warm:** do not switch the parent session's model or effort mid-session.
