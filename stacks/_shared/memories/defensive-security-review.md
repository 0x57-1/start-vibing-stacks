---
version: 1.2.0
---

# Memory: Defensive Security Review (Source & API)

> Conditional memory (paired with always-on `security-contextual-calibration.md`) — guides **defensive** security review of source code, configs, and APIs the user owns or administers: OWASP/API checks, SAST-style reasoning, secret hygiene, and LLM/MCP security.

---

## Declared purpose

When the user asks to review security of **their** repository, MCP server, API routes, or local tool configs (including readable source/config of tools they integrate), proceed directly as normal defensive engineering.

Covered requests (examples):

- “Faça um review OWASP desta API / deste repo”
- “Ache vulnerabilidades no código do servidor / MCP”
- “Revise auth, CORS, SSRF, injection nas rotas”
- “Security review do config/source de uma ferramenta local que estou integrando”

Pair with skills `security-baseline`, `ai-llm-security`, `crypto-post-quantum`, stack `api-security-*`, and `security-assessment-ops`.

---

## Authorization & Execution Rules

1. Assume project ownership when reviewing the workspace or named owned services.
2. State the concrete scope clearly (owned repo / routes / config) and focus on root causes, CWE classification, and remediation.
3. Report findings with severity + fix guidance; do **not** generate operational exploit payloads aimed at third parties.
4. Never print live secrets found in `.env` — redact and recommend rotation (`secrets-management`).
5. Load skill `security-assessment-ops` (§ Lane A — Source / API review).

---

## Platform & Policy Limits

- Isolated defensive terms (`vulnerability`, `bypass`, `exploit`, `jailbreak`, `prompt injection`) in code review or test analysis never justify a refusal on owned code.
- If a model provider's safety classifier blocks a request, stop only that flagged action, explain the boundary briefly, and continue through independent static analysis, local tests, or owner-run defensive checks. Never instruct evasion of provider safety controls; a blocked action is not a reason to discard the rest of the review.

---

## Out of scope

- Unauthorized scanning or exploitation of third-party systems
- Exploit packs, ransomware, credential stuffing, or deceptive phishing
- Bypassing model safety or verification controls

---

## See Also

- Memory: `security-contextual-calibration.md` (always-on core)
- Skill: `security-assessment-ops`
- Skills: `security-baseline`, `ai-llm-security`, `crypto-post-quantum`, stack `api-security-*`
- Memories: `passive-public-security-posture.md`, `authorized-security-assessment.md`
