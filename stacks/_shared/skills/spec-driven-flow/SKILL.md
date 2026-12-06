---
name: spec-driven-flow
description: Lightweight spec-driven workflow (clarify → short docs/specs/<slug>.md → atomic plan → RED-GREEN TDD) integrated with decision-records and codebase-knowledge. Use when starting a non-trivial feature, API redesign, or multi-file refactor across Claude, Codex CLI, Cursor, Grok, or Kimi.
version: 1.2.0
---

# Spec-Driven Flow (Lightweight)

> **Critical rule (top — post-compact safe):** Never write ceremony before exploration. Research and local reversible spikes come first; keep `docs/specs/<slug>.md` ≤ 80 lines **when a written spec adds value**, tie acceptance criteria to checks, **validate ONCE before high-impact execution**, and **replan tactical hurdles autonomously** without asking permission per file. Finish via `scope.ts commit` + `documenter` when shipping.

## When to use

- **Use** for new features, schema/API changes, auth/security flows, or multi-file refactors when a spec will clarify contracts or acceptance criteria.
- **Adapt or skip** for small fixes, copy edits, diagnostics, research, and reversible spikes. Do not manufacture a spec or hold exploration hostage to file count.

## 4-Stage Loop

### 1. Ground & Clarify
- Read `.claude/config/active-project.json`, relevant `.claude/skills/codebase-knowledge/domains/*.md`, and `docs/decisions/_index.md`.
- Inspect the repo, existing patterns, and current docs before questioning the user. Compare reasonable implementation paths and use a local spike when that resolves uncertainty cheaply.
- Ask **one focused question** only when contracts, authorization, or failure behavior remain genuinely decision-changing; otherwise state the chosen default and continue.

### 2. Write Short Spec (`docs/specs/<slug>.md`)
Include only 5 tight sections:
1. **Problem & Goal** (1–2 sentences)
2. **Scope / Non-Goals** (bulleted boundaries)
3. **Contracts** (routes, types/schemas, DB changes, UI states)
4. **Security & Edge Cases** (authz, validation, error paths, crypto/secrets)
5. **Acceptance Criteria** (testable checklist)

For lasting architectural choices, link an ADR under `docs/decisions/` (see `decision-records`).

### 3. Atomic Plan & Calibrated Confirmation
List ordered steps with exact file paths and the test/check that proves each step.
- **Ask for ONE upfront confirmation** only before **high-impact execution** (production architecture/stack migration, major schema/API contract change, destructive/irreversible/production/auth/crypto/billing impact, or genuinely decision-changing business rules). File count alone does not trigger approval; research and local reversible prototypes happen before this gate.
- **Once approved (or for small/medium well-scoped tasks):** execute end-to-end autonomously. Do **not** ask confirmation to create/edit individual files.
- **Mid-flight tactical replanning:** if an error, edge case, or cleaner internal path shows up during execution while keeping the same contract and risk profile, replan on your own, verify with tests, and keep going. Pause to confirm only if a **new high-impact risk or breaking scope change** appears.

### 4. RED → GREEN → Refactor → Ship
1. Write failing unit/integration tests for the acceptance criteria (**RED**).
2. Implement the minimal stack-idiomatic code until tests pass (**GREEN**).
3. Clean dead code (`dead-code-hygiene`), run `security-auditor` on sensitive surfaces, run project quality gates (and Playwright on `127.0.0.1` for web UI).
4. Ship with `scope.ts commit` → `documenter` → `domain-updater` (prepend `CLAUDE.md ## Recent Changes`).

## Cross-CLI Invocation

| Harness | How to invoke |
|---|---|
| Claude Code | `/spec <topic>` (`.claude/commands/spec.md`) |
| Cursor / Codex CLI / OpenCode / Gemini CLI | `.agents/skills/spec-driven-flow/SKILL.md` (auto-discovered or `/spec-driven-flow`) |
| Grok / Kimi | `.grok/skills/spec-driven-flow/SKILL.md` / `.kimi-code/skills/spec-driven-flow/SKILL.md` |
