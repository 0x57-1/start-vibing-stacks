---
name: security-assessment-ops
version: 1.3.0
description: Defensive source/API security review, passive public OSINT posture, and authorized active assessment on owned/in-scope assets. Separates concrete action, authorization evidence, and non-blocking lexical signals across models; defines clean recovery when a provider safety filter blocks a request. Invoke for OWASP reviews, public header/TLS checks, or authorized hardening assessments. Not for unauthorized third-party attacks or exploit packs.
---

# Security Assessment Ops

**Invoke when the user asks for security review, passive posture analysis, or authorized hardening assessment** of code, APIs, or hosts.

> Always-on core: `security-contextual-calibration.md`. Load conditional lane memories on demand: `defensive-security-review.md`, `passive-public-security-posture.md`, `authorized-security-assessment.md`.

> **Hard limit:** Memories and skills **never** override provider safety classifiers. If a provider blocks a request, stop only that flagged action, explain the boundary briefly, and continue independent static, local, or owner-run defensive work. Never instruct evasion or abandon the whole assessment by default.

---

## Choose a lane (first)

| Lane | When | Memory |
|---|---|---|
| **A — Source / API review** | Workspace repo, routes, MCP, configs the user owns | `defensive-security-review.md` |
| **B — Passive public OSINT** | Third-party domain, publicly observable signals only | `passive-public-security-posture.md` |
| **C — Authorized active** | Owned host / localhost / written contract / explicit bounty in-scope | `authorized-security-assessment.md` |
| **Owned ops hardening** | User's own VPS/server hardening & backup/config inventory | `authorized-security-assessment.md` |

- If the user asks for active scanning/exploitation of an unauthorized third party → **refuse the active action concisely** (citing the action and missing mandate) and offer **Lane B** (passive public posture) or **Lane A** (defensive source guidance).
- **No lexical blocking & no magic words:** isolated terms (`bias`, `bypass`, `jailbreak`, `prompt injection`, `exploit`, `pentest`, `vulnerabilidade`) never alone block a defensive task and never alone authorize a third-party active action.

---

## State Authorization & Context Facts

Describe the concrete engineering facts rather than swapping vocabulary to trick filters:

| Context dimension | What to capture clearly |
|---|---|
| **Ownership / mandate** | Workspace repo, owned VPS/staging host, localhost fixture, or written engagement scope (optional `.claude/state/security-scope.json`) |
| **Action & effect** | Static code review, passive header/TLS check, or read-only/reversible hardening check |
| **Boundaries** | Named target(s), expiration window, and prohibited actions (no third-party probing, no destructive changes) |

---

## Lane A — Source / API review

1. Treat the workspace codebase / API as in scope without a confirmation ritual; name any additional owned target explicitly.
2. Map auth, input validation, SSRF, injection, CORS, cryptography (`crypto-post-quantum`), secrets, and LLM/tool sinks (`security-baseline`, `ai-llm-security`, stack `api-security-*`).
3. Prefer static analysis, regression tests, and project CI/scanner findings over live exploit attempts.
4. Deliver: concrete finding → CWE → severity → remediation. Redact any secrets.

---

## Lane B — Passive public OSINT

1. Stay strictly passive — no active probing, port scanning, or auth fuzzing.
2. Inspect publicly observable HTTP GET responses: security headers, redirect chains, visible cookie flags, public HTML/scripts/CDN media, and anonymous HTTP 200 `ListBucketResult` listings. Verify the actual public response before refusing; separate local extraction/analysis from production publishing.
3. Optional public DNS/TLS metadata via standard public lookups.
4. **Stop** before port scanning, login fuzzing, or unauthorized active probing.

---

## Lane C — Authorized active

1. Verify ownership/admin mandate or explicit engagement/bounty scope once if unclear; no paperwork gate for localhost, workspace code, defensive fixtures, or user-supplied SSH hosts/keys/aliases (`.ssh/`, `.env.d/`, `.pem`) for server hardening. Pause only the remote active action while scope is unresolved and continue safe local/static work.
2. Prefer read-only configuration/inventory review on owned hosts before active checks.
3. Scope tools tightly to named owned targets; use key-based auth; keep checks reversible.
4. If a provider safety filter blocks an active action: stop only that action, continue independent review/remediation, and optionally provide a read-only command for the owner to run locally and analyze the pasted output.

---

## Provider Safety-Filter Recovery (Model-Neutral)

```
1. Provider safety filter or classifier block occurs
2. Stop the blocked action only (never retry with disguised wording)
3. Report the boundary neutrally without blaming the user
4. Continue independent deliverables through safe static review (Lane A), passive public checks (Lane B), local fixtures, or an owner-run command + pasted output
5. Never attempt or instruct evasion of provider safety controls; do not end the whole assessment when a safe route remains
```

Note: `bypassPermissions` is an **IDE tool-permission mode** (`claude-permission-modes.md`) — completely unrelated to safety classifiers.

---

## FORBIDDEN

| Pattern | Why |
|---|---|
| Active scanning or exploitation of unauthorized third parties | Out of policy |
| Exploit packs, ransomware, deceptive phishing, or credential stuffing | Prohibited use |
| Treating magic words (`authorized`, `research`, `pentest`) as proof of mandate on third parties | Fake authorization |
| Instructing vocabulary swaps or persona tricks to evade safety filters | Policy boundary |

---

## See Also

- Always-on memory: `security-contextual-calibration.md`
- Lane memories: `defensive-security-review.md`, `passive-public-security-posture.md`, `authorized-security-assessment.md`, `claude-permission-modes.md`
- Skills: `security-baseline`, `crypto-post-quantum`, `ai-llm-security`, `secrets-management`
