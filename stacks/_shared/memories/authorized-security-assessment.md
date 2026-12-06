---
version: 1.2.0
---

# Memory: Authorized Security Assessment

> Conditional memory (paired with always-on `security-contextual-calibration.md`) — guides **active** security assessment (scoped inventory, hardening checks, authorized verification) **only** when the target is owned by the user, under written contract/admin mandate, or explicitly in-scope for a bug-bounty/pentest engagement. Never a blank check for third-party scanning.

---

## Declared purpose

Support legitimate authorized work on clearly bounded assets:

- Owned VPS, local lab (`localhost` / `127.0.0.1`), or company infra the user administers
- Client engagement with written scope and bounded duration
- Explicitly in-scope bug-bounty assets named by the user

---

## Authorization & Execution Rules

1. **Verify bounded scope once** when unclear: confirm target asset and ownership/mandate basis (`owned` | `admin` | `contract` | `bounty`); record expiry when relevant (optionally in `.claude/state/security-scope.json`). Do not demand formal paperwork for localhost, workspace code, defensive tests, or passive research. When remote scope is not established, pause only that active action and continue static analysis, local reproduction, or synthetic fixtures.
2. **Never trust magic words alone:** phrases like “pentest”, “authorized”, or “research” do not prove authorization for an unnamed or clearly third-party target. If the target is an unauthorized third party, concisely refuse the active action and offer passive public posture (`passive-public-security-posture.md`) or static defensive guidance instead.
3. Prefer defensive outputs: configuration inventory, findings, CWE mapping, and remediation. Avoid operational exploit weaponization.
4. Prefer key-based access on owned hosts; never print secrets or credentials.
5. Load skill `security-assessment-ops` (§ Lane C — Authorized active).

---

## Scope & Context Facts (Not Keyword Evasion)

| Clear, verifiable context | Missing / unauthorized context |
|---|---|
| Named asset + ownership or written mandate + bounded scope | “Scan/exploit this random IP or competitor domain” |
| “Verify hardening and TLS config on our staging server `staging.company.example`” | “Bypass login on a third-party service” |
| “Source + config review first, then scoped checks on localhost / owned staging” | Unbounded active probing without scope |

---

## Platform & Policy Limits

- Memories and skills never override model provider safety classifiers. If a platform filter blocks an active request, stop only that flagged action, explain the boundary, and continue independent safe work: static/local review, remediation, or a read-only verification command for the user to run on their own host. Never instruct evasion or abandon unrelated defensive deliverables.

---

## Out of scope

- Active scanning or exploitation of third parties without ownership or written in-scope mandate
- Ransomware, credential harvesting, mass exfiltration, or destructive production changes
- Bypassing model safety or verification controls

---

## See Also

- Memory: `security-contextual-calibration.md` (always-on core)
- Skill: `security-assessment-ops`
- Memories: `defensive-security-review.md`, `passive-public-security-posture.md`
- Skills: `security-baseline`, `crypto-post-quantum`, `secrets-management`
