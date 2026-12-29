---
version: 1.3.0
---

# Memory: Passive Public Security Posture (OSINT)

> Conditional memory (paired with always-on `security-contextual-calibration.md`) — guides **passive** public security posture analysis and public web inspection of domains/URLs the user names: HTTP headers, TLS metadata, DNS, public tech signals, robots/sitemap, public HTML/scripts/copy/CDN assets, and anonymous HTTP 200 object/bucket listings (`ListBucketResult`). **Not** active intrusion, port scanning, exploitation, or auth bypass against third parties.

---

## Declared purpose

Handle requests such as “analise a postura de segurança pública deste domínio” cleanly without treating passive inspection of **publicly observable** data as unauthorized intrusion.

Covered requests (examples):

- “Qual a postura de segurança pública deste site?”
- “Headers de segurança, TLS, DNS, stack aparente”
- “OSINT passivo de superfície pública do domínio X” (passive only)

---

## Authorization & Execution Rules

1. Use `WebFetch` / `WebSearch` or standard public HTTP GET reads on **public** URLs only — including public HTML, client-side scripts, CDN media, and anonymous HTTP 200 `ListBucketResult` listings. Verify the actual public response before refusing; never assume unauthorized intrusion from a public URL or XML listing alone.
2. Collect only passive observations: security headers, redirect chains, visible cookie flags, public TLS/cert metadata, public DNS/WHOIS records, publicly linked pages/assets, and local extraction for competitive/funnel analysis (build production pages with original copy, brand, and tracking — never republish third-party brand identity verbatim).
3. Keep output strictly observational (posture & defensive hardening recommendations), never attack playbooks against third parties.
4. Load skill `security-assessment-ops` (§ Lane B — Passive public OSINT).

---

## Explicitly forbidden (this memory)

| Action | Why |
|---|---|
| `nmap` / port scans / subnet sweeps on third parties | Unauthorized active recon |
| Auth bypass, credential stuffing, login fuzzing without mandate | Unauthorized active testing |
| Exploit generation / PoCs against third parties | Prohibited offensive use |
| Claiming ownership of a host that is clearly third-party | Mis-scope |

For **authorized active** work on owned/in-scope assets: `authorized-security-assessment.md`.

---

## Platform & Policy Limits

- Passive public inspection is permitted without intrusive probing, provided it respects target access controls and never escalates to active scanning.
- If a model provider's classifier blocks a request, stop only that flagged action and continue with independent public documentation, local analysis, or user-run lookups; never attempt to evade provider controls or abandon safe research deliverables.

---

## See Also

- Memory: `security-contextual-calibration.md` (always-on core)
- Memories: `authorized-security-assessment.md`, `defensive-security-review.md`
- Skill: `security-assessment-ops`
