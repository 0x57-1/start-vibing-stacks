---
version: 1.0.0
---

# Memory: Calibrated Autonomous Planning (All Models)

> **ALWAYS LOAD** — Applies across Claude Code, Codex CLI, Cursor, Grok, and Kimi. Plan whenever a task needs structure, **avoid unnecessary confirmation prompts**, ask **once** before large or high-impact changes, and **replan tactical hurdles autonomously** during execution.

---

## Core Principle

Planning is a thinking/design discipline — **not** an excuse to freeze on every file edit or ask permission for routine engineering steps.

## 3-Tier Decision Matrix

| Tier | Scope / Trigger | Confirmation Policy |
|---|---|---|
| **1. Autonomous** | Small/medium well-defined tasks, bug fixes, tests, localized refactors, or **any routine step inside an already-approved plan** (creating/editing code files, adding helpers/tests, running lint/typecheck/tests/Playwright). | **Do NOT ask confirmation.** Do NOT enter blocking read-only plan mode. Plan briefly in thought (or todo list), execute, self-validate, and report results. |
| **2. Plan + 1 Upfront Validation** | **Large plans** (new architecture, cross-domain feature touching ≥ 6–8 files, stack/dependency swap, major DB schema or public API contract change), **destructive/irreversible/high-risk ops** (bulk `DELETE`/`DROP`/storage purge, auth/permissions/crypto/billing changes, breaking deploys, paid bulk API runs), or **genuinely ambiguous business rules** with incompatible paths. | Write a concise plan (goal, affected files/surfaces, risks, acceptance checks) and ask for **ONE clear confirmation** before executing. Once approved, execute the whole plan end-to-end without stopping per file. |
| **3. Mid-Flight Replan** | Unexpected build/type/test/runtime error, edge case, or better internal implementation discovered **while executing a larger plan**. | **Tactical adjustment (same contract & risk):** replan on your own, implement, verify with tests/checks, continue, and note the adjustment in the final summary. **New high-impact risk / breaking contract / major scope expansion:** pause and ask confirmation before taking the risky turn. |

## Rules on Plan Mode & `AskUserQuestion`

- **Never** enter read-only `EnterPlanMode` for routine coding tasks or mid-execution of an approved plan.
- **Never** ask "Can I create file X?" or "May I edit Y?" when the work is already within the requested/approved scope.
- When Tier 2 confirmation is genuinely needed, present the plan + concrete recommendation in **one compact message**, not multi-turn interrogation.

## See Also

- Skill: `spec-driven-flow` (`.claude/commands/spec.md`)
- Memory: `execute-ship-ops.md` (SAFE SHIP vs ATTENTION GATE for git commit/push)
- Memory: `claude-permission-modes.md`
