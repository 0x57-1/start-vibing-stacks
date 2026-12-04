---
name: crypto-post-quantum
version: 1.0.0
description: "Modern & Post-Quantum Cryptography (PQC) baseline (Dec 2026) — NIST FIPS 203 (ML-KEM), FIPS 204 (ML-DSA), FIPS 205 (SLH-DSA hash-based fallback), RFC 10024 TLS 1.3 PQ/T hybrid (X25519MLKEM768 / SecP384r1MLKEM1024), X-Wing hybrid KEM, 256-bit AEAD (AES-256-GCM / XChaCha20-Poly1305), Argon2id, crypto-agility envelopes, and defenses against AI-accelerated cryptanalysis and Harvest-Now-Decrypt-Later (HNDL). Polyglot (Node 24.7+/26, Python cryptography 48–51+, PHP 8.5/8.6 + OpenSSL 3.5 + libsodium 1.0.22, Apple CryptoKit macOS/iOS 26, Expo/RN). Invoke whenever implementing encryption, signing, KEM, TLS config, JWTs, password hashing, blind indexes, or key rotation."
---

# Modern & Post-Quantum Cryptography (Dec 2026)

**ALWAYS invoke before implementing or reviewing encryption, digital signatures, key exchange, TLS configuration, JWT signing, password hashing, blind indexes, or key management.**

> **Dec 2026 Threat Reality:** Frontier AI-assisted cryptanalysis is accelerating attacks on mathematical structures (Nov 30, 2026 lattice research papers; Dec 2, 2026 NSA/NCSC/CSA advisories urging immediate PQC transition and crypto-agility). Classic standalone RSA and ECC (ECDH/ECDSA) are exposed to **Harvest Now, Decrypt Later (HNDL)** and potential classical/AI breakthroughs. **Never ship bare classical public-key crypto for long-lived secrets or signatures without a hybrid PQC layer and crypto-agility.**

---

## 1. Approved Algorithm Matrix (2026 Default vs Forbidden)

| Use Case | 2026 Default (Recommended) | High-Assurance / CNSA 2.0 | Legacy / FORBIDDEN for New Code |
|---|---|---|---|
| **TLS in transit** | TLS 1.3 + hybrid **`X25519MLKEM768`** (RFC 10024; OpenSSL 3.5+ / Node 24+ / Apple OS 26 default) | **`SecP384r1MLKEM1024`** or **`ML-KEM-1024`** + `AES-256-GCM` + `SHA-384` | TLS < 1.3, pinning `ecdhCurve: 'X25519'` / `'P-256'` alone (disables PQ hybrid!) |
| **Key encapsulation / E2EE sealing** | Hybrid **X-Wing** (`X25519 + ML-KEM-768`) or **`ML-KEM-768`** (FIPS 203) + HKDF-SHA384 | **`ML-KEM-1024`** + `X25519`/`P-384` hybrid | `RSA-OAEP`, `RSA PKCS#1 v1.5` (`openssl_public_encrypt`), standalone ECDH |
| **Digital signatures (tokens, artifacts)** | **`ML-DSA-65`** (FIPS 204) or hybrid **`Ed25519 + ML-DSA-65`** | **`ML-DSA-87`**; **`SLH-DSA`** (FIPS 205, hash-based, **zero lattice assumption**) for roots of trust / firmware | `RS256` (RSA-2048), `ES256` alone for long-lived certs, `alg: none`, `SHA1withRSA` |
| **Symmetric AEAD (data at rest)** | **`XChaCha20-Poly1305`** (192-bit nonce, immune to random nonce collisions) or **`AES-256-GCM`** (256-bit key + per-msg HKDF key or unique 96-bit nonce + AAD) | **`AES-256-GCM`** / **`AEGIS-256`** (256-bit key = 128-bit Grover post-quantum margin) | **AES-128** (e.g. Python `Fernet`!), **AES-ECB**, **AES-CBC without Encrypt-then-MAC**, RC4, 3DES |
| **Hashing & MACs** | **`SHA-384`**, **`SHA-512`**, **`SHA3-256/512`**, **`BLAKE2b-256+`**, **`HMAC-SHA384/512`** | **`SHA-384`** / **`SHA-512`** / **`SHAKE256`** | `MD5`, `SHA-1`, unkeyed `SHA-256(pii)` for blind indexes |
| **Password KDF** | **`Argon2id`** (`memoryCost: 65536` [64 MiB], `timeCost: 3`, `parallelism: 1`; OWASP absolute floor 19 MiB / t=2) | `Argon2id` (128 MiB, t=3) + server-side pepper (`HMAC-SHA512`) | `MD5`/`SHA1`/`SHA256`, `PBKDF2-SHA1`, `bcryptjs`, `bcrypt` for new systems (72-byte truncation) |
| **CSPRNG** | `crypto.randomBytes(32)` / `secrets.token_bytes(32)` / `random_bytes(32)` / `SecRandomCopyBytes` | Same (≥ 256 bits for tokens/keys) | `Math.random()`, `random.*`, `rand()`/`mt_rand()`, UUIDv4 (`122` bits) for secrets |

> **Why SLH-DSA (FIPS 205) matters:** ML-KEM and ML-DSA rely on module lattices. **SLH-DSA** relies *only* on cryptographic hash functions (SHA-2 / SHAKE). Signatures are larger (8–50 KB), so use `ML-DSA-65/87` for high-frequency APIs/tokens and **`SLH-DSA`** (or hybrid) for root keys, firmware, and long-lived software release signing.

---

## 2. Crypto-Agility — Mandatory Envelope Design

Never hardcode a single cipher or key into persisted data. Wrap every encrypted blob and signed payload in a **versioned, self-describing envelope** so algorithms can be rotated without data loss:

```json
{
  "v": 2,
  "alg": "XWING-XCHACHA20POLY1305",
  "kid": "kek-2026-q4",
  "kem_ct": "<base64url>",
  "nonce": "<base64url-24B>",
  "aad": "tenant:123|table:secrets|v2",
  "ct": "<base64url>"
}
```

Rules:
1. **Key ID (`kid`) + multi-key ring:** always accept previous keys for decrypt/verify (`APP_PREVIOUS_KEYS`, JWKS `kid`, KMS key aliases) while encrypting/signing with the newest active key.
2. **Context / Domain Separation (AAD / `info` / `context`):** bind ciphertext to its context (table, column, tenant ID, record ID) via AEAD **AAD** so ciphertext cannot be swapped across rows or tenants. Pass explicit `context` to ML-DSA and `info` to HKDF.
3. **Never hardcode key/signature byte sizes** in DB columns or wire protocols — PQC objects are much larger than ECC:
   - `ML-KEM-768`: public key `1,184 B`, ciphertext `1,088 B` (vs X25519 `32 B`)
   - `ML-DSA-65`: public key `1,952 B`, signature `3,309 B` (vs Ed25519 `32 B` / `64 B`)
   - Use `BYTEA`/`BLOB`/`TEXT` (no `VARCHAR(255)` for public keys or signatures).

---

## 3. Implementation Patterns by Stack

### Node.js (≥ 24.8 LTS / 26.x — bundled OpenSSL 3.5+)

`node:crypto` natively supports **ML-KEM (FIPS 203)**, **ML-DSA (FIPS 204)**, and **SLH-DSA (FIPS 205)** — zero third-party C addons needed. TLS 1.3 automatically negotiates `X25519MLKEM768` as long as you do **not** restrict `ecdhCurve` to classical curves.

```ts
import crypto from 'node:crypto';

// 1. Post-quantum KEM (ML-KEM-768) + HKDF-SHA384 + AES-256-GCM with AAD
const { publicKey, privateKey } = crypto.generateKeyPairSync('ml-kem-768');
const { ciphertext: kemCt, sharedKey } = crypto.encapsulate(publicKey);

// Derive per-message 256-bit key with domain separation
const dek = Buffer.from(crypto.hkdfSync('sha384', sharedKey, Buffer.alloc(0), 'app:envelope:v2', 32));
const iv = crypto.randomBytes(12);
const aad = Buffer.from('tenant:42|record:99');
const cipher = crypto.createCipheriv('aes-256-gcm', dek, iv);
cipher.setAAD(aad);
const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
const tag = cipher.getAuthTag();

// Receiver decapsulates and decrypts
const recovered = crypto.decapsulate(privateKey, kemCt);
const dekRx = Buffer.from(crypto.hkdfSync('sha384', recovered, Buffer.alloc(0), 'app:envelope:v2', 32));
const decipher = crypto.createDecipheriv('aes-256-gcm', dekRx, iv);
decipher.setAAD(aad);
decipher.setAuthTag(tag);
const plain = Buffer.concat([decipher.update(ct), decipher.final()]);

// 2. Post-quantum Signatures (ML-DSA-65 or hash-based SLH-DSA)
// NOTE: algorithm argument MUST be `null` for ML-DSA / SLH-DSA / Ed25519
const sigKeys = crypto.generateKeyPairSync('ml-dsa-65'); // or 'ml-dsa-87' / 'slh-dsa-sha2-128s'
const sig = crypto.sign(null, Buffer.from(payload), { key: sigKeys.privateKey, context: Buffer.from('app-token-v1') });
const valid = crypto.verify(null, Buffer.from(payload), { key: sigKeys.publicKey, context: Buffer.from('app-token-v1') }, sig);
```

### Python (`cryptography >= 51.0.0`, minimum `48.0.1`)

`pyca/cryptography` wheels ≥ 48 bundle OpenSSL 3.5+ with native **ML-KEM** and **ML-DSA** (≥ 50 adds X.509 ML-DSA verification).

```python
import os
from cryptography.hazmat.primitives.asymmetric import mlkem, mldsa, x25519
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives import hashes

# 1. Hybrid PQ/T KEM (X25519 + ML-KEM-768) → HKDF-SHA384 → AES-256-GCM
rx_pq = mlkem.MLKEM768PrivateKey.generate()
rx_ec = x25519.X25519PrivateKey.generate()

pq_ss, kem_ct = rx_pq.public_key().encapsulate()
tx_ec = x25519.X25519PrivateKey.generate()
ec_ss = tx_ec.exchange(rx_ec.public_key())

dek = HKDF(
    algorithm=hashes.SHA384(), length=32, salt=None, info=b"app:hybrid-v2"
).derive(pq_ss + ec_ss)

nonce = os.urandom(12)
aad = b"tenant:42|record:99"
ct = AESGCM(dek).encrypt(nonce, b"secret payload", aad)  # 256-bit AEAD (NEVER Fernet/AES-128!)

# 2. ML-DSA-65 signature with domain-separation context
sign_key = mldsa.MLDSA65PrivateKey.generate()
sig = sign_key.sign(b"artifact-bytes", b"app-release-v1")
sign_key.public_key().verify(sig, b"artifact-bytes", b"app-release-v1")
```

### PHP / Laravel (PHP 8.5 / 8.6 + OpenSSL 3.5+ + libsodium 1.0.22+)

- **Symmetric at rest:** Laravel `Crypt` (`AES-256-GCM` or default `AES-256-CBC`+HMAC-SHA256) and `sodium_crypto_aead_xchacha20poly1305_ietf_encrypt()` are **already 256-bit quantum-safe**. Configure `APP_PREVIOUS_KEYS` for key rotation and `HASH_DRIVER=argon2id` in `.env` / `config/hashing.php`.
- **TLS in transit:** run Nginx / Caddy / FrankenPHP / PHP runtime on **OpenSSL ≥ 3.5.10** (Ubuntu 26.04 / Debian 13) and **delete legacy `ssl_ecdh_curve`** overrides so `X25519MLKEM768` negotiates automatically.
- **Asymmetric KEM (replaces `openssl_seal` / RSA):** on PHP **8.6 + libsodium ≥ 1.0.22**, use native **X-Wing** (`ML-KEM-768 + X25519` hybrid):

```php
// PHP 8.6+ with libsodium >= 1.0.22 — X-Wing hybrid PQ/T KEM
$kp = sodium_crypto_kem_keypair();
$pk = sodium_crypto_kem_publickey($kp);
$sk = sodium_crypto_kem_secretkey($kp);

[$sharedSender, $kemCiphertext] = sodium_crypto_kem_enc($pk);
$sharedReceiver = sodium_crypto_kem_dec($kemCiphertext, $sk);

// Encrypt payload with 256-bit XChaCha20-Poly1305 + AAD
$nonce = random_bytes(SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES);
$aad = 'tenant:42|record:99';
$ct = sodium_crypto_aead_xchacha20poly1305_ietf_encrypt($plaintext, $aad, $nonce, $sharedSender);
```

- **PQC JWTs in PHP:** when asymmetric JWTs are required, use `web-token/jwt-framework` ≥ 4.3 (PHP 8.4+ / OpenSSL 3.5+) with `ML-DSA-65`/`ML-DSA-87`, or prefer short-lived **Sanctum stateful cookies / opaque SHA-256 tokens** (which have zero public-key quantum surface!).

### Apple / Swift (macOS 26 / iOS 26 — Native CryptoKit PQC)

`URLSession` and `Network.framework` enable **quantum-secure hybrid TLS 1.3 (`X25519MLKEM768`) by default** on macOS 26 / iOS 26. Apple CryptoKit exposes native `MLKEM768`, `MLKEM1024`, `MLDSA65`, `MLDSA87`, and hybrid `HPKE` (`XWingMLKEM768X25519`):

```swift
import CryptoKit

// 1. Symmetric 256-bit AEAD (always .bits256 — never .bits128)
let key = SymmetricKey(size: .bits256)
let sealed = try AES.GCM.seal(plaintext, using: key, authenticating: aad)

// 2. Post-quantum ML-KEM-768 / ML-DSA-65 (macOS 26 / iOS 26+)
if #available(macOS 26.0, iOS 26.0, *) {
    let kemPriv = try MLKEM768.PrivateKey()
    let encap = try kemPriv.publicKey.encapsulate()
    let decapped = try kemPriv.decapsulate(encap.encapsulated)

    let sigPriv = try MLDSA65.PrivateKey()
    let signature = try sigPriv.signature(for: message, context: Data("app-v1".utf8))
    let ok = sigPriv.publicKey.isValidSignature(signature, for: message, context: Data("app-v1".utf8))
}
```

### React Native / Expo

- **Transport:** Rely on native OS networking (`URLSession` on iOS 26 / Android BoringSSL / Cronet) over **TLS 1.3** so `X25519MLKEM768` activates automatically against an OpenSSL 3.5+ / Cloudflare backend. Never hardcode legacy TLS 1.2 cipher lists.
- **Certificate pinning (if used):** pin **backup / intermediate SPKI hashes**, never a single classical leaf cert — otherwise PQC certificate rotation bricks deployed mobile builds.
- **At rest:** store 256-bit keys in `expo-secure-store` (Keychain / Keystore hardware-backed); encrypt sensitive offline payloads with **AES-256-GCM / XChaCha20-Poly1305**. Never verify JWT signatures client-side for authz decisions.

---

## 4. Implementation Flaws AI Models Exploit Immediately (FORBIDDEN)

Modern AI-assisted auditors and attackers spot these bugs in seconds:

| Anti-pattern | Why Broken | Required Fix |
|---|---|---|
| **AES-GCM nonce reuse** (fixed IV, counter reset on restart, or random 96-bit IV beyond $2^{32}$ msgs under one key) | Recovers GHASH auth key → total forgery + plaintext XOR leak | Derive per-message key via **HKDF-SHA384** with random salt, or use **XChaCha20-Poly1305** (192-bit nonce) |
| **Python `Fernet` for long-term secrets** | Uses **AES-128-CBC** (only ~64-bit post-quantum Grover security) | Use **`AESGCM` (256-bit key)** or `ChaCha20Poly1305` |
| **Unkeyed blind index** (`sha256(email)` / `md5(cpf)`) | Trivial offline dictionary / rainbow-table reversal on DB leak | Use **keyed HMAC-SHA256 / BLAKE2b** with a separate `BLIND_INDEX_KEY` (never `APP_KEY`) |
| **Non-constant-time comparison** (`===`, `==`, `!=` on MACs, tokens, webhook sigs) | Timing side-channel lets attackers forge MACs byte-by-byte | `crypto.timingSafeEqual` (Node), `secrets.compare_digest` (Py), `hash_equals` (PHP) |
| **Mixed symmetric + asymmetric JWT `algorithms`** (e.g. `['ES256', 'HS256']`) | Key-confusion forgery (`CVE-2026-102268`) | Pin **one single algorithm** per verifier (`algorithms: ['HS384']` or `['ML-DSA-65']`) |
| **Non-crypto RNG** (`Math.random()`, Python `random`, PHP `rand()`) | State recovery predicts future reset tokens / CSRF / IVs | CSPRNG only (`crypto.randomBytes`, `secrets`, `random_bytes`, `SecRandomCopyBytes`) |
| **Pinning classical TLS curves** (`ssl_ecdh_curve prime256v1;`, `ecdhCurve: 'P-256'`) | Silently disables OpenSSL 3.5+ `X25519MLKEM768` hybrid KEX | Leave OpenSSL 3.5+ default or explicitly include `X25519MLKEM768` first |
| **Unauthenticated encryption** (AES-CBC / CTR / ECB without HMAC) | Padding-oracle & bit-flipping attacks | AEAD only (`AES-256-GCM`, `XChaCha20-Poly1305`, `AEGIS-256`) with AAD |
| **Short symmetric keys / secrets** (< 32 bytes) | Weak against brute force & Grover | Minimum **256 bits (32 random bytes)** for every symmetric key, JWT HMAC secret, CSRF token |

---

## Pre-Commit Cryptography Checklist

- [ ] TLS 1.3 enabled with **OpenSSL ≥ 3.5.10** (or cloud edge PQ TLS); no legacy `ecdhCurve` blocking `X25519MLKEM768`
- [ ] All symmetric encryption uses **256-bit AEAD** (`AES-256-GCM` / `XChaCha20-Poly1305`) with **AAD** and unique nonces (no `Fernet` / AES-128 / ECB / unauthenticated CBC)
- [ ] New asymmetric KEM/signing uses **PQC or PQ/T hybrid** (`ML-KEM-768/1024`, X-Wing, `ML-DSA-65/87`, or `SLH-DSA` for roots); no new RSA-2048 or standalone ECC for long-lived confidentiality
- [ ] Encrypted envelopes carry `{ v, alg, kid }` for **crypto-agility** & zero-downtime key rotation
- [ ] Passwords hashed with **Argon2id** (`≥ 64 MiB` target, `≥ 19 MiB` floor); blind indexes use **keyed HMAC** with a dedicated secret
- [ ] All MAC/token/signature comparisons use **constant-time** primitives
- [ ] All tokens/keys/nonces generated with a **CSPRNG** (≥ 256 bits)

## See Also

- `security-baseline` §A02 — OWASP Cryptographic Failures
- `security-baseline/cve-watchlist.md` — 2026 crypto & JWT CVEs (`PyJWT`, `python-jose`, `cryptography`, `@fastify/jwt`, `expo-jwt`, OpenSSL 3.5)
- `secrets-management` — key storage, OIDC, rotation playbook
- `api-security-node` / `api-security-python` / `api-security` (PHP) / `react-native-security` / `apple-security`
