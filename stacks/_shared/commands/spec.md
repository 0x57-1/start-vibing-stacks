---
name: spec
description: Lightweight spec-driven workflow (brainstorm → short spec → atomic plan → RED-GREEN TDD) integrated with decision-records and codebase-knowledge.
version: 1.1.0
---

# /spec — Lightweight Spec-Driven Feature Flow

Use before coding non-trivial features, cross-cutting refactors, or ambiguous requirements. Skip for trivial 1-file bug fixes (use `/fix`).

## 1. Clarify & Ground (2 min)

1. Read `.claude/config/active-project.json` and the matching `.claude/skills/codebase-knowledge/domains/*.md` + `docs/decisions/_index.md`.
2. If requirements have real ambiguity (contracts, auth boundaries, data ownership, edge cases), ask **2–4 crisp, high-signal questions** — never open-ended essays.
3. If the task is already crystal clear, proceed directly to Stage 2.

## 2. Short Spec (`docs/specs/<slug>.md`, ≤ 80 lines)

Write a concise spec before editing source files:

```markdown
# Spec: <Feature Title>

**Date:** YYYY-MM-DD | **Stack:** <stack> | **ADR:** <docs/decisions/NNNN-...md or none>

## Problem & Goal
1–2 sentences on what changes and why.

## Scope / Non-Goals
- **In:** ...
- **Out:** ...

## Contracts (API / Data / UI)
- Endpoints, payloads, DB schema/migrations, or component props.

## Security & Edge Cases
- Auth/authz boundary, validation, rate limits, failure modes, PQC/crypto if applicable.

## Acceptance Criteria
- [ ] Criterion 1 (observable & testable)
- [ ] Criterion 2
```

If this introduces a durable architectural trade-off (new dependency, DB schema pattern, auth mechanism), also record a short ADR via `decision-records`.

## 3. Atomic Plan & Confirmation Gate

Break the spec into small ordered tasks (≤ 5 files per step), listing exact files to create/modify and the verification command for each step.
- **Large / high-impact / destructive / ambiguous plans:** present the plan and ask for **one upfront confirmation** before editing.
- **Routine steps & mid-flight tactical replans:** once approved (or for well-scoped tasks), execute autonomously — if you hit a specific error or need to adjust an internal approach without adding risk or breaking contracts, replan on your own, validate with tests, and continue without pausing to ask.

## 4. RED → GREEN → Refactor (TDD) & Ship

1. **RED:** Write the failing test(s) covering the acceptance criteria first (`tester`).
2. **GREEN:** Implement the minimal clean code to pass tests.
3. **REFACTOR + HYGIENE:** Remove dead code (`dead-code-hygiene`).
4. **GATES:** Run `security-auditor` (if auth/API/crypto/data) → `quality-gate` (typecheck, lint, test, build) → local Playwright check on `127.0.0.1` for web UI.
5. **COMMIT & DOCS:** Commit via `scope.ts commit` (never `git add -A`) → `documenter` → `domain-updater` (prepend `CLAUDE.md ## Recent Changes`).
