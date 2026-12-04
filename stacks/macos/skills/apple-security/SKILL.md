---
name: apple-security
version: 1.0.0
description: "Defensive security & Post-Quantum Cryptography for macOS and iOS apps (SwiftUI / AppKit / UIKit / GRDB / SwiftData). Covers Apple CryptoKit PQC on macOS 26 / iOS 26 (MLKEM768/1024, MLDSA65/87, hybrid HPKE XWingMLKEM768X25519, AES-256-GCM, ChaChaPoly), Keychain + Secure Enclave storage, ATS & default PQ TLS 1.3, Process() command-injection prevention, GRDB bindings, Hardened Runtime & Release entitlements, and privacy-safe Logger usage. Invoke whenever macOS/iOS code touches auth, secrets, Keychain, encryption, networking, Process(), SQL, or entitlements."
---

# Apple Security & Post-Quantum Cryptography (macOS 26 / iOS 26)

**ALWAYS invoke when Apple native code touches Keychain, CryptoKit, authentication, networking, `Process()`, SQL/GRDB, entitlements, or logging.**

> Pairs with `_shared/skills/security-baseline` and `_shared/skills/crypto-post-quantum`. Never run web cookie/CSP checks or Playwright here.

---

## 1. Post-Quantum Cryptography with Apple CryptoKit (macOS 26 / iOS 26+)

- **TLS 1.3 in transit:** `URLSession` and `Network.framework` enable **hybrid post-quantum TLS 1.3 (`X25519MLKEM768`) by default** on macOS 26 / iOS 26 against OpenSSL 3.5+ / Cloudflare servers. Keep **App Transport Security (ATS)** enabled — never set `NSAllowsArbitraryLoads = true` or downgrade `tlsMinimumSupportedProtocolVersion` below `.TLSv13` in Release builds.
- **Symmetric encryption (256-bit AEAD only):** always use `SymmetricKey(size: .bits256)` with `AES.GCM` or `ChaChaPoly` and pass **AAD (`authenticating:`)** to bind ciphertext to its record/table/context. Never use `.bits128` or CommonCrypto AES-ECB/unauthenticated CBC.
- **Hybrid KEM & Signatures:** prefer Apple's native **ML-KEM-768/1024** (FIPS 203), **ML-DSA-65/87** (FIPS 204), and hybrid **HPKE** (`XWingMLKEM768X25519`) so updates never reduce security below classical baselines.

```swift
import CryptoKit
import Foundation

// 1. Symmetric 256-bit AEAD with context-bound AAD (crypto-agile envelope)
func sealSecret(_ plaintext: Data, key: SymmetricKey, context: String) throws -> Data {
    precondition(key.bitCount == 256, "256-bit symmetric key required")
    let sealed = try AES.GCM.seal(plaintext, using: key, authenticating: Data(context.utf8))
    guard let combined = sealed.combined else { throw CryptoKitError.underlyingCoreCryptoError(error: -1) }
    return combined
}

// 2. Post-Quantum ML-KEM-768 & ML-DSA-65 (macOS 26 / iOS 26+)
@available(macOS 26.0, iOS 26.0, *)
func pqExample(message: Data) throws -> Bool {
    let kemKey = try MLKEM768.PrivateKey()
    let encapsulated = try kemKey.publicKey.encapsulate()
    let shared = try kemKey.decapsulate(encapsulated.encapsulated)
    let dek = HKDF<SHA384>.deriveKey(
        inputKeyMaterial: shared,
        info: Data("app:envelope:v2".utf8),
        outputByteCount: 32
    )
    _ = try sealSecret(message, key: dek, context: "record:1")

    let signingKey = try MLDSA65.PrivateKey()
    let ctx = Data("app-sig-v1".utf8)
    let sig = try signingKey.signature(for: message, context: ctx)
    return signingKey.publicKey.isValidSignature(sig, for: message, context: ctx)
}
```

---

## 2. Secrets Storage — Keychain & Secure Enclave Only

| Data | Where it MUST live | Forbidden |
|---|---|---|
| API tokens, OAuth refresh tokens, symmetric master keys, SQLCipher passphrase | **Apple Keychain** (`kSecAttrAccessibleWhenUnlockedThisDeviceOnly`) | `UserDefaults`, `@AppStorage`, SwiftData, plain GRDB columns, `Info.plist`, repo files |
| High-value signing / biometric-gated keys | **Secure Enclave** (`kSecAttrTokenIDSecureEnclave` + `SecAccessControl` `.biometryCurrentSet`) | Plain files in `Application Support` |
| Local AI model weights (`.safetensors` / `.mlpackage`) | `Application Support/<BundleID>/Models/` (`isExcludedFromBackup = true`) + verified SHA-384/SHA-256 manifest + signature | Bundling unverified downloads or inside `.app` |

---

## 3. Process, SQL & Deserialization Safety

- **No shell injection in `Process()` (CWE-78):** pass the executable URL and argument array directly — **never** invoke `/bin/sh -c` or `/bin/zsh -c` with interpolated strings.
  ```swift
  // CORRECT
  let p = Process()
  p.executableURL = URL(fileURLWithPath: "/usr/bin/codesign")
  p.arguments = ["--verify", "--deep", "--strict", appPath]
  ```
- **Parameterized SQL only (CWE-89):** in GRDB, always use `arguments: [...]` or the query interface (`db.execute(sql: "SELECT * FROM item WHERE id = ?", arguments: [id])`). Never interpolate `\(userInput)` into SQL.
- **Safe serialization:** use `Codable` (`JSONDecoder` / `PropertyListDecoder`) — never `NSKeyedUnarchiver` without `requiresSecureCoding = true` and explicit allowed classes.

---

## 4. Entitlements, Hardened Runtime & Logging

- **Release entitlements clean:** run `node scripts/check-apple-entitlements.mjs` before archiving. Never ship `com.apple.security.get-task-allow`, `com.apple.security.cs.disable-library-validation`, or `com.apple.security.cs.allow-unsigned-executable-memory` in Release unless a documented JIT requirement forces it.
- **App Sandbox:** mandatory for Mac App Store (`com.apple.security.app-sandbox = true`); minimal entitlements for direct notarized DMG/PKG.
- **Privacy-safe logging (`os.Logger`):** default interpolation is `.private` — **never** annotate tokens, passwords, keys, emails, or PII with `privacy: .public`.
- **Auto-updates (Sparkle 2):** HTTPS-only appcasts + EdDSA (`edSignature`) / signed release manifests; verify before install.

---

## FORBIDDEN

| Pattern | Risk |
|---|---|
| Storing tokens/keys in `UserDefaults`, `@AppStorage`, or plain SQLite | CWE-922 plaintext credential exposure |
| `NSAllowsArbitraryLoads = true` or disabled `URLSession` cert validation in Release | CWE-295 MITM & loses default PQ TLS 1.3 |
| `SymmetricKey(size: .bits128)` or unauthenticated AES-CBC/ECB | Weak post-quantum margin / padding oracle |
| `Process` calling `/bin/sh -c "… \(input)"` | CWE-78 command injection |
| `db.execute(sql: "… \(input)")` | CWE-89 SQL injection |
| `Logger` printing secrets with `privacy: .public` | CWE-532 secret leak into Console.app / unified logs |
| Shipping `get-task-allow` or `disable-library-validation` in Release | CWE-693 code injection / notarization rejection |

## See Also

- `crypto-post-quantum` — cross-stack PQC algorithms, envelopes & crypto-agility
- `security-baseline` — universal OWASP Top 10 (2021 + 2025)
- `apple-distribution` — Hardened Runtime, notarization, Sparkle 2, model checksums
- `grdb-sqlite` — GRDB migrations, bindings, SQLCipher
