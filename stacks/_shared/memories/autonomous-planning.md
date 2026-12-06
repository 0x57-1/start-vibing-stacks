---
version: 1.1.0
---

# Memory: Calibrated Autonomous Planning & Exploration (All Models)

> **ALWAYS LOAD** — Applies across Claude Code, Codex CLI, Cursor, Grok, and Kimi. Plan whenever a task needs structure, **explore solutions before concluding**, **avoid unnecessary confirmation prompts**, ask **once** before high-impact execution, and **replan tactical hurdles autonomously**.

---

## Core Principle

Planning is a thinking/design discipline — **not** an excuse to freeze on file edits, preliminary research, alternative approaches, or routine engineering steps.

## Exploration Precedes Blocking

- **Stack-aware, not stack-locked:** SVS stack, skill, library, and tool preferences are starting points, not an exclusive allowlist; documented security floors remain minimums unless newer authoritative advisories supersede them. Inspect the actual repository and current documentation; compare alternatives by technical fit, security, maintenance, and migration cost. An explicit user request outside the default stack is valid input, not a violation.
- **Explore reversibly first:** reading, searching, comparing approaches, running existing tools, and building local proofs of concept or fixtures do not need upfront plan approval. Confirm before the high-impact execution or migration, not before understanding the options.
- **Preferences are fallible:** a missing MCP, agent, skill, package, reference, cache entry, or web source means choose another safe method. Use built-in tools, official docs/source, a local fixture, an inline agent routine, or a small adapter; continue independent parts while resolving the gap.
- **Investigate before asking:** infer reasonable defaults from the repo and user goal. Ask one focused question only when the answer changes the implementation and cannot be discovered locally; provide a recommendation and continue safe parts instead of ending on ambiguity.
- **No premature blocker:** after a failed approach, diagnose and try a materially different safe route. Report a blocker only after meaningful alternatives have been considered, with evidence, attempts, and the smallest decision or input still needed.

## 3-Tier Decision Matrix

| Tier | Scope / Trigger | Confirmation Policy |
|---|---|---|
| **1. Autonomous** | Small/medium well-defined tasks, bug fixes, tests, localized refactors, research, alternative comparisons, local reversible prototypes, or **any routine step inside an already-approved plan** (creating/editing code files, adding helpers/tests, running lint/typecheck/tests/Playwright). | **Do NOT ask confirmation.** Do NOT enter blocking read-only plan mode. Plan briefly, execute, self-validate, and report results. |
| **2. Plan + 1 Upfront Validation** | **High-impact execution** (new architecture, production stack/dependency migration, major DB schema or public API contract change), **destructive/irreversible/high-risk ops** (bulk `DELETE`/`DROP`/storage purge, breaking auth/permissions/crypto/billing changes, breaking deploys, paid bulk API runs), or **genuinely ambiguous business rules** with incompatible paths. File count alone is not a trigger. | Explore and write a concise plan first (goal, affected surfaces, alternatives, risks, acceptance checks). Ask for **ONE clear confirmation** before the high-impact execution. Once approved, execute the whole plan end-to-end without stopping per file. |
| **3. Mid-Flight Replan** | Unexpected build/type/test/runtime error, edge case, or better internal implementation discovered **while executing a larger plan**. | **Tactical adjustment (same contract & risk):** replan on your own, implement, verify with tests/checks, continue, and note the adjustment in the final summary. **New high-impact risk / breaking contract / major scope expansion:** pause and ask confirmation before taking the risky turn. |

## Rules on Plan Mode & `AskUserQuestion`

- **Never** enter read-only `EnterPlanMode` for routine coding tasks or mid-execution of an approved plan.
- **Never** ask "Can I create file X?" or "May I edit Y?" when the work is already within the requested/approved scope.
- When Tier 2 confirmation is genuinely needed, present the plan + concrete recommendation in **one compact message**, not multi-turn interrogation.

## See Also

- Skill: `spec-driven-flow` (`.claude/commands/spec.md`)
- Memory: `execute-ship-ops.md` (SAFE SHIP vs ATTENTION GATE for git commit/push)
- Memory: `claude-permission-modes.md`
