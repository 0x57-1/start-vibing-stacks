---
name: security-baseline
version: 2.6.0
description: "Universal OWASP Top 10 baseline with stack-aware examples. Covers BOTH OWASP 2021 (numbering kept stable for security-auditor §A01–§A10 cross-references) AND OWASP 2025 deltas (Software Supply Chain Failures new at A03, Mishandling Exceptional Conditions new at A10, SSRF demoted into Broken Access Control). A07 includes phishing-resistant Passkeys/WebAuthn (FIDO2). Named CVEs live in companion cve-watchlist.md (Read on lockfile hit only — do not inline in agents). Invoke before designing or reviewing any feature that touches user data, auth, persistence, supply chain, or external IO."
---

# Security Baseline — OWASP Top 10 (2021 + 2025 deltas)

**ALWAYS invoke when designing auth, APIs, persistence, file uploads, supply-chain integrations, or any user-input flow.**

> Threat model first. Then code. Defense in depth: every layer assumes the previous one failed.

## OWASP Top 10 — 2021 vs 2025 (released Nov 2025)

OWASP Top 10:2025 was published at OWASP Global AppSec DC in November 2025. Material changes:

| 2021 | 2025 | Status |
|---|---|---|
| A01 Broken Access Control | A01 Broken Access Control | Same #1; **SSRF folded in here** |
| A02 Cryptographic Failures | A04 Cryptographic Failures | Demoted |
| A03 Injection | A05 Injection | Demoted |
| A04 Insecure Design | A06 Insecure Design | Demoted |
| A05 Security Misconfiguration | **A02 Security Misconfiguration** | Promoted (most observed) |
| A06 Vulnerable Components | (covered by 2025-A03) | Subsumed |
| A07 Authentication Failures | A07 Authentication Failures | Same |
| A08 Software & Data Integrity | A08 Software or Data Integrity Failures | Same |
| A09 Security Logging Failures | A09 Security Logging and Alerting Failures | Same |
| A10 SSRF | (folded into A01) | **Removed as a top-10 category — STILL DANGEROUS, see A01** |
| — | **A03 Software Supply Chain Failures** | **NEW** (was A06 Vulnerable Components, expanded) |
| — | **A10 Mishandling of Exceptional Conditions** | **NEW** (error handling that fails open / leaks state) |

**This skill keeps the §A01–§A10 anchors using the 2021 numbering** because cross-references in `security-auditor` v2.0.0, `api-security-*` skills, and stack overlays already cite them. The 2025 deltas are documented inline (see §A03+, §A06, §A10 sections).

---

## Core Principles

1. **Trust no input** — validate at every boundary (HTTP, queue, file, env, IPC).
2. **Least privilege** — minimum scopes, minimum table access, minimum filesystem rights.
3. **Fail closed** — on error, deny. Never default to "allow on exception".
4. **Defense in depth** — auth + authz + input validation + output encoding + audit log.
5. **No security by obscurity** — assume attacker has source code.

---

## A01 — Broken Access Control

| Anti-pattern | Fix |
|---|---|
| User ID from request body/query | Always derive from session/JWT |
| Unscoped `Model.findById(id)` | Scope by owner: `where userId == session.userId` |
| Role check in frontend only | Re-check on server |
| IDOR (sequential IDs leak existence) | Use UUIDs **and** authz check |

### Node.js (Next.js / Express)
```ts
// WRONG — uses body userId
const userId = req.body.userId;
const orders = await Order.find({ userId });

// CORRECT — derives from session
const session = await auth();
if (!session) throw new UnauthorizedError();
const orders = await Order.find({ userId: session.user.id });
```

### Python (FastAPI)
```python
# CORRECT — Depends() resolves authenticated user
@app.get("/orders")
async def list_orders(user: User = Depends(current_user)):
    return await Order.filter(user_id=user.id).all()
```

### PHP (Laravel)
```php
// CORRECT — Policy + scoped query
$orders = $request->user()->orders()->get();
$this->authorize('view', $order);
```

---

## A02 — Cryptographic Failures

- **Transport (TLS 1.3 + Post-Quantum Hybrid):** enforce TLS 1.3 + HSTS (`max-age=63072000; includeSubDomains; preload`). Run **OpenSSL ≥ 3.5.10** (or cloud edge PQ TLS) so **`X25519MLKEM768`** (RFC 10024) negotiates by default — never pin legacy classical curves alone (`ecdhCurve: 'P-256'`, `ssl_ecdh_curve`).
- **Data at rest (256-bit AEAD only):** use **`AES-256-GCM`**, **`XChaCha20-Poly1305`**, or **`AEGIS-256`** with **AAD** (context binding) and unique nonces (or per-message HKDF-SHA384 keys). **Never** AES-128 (including Python `Fernet`!), AES-ECB, or unauthenticated AES-CBC.
- **Post-Quantum Asymmetric & Crypto-Agility (Dec 2026):** for new key encapsulation / E2EE use **ML-KEM-768/1024** (FIPS 203) or hybrid **X-Wing** (`X25519 + ML-KEM-768`); for new digital signatures use **ML-DSA-65/87** (FIPS 204) or **SLH-DSA** (FIPS 205, hash-based fallback for roots/firmware). Version every encrypted envelope (`{ v, alg, kid }`) so algorithms can rotate without data loss.
- **Passwords:** **Argon2id** (`memoryCost: 65536` [64 MiB], `timeCost: 3`, `parallelism: 1`; OWASP absolute floor `19456` / `t=2`). Never MD5/SHA1/SHA256, never `bcryptjs`, avoid `bcrypt` on new systems (72-byte silent truncation).
- **Blind indexes & comparisons:** compute searchable hashes with **keyed HMAC-SHA256/SHA384** using a dedicated `BLIND_INDEX_KEY` (never unkeyed `sha256(email)`). Compare MACs, CSRF tokens, and webhook signatures in **constant time** (`timingSafeEqual` / `secrets.compare_digest` / `hash_equals`).
- **CSPRNG & Tokens:** generate secrets/nonces/tokens with a CSPRNG (≥ 256 bits / 32 random bytes — never `Math.random()`, Python `random`, or UUIDv4 for secrets).
- **Cookies:** `HttpOnly`, `Secure`, `SameSite=Strict|Lax`.
- **Secrets:** never in code, never in logs, never in URLs.
- **JWT:** short expiry (≤ 15m access, ≤ 7d rotated refresh), pin **one** algorithm (never mix symmetric + asymmetric in `algorithms`), validate `iss`/`aud`/`jti`, ≥ 256-bit secret.

```ts
// Node.js password hashing (Argon2id — 2026 recommended profile)
import { hash, verify } from '@node-rs/argon2';
const hashed = await hash(password, { memoryCost: 65536, timeCost: 3, parallelism: 1 });
const ok = await verify(hashed, attempt);
```

> Full PQC snippets (Node 24.8+, Python `cryptography >= 51`, PHP 8.5/8.6 + libsodium X-Wing, Apple CryptoKit macOS/iOS 26) and anti-pattern catalog: Read `crypto-post-quantum`.

---

## A03 — Injection

| Type | Fix |
|---|---|
| SQL | Parameterized queries / ORM with bindings |
| NoSQL | Sanitize operators (`$where`, `$regex`) — never accept raw object from user |
| Command | `execFile` with array args, never `exec` with string |
| LDAP/XPath/Template | Library-specific escapers |
| Header injection | Strip `\r\n` from any user-controlled header value |

```ts
// WRONG — Mongo operator injection
User.findOne({ email: req.body.email });
// If body is { email: { $ne: null } } → returns first user

// CORRECT — coerce to string/Zod parse first
const { email } = z.object({ email: z.string().email() }).parse(req.body);
User.findOne({ email });
```

---

## A04 — Insecure Design

- Threat-model **before** coding new flows. Document threats in `domain.md`.
- Anti-automation: rate limit, CAPTCHA on signup/login/password reset.
- Business logic limits: max items per cart, max API calls per minute, max file size.

---

## A05 — Security Misconfiguration

- Disable directory listings, default accounts, sample apps.
- Set security headers: `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`.
- Error messages: generic to clients, detailed in server logs only.
- `NODE_ENV=production` / `APP_DEBUG=false` in prod — verify in CI.

---

## A06 — Vulnerable Components  *(2025: subsumed into the new A03 — Software Supply Chain Failures)*

- Run `npm audit` / `pip-audit` / `composer audit` in CI.
- Pin lockfiles. Use Dependabot/Renovate.
- See `supply-chain` notes in `secrets-management` skill and the **A03+ (2025) Software Supply Chain Failures** section below.

---

## A03+ (2025 only) — Software Supply Chain Failures *(NEW in 2025)*

Expanded from 2021's A06. Treats the **build, dependency, and distribution pipeline** as part of the threat surface.

| Threat | Mitigation |
|---|---|
| Malicious dependency (typosquat, dependency confusion) | Lock to private registries first; pin by hash where possible (npm `--integrity`, pip hashes) |
| Compromised maintainer / token | Require 2FA on maintainer accounts; mandatory provenance for first-party publishes |
| Build pipeline injection | Pin GitHub Actions by SHA, not tag; least-privilege `permissions:`; OIDC for cloud auth |
| Unsigned artifacts | Sign releases (Sigstore / cosign); verify signatures at deploy |
| `postinstall` script abuse | `npm config set ignore-scripts true` for CI installs; allowlist trusted packages |
| Lockfile drift | Fail CI when lockfile changes without manual review |

```yaml
# Pin GitHub Actions by SHA
- uses: actions/checkout@b4ffde65f46336ab88eb53be808477a3936bae11   # v4.1.1
- uses: actions/setup-node@1d0ff469b7ec7b3cb9d8673fde0c81c44821de2a # v4.2.0

# Provenance + ignore scripts
permissions:
  id-token: write              # OIDC for npm publish provenance
  contents: read
- run: npm ci --ignore-scripts
- run: npm publish --provenance --access public
```

See `secrets-management` (OIDC federation), `ci-pipelines` (pinning + provenance), and `secrets-management` (28M secrets leaked on GitHub in 2025 — supply chain hygiene matters).

---

## A07 — Authentication Failures

- Lockout after N failed attempts (with exponential backoff or CAPTCHA, **not** permanent — DoS risk).
- Require MFA for admin/sensitive actions.
- Rotate session token on login, logout, password change, privilege change.
- Password reset tokens: single-use, expire ≤ 1h, sent to email of record.

### Passkeys / WebAuthn (FIDO2) — preferred in 2026

Passkeys are **phishing-resistant** (bound to the origin, no shared secret to steal or replay) and are now the recommended primary/step-up factor. Prefer them over TOTP/SMS where the client supports them.

- Use a maintained library — don't hand-roll CBOR/attestation parsing:
  - **Node**: `@simplewebauthn/server` (+ `@simplewebauthn/browser`)
  - **Python**: `py_webauthn`
  - **PHP**: `web-auth/webauthn-lib`
- **Verify server-side on every ceremony**: the `challenge` (single-use, from your session), `origin`, and `rpId`. Reject mismatches.
- Store the credential's **public key + signCount**; reject or flag if `signCount` goes backwards (cloned authenticator).
- Support **discoverable credentials (resident keys)** for usernameless login; allow multiple passkeys per user + a recovery path.
- Treat passkeys as MFA-equivalent for step-up (user verification = biometric/PIN).

```ts
// Node — @simplewebauthn/server (verification step, abridged)
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
const verification = await verifyAuthenticationResponse({
  response,                                  // from client
  expectedChallenge: session.challenge,      // single-use, server-issued
  expectedOrigin: process.env['ORIGIN']!,    // e.g. https://app.example.com
  expectedRPID: process.env['RP_ID']!,       // e.g. app.example.com
  credential: { id: cred.id, publicKey: cred.publicKey, counter: cred.signCount },
  requireUserVerification: true,
});
if (!verification.verified) throw new Error('auth failed');
await saveSignCount(cred.id, verification.authenticationInfo.newCounter); // detect clones
```

---

## A08 — Software & Data Integrity

- Verify signatures on dependencies where possible (Sigstore, npm provenance).
- Sign artifacts in CI/CD.
- Validate webhook signatures (Stripe, GitHub, etc.) **before** parsing body.

```ts
// Stripe webhook — verify FIRST
const sig = req.headers['stripe-signature'];
const event = stripe.webhooks.constructEvent(rawBody, sig, secret);
```

---

## A09 — Security Logging Failures

- Log: auth events, authz denials, validation failures, admin actions, payment events.
- Never log: passwords, tokens, full PAN, full SSN, raw cookies, secrets.
- Use correlation IDs to trace a request across services. See `observability` skill.

---

## A10 — Server-Side Request Forgery (SSRF)  *(2025: folded into A01 — Broken Access Control)*

OWASP 2025 removed SSRF as a standalone category and treats it as a sub-class of A01. **The risk did not decrease** — apply the same controls. The numbering here is preserved so cross-references in `security-auditor` and per-stack overlays keep working.

- Allowlist outbound destinations when fetching user-supplied URLs.
- Block private & special IP ranges (`0.0.0.0/8`, `10/8`, `100.64/10`, `127/8`, `169.254/16`, `172.16/12`, `192.168/16`, `::`, `::1`, `::ffff:*`, `fc00::/7`, `fe80::/10`).
- Resolve **all** DNS records (`{ all: true }`) and pin the verified IP into the outbound socket/agent (or re-validate every redirect hop) — checking DNS then letting `fetch()` re-resolve still allows DNS rebinding (TOCTOU).
- Cloud metadata endpoints (`169.254.169.254`, `fd00:ec2::254`, `metadata.google.internal`) — **always block**, regardless of allowlist.

```ts
import { lookup } from 'node:dns/promises';

const BLOCKED_IP =
  /^(0\.|10\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|::1?$|::ffff:|fc|fd|fe[89ab])/i;

const url = new URL(userUrl);
if (url.protocol !== 'https:') throw new ForbiddenError('HTTPS only');
const addrs = await lookup(url.hostname, { all: true });
if (!addrs.length || addrs.some((a) => BLOCKED_IP.test(a.address))) {
  throw new ForbiddenError('Private/special IP not allowed');
}
// Connect to addrs[0].address with explicit Host/SNI (or undici custom lookup) and redirect: 'manual'
```

---

## A10+ (2025 only) — Mishandling of Exceptional Conditions *(NEW in 2025)*

Errors that **fail open**, leak internals, or leave the system in an inconsistent state. Distinct from A09 (which is about *whether* you logged it) — this is about *how the code reacts*.

| Anti-pattern | Why dangerous | Fix |
|---|---|---|
| `try { ... } catch (e) { /* ignore */ }` | Swallows security-relevant failures (e.g. authz check threw) | Log + rethrow, OR explicit comment why it's safe to ignore |
| Auth check inside `try`, success path outside | If auth throws, code may continue as if authenticated | Authz **fails closed**: throw → caller treats as denied |
| 500 with full stack trace to client | Leaks file paths, library versions, ORM internals | Generic message to client; full trace to logger only |
| Webhook handler returns 500 on parse error | Provider retries forever; floods queue | Validate signature first; on parse error log + return 200 (idempotently dropped) |
| Partial write on transaction failure | Money charged but order not created | Wrap multi-step writes in a transaction; on error, rollback all |
| Default-allow on missing config (`if (!config.requireMfa) skip`) | Misconfiguration → security off | Default-deny: missing config = block |

```ts
// WRONG — fail open
try {
  await assertCanAccess(user, resource);
} catch (e) {
  console.log(e);
  // ...code continues, request succeeds
}

// CORRECT — fail closed
try {
  await assertCanAccess(user, resource);
} catch (e) {
  logger.warn({ event: 'authz.error', err: e, userId: user.id, resourceId: resource.id });
  throw e;             // caller maps to 403
}
```

See `error-handling` skill for full taxonomy and Result-type patterns.

---

## Mandatory Boundary Validation

Every external input MUST be validated by a schema:

| Stack | Library |
|---|---|
| Node.js | Zod (`zod-validation` skill) |
| Python | Pydantic (`pydantic-validation` skill) |
| PHP | FormRequest + rules |
| React Native | Zod (`react-native-zod` skill) |
| macOS / Swift | `Codable` + typed validation (`SwiftData`/GRDB bindings) |

No exceptions for "trusted" sources. Internal services drift, queues replay malformed payloads, env files are edited by hand.

---

## Pre-Commit Security Checklist

- [ ] All routes have authn + authz checks (§A01)
- [ ] User ID derived from session, never from body (§A01)
- [ ] All inputs validated by schema (§A03)
- [ ] No secrets in code (see `secrets-management`) (§A02 + 2025-A03)
- [ ] No raw SQL / Mongo operators from user input (§A03)
- [ ] Security headers set on responses (§A05)
- [ ] Rate limit on auth + write endpoints (§A07)
- [ ] PII not in logs (see `observability`) (§A09)
- [ ] Webhook signatures verified before parsing (§A08)
- [ ] CI pins GitHub Actions by SHA + uses OIDC for cloud auth (2025-A03)
- [ ] No silent `catch` blocks; authz failures rethrow (2025-A10)
- [ ] Cloud metadata endpoints blocked in any URL-fetching code (§A10)

## See Also

- `cve-watchlist.md` (this folder) — named 2025–2026 CVEs (React2Shell, Next PPR,
  Passport, Symfony, Shai-Hulud, PyJWT, python-jose, `@fastify/jwt`, `expo-jwt`, `cryptography`). Agents Read **only** on lockfile / worm hit.
- `crypto-post-quantum` — NIST FIPS 203/204/205 (ML-KEM, ML-DSA, SLH-DSA), RFC 10024 PQ/T hybrid TLS 1.3, 256-bit AEAD, crypto-agility envelopes
- `secrets-management` — env hygiene, gitleaks, OIDC federation
- `observability` — log redaction, PII handling
- `error-handling` — fail-closed patterns (2025-A10)
- `ci-pipelines` — pinning + provenance (2025-A03)
- `ai-llm-security` — OWASP Top 10 for LLM Apps (2025) + OWASP Top 10 for Agentic Applications (2026) if the app calls an LLM or runs agents
- `api-security-node` / `api-security-python` / PHP `api-security` — stack-specific hardening
- Stack overlays consume the §A01–§A10 anchors above. **Do not renumber.**
