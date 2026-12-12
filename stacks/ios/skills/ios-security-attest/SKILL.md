---
name: ios-security-attest
version: 1.1.0
description: >-
  iOS device identity, hardware attestation, and mobile API auth hardening for
  native Swift apps: App Attest (DCAppAttestService challenge/attestation and
  per-request assertions), Keychain + Secure Enclave P-256 signing keys
  (SecureEnclave.P256, SecAccessControl, biometry), single-flight URLSession
  token refresh, Universal Links hygiene, Privacy Manifest, and background
  snapshot redaction. Complements apple-security. Invoke whenever iOS code
  touches device auth, login, Keychain, Secure Enclave, App Attest, URLSession
  tokens, or deep links.
---

# iOS Security — App Attest, Secure Enclave & Hardened Mobile Auth

**ALWAYS invoke on the `ios` stack when implementing device registration, `/api/app/auth`, Keychain storage, Secure Enclave signing, App Attest, `URLSession` token refresh, or Universal Links.**

> Pairs with `apple-security` (CryptoKit PQC `MLKEM768`/`MLDSA65`, 256-bit AEAD, ATS, GRDB SQL bindings) and `security-baseline`.

---

## 1. App Attest (`DCAppAttestService`) — Hardware App Integrity

Use App Attest to prove to your backend that requests come from an untampered copy of your iOS app running on genuine Apple hardware:

1. **Check capability:** `DCAppAttestService.shared.isSupported` (returns `false` on Simulator and unsupported devices).
2. **Generate key once per device install:** `let keyId = try await DCAppAttestService.shared.generateKey()` and persist `keyId` in **Keychain** (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`).
3. **One-time attestation with server challenge:**
   - Fetch a fresh single-use cryptographic challenge (`nonce`) from the server.
   - Hash it with SHA-256: `let clientDataHash = Data(SHA256.hash(data: Data(challenge.utf8)))`.
   - Call `try await DCAppAttestService.shared.attestKey(keyId, clientDataHash: clientDataHash)`.
   - Send `keyId` + base64 CBOR attestation object to your backend, which verifies the Apple App Attest certificate chain, `rpIdHash` (Team ID + Bundle ID), `nonce`, and stores the extracted public key + initial `signCount = 0`.
4. **Per-request assertion on sensitive endpoints (e.g. `/api/app/auth`, token exchange, high-risk writes):**
   - Fetch a one-time challenge, include it inside the canonical request payload (method + path + body hash + timestamp + challenge).
   - Hash the canonical payload with SHA-256 and call `DCAppAttestService.shared.generateAssertion(keyId, clientDataHash: hash)`.
   - Backend verifies signature against the attested public key and enforces **strictly increasing `signCount`** (replay protection).

```swift
import CryptoKit
import DeviceCheck
import Foundation

actor AppAttestClient {
    enum AttestError: Error { case unsupported, missingKey }

    func attestIfNeeded(challengeProvider: () async throws -> Data, submit: (String, Data) async throws -> Void) async throws -> String {
        if let existing = KeychainStore.readString(account: "app_attest_key_id") {
            return existing
        }
        guard DCAppAttestService.shared.isSupported else {
            #if DEBUG && targetEnvironment(simulator)
            // Simulator fallback ONLY for local debug builds against dev/staging servers.
            // NEVER compile or accept simulator bypasses in Release / production.
            throw AttestError.unsupported
            #else
            throw AttestError.unsupported
            #endif
        }
        let keyId = try await DCAppAttestService.shared.generateKey()
        let challenge = try await challengeProvider()
        let hash = Data(SHA256.hash(data: challenge))
        let attestation = try await DCAppAttestService.shared.attestKey(keyId, clientDataHash: hash)
        try await submit(keyId, attestation)
        try KeychainStore.saveString(keyId, account: "app_attest_key_id", accessibility: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly)
        return keyId
    }

    func assertion(for canonicalPayload: Data) async throws -> (keyId: String, assertion: Data) {
        guard let keyId = KeychainStore.readString(account: "app_attest_key_id") else {
            throw AttestError.missingKey
        }
        let hash = Data(SHA256.hash(data: canonicalPayload))
        let data = try await DCAppAttestService.shared.generateAssertion(keyId, clientDataHash: hash)
        return (keyId, data)
    }
}
```

- **Entitlement:** add `com.apple.developer.devicecheck.appattest-environment` (`development` in Debug, `production` in Release).
- **Never ship a Release bypass:** any simulator mock or `skipAttest` flag MUST live strictly inside `#if DEBUG && targetEnvironment(simulator)` and be rejected by the production backend.

---

## 2. Keychain & Secure Enclave Device Signing Keys

Store non-exportable device auth keys in the **Secure Enclave** using `CryptoKit`'s `SecureEnclave.P256.Signing.PrivateKey`:

```swift
import CryptoKit
import LocalAuthentication
import Security

enum DeviceKeyStore {
    private static let keyAccount = "device_signing_key_repr"

    static func loadOrCreateSigningKey(requireBiometry: Bool = false) throws -> SecureEnclave.P256.Signing.PrivateKey {
        if let repr = KeychainStore.readData(account: keyAccount) {
            return try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: repr)
        }
        var flags: SecAccessControlCreateFlags = [.privateKeyUsage]
        if requireBiometry { flags.insert(.biometryCurrentSet) }
        var error: Unmanaged<CFError>?
        guard let access = SecAccessControlCreateWithFlags(
            kCFAllocatorDefault,
            kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            flags,
            &error
        ) else {
            throw error!.takeRetainedValue() as Error
        }
        let key = try SecureEnclave.P256.Signing.PrivateKey(accessControl: access)
        // dataRepresentation is an encrypted Secure Enclave token blob, NOT raw private key bytes.
        try KeychainStore.saveData(
            key.dataRepresentation,
            account: keyAccount,
            accessibility: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        )
        return key
    }

    static func signChallenge(_ payload: Data) throws -> Data {
        let key = try loadOrCreateSigningKey()
        return try key.signature(for: payload).derRepresentation
    }
}
```

### Keychain Accessibility Rules

| Item | Accessibility Class | Notes |
|---|---|---|
| OAuth access/refresh tokens, session secrets | `kSecAttrAccessibleWhenUnlockedThisDeviceOnly` | Never backed up to iCloud; unavailable while locked |
| Device key handle / background push sync token | `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` | Available for background refresh after first unlock; never migrated to another device |
| Biometric-gated signing keys | `SecAccessControl` `.biometryCurrentSet` + `.privateKeyUsage` | Invalidates automatically if Face ID / Touch ID enrollment changes |

- **Never** store tokens, PINs, or private key handles in `UserDefaults`, `@AppStorage`, SwiftData, GRDB plain columns, or `Info.plist`.
- Clear session tokens from Keychain on logout (and revoke server-side refresh + APNs tokens).

---

## 3. Simulator Development vs. Real-Device Hardware Verification (Protocol Abstraction)

The iPhone Simulator has no attestation or Secure Enclave hardware:

- `DCAppAttestService.shared.isSupported` returns **`false`** on Simulator.
- `SecureEnclave.P256` key creation fails on Simulator (`SecureEnclave.isAvailable == false`); it needs a physical device with a Secure Enclave.

Do not scatter `#if` checks through feature code. Hide the hardware behind two `Sendable` protocols, inject them, and compile the dev stubs **only** into Debug Simulator builds:

```swift
import CryptoKit
import DeviceCheck
import Foundation

protocol DeviceKeyProvider: Sendable {
    func publicKeyDER() throws -> Data
    func sign(_ payload: Data) throws -> Data
}

protocol AppAttestProvider: Sendable {
    var isHardwareBacked: Bool { get }
    func generateKey() async throws -> String
    func attestKey(_ keyId: String, clientDataHash: Data) async throws -> Data
    func generateAssertion(_ keyId: String, clientDataHash: Data) async throws -> Data
}

// MARK: Production (physical device)

struct SecureEnclaveDeviceKeyProvider: DeviceKeyProvider {
    func publicKeyDER() throws -> Data {
        try DeviceKeyStore.loadOrCreateSigningKey().publicKey.derRepresentation
    }
    func sign(_ payload: Data) throws -> Data {
        try DeviceKeyStore.signChallenge(payload)
    }
}

struct LiveAppAttestProvider: AppAttestProvider {
    var isHardwareBacked: Bool { true }

    func generateKey() async throws -> String {
        guard DCAppAttestService.shared.isSupported else { throw AppAttestClient.AttestError.unsupported }
        return try await DCAppAttestService.shared.generateKey()
    }
    func attestKey(_ keyId: String, clientDataHash: Data) async throws -> Data {
        try await DCAppAttestService.shared.attestKey(keyId, clientDataHash: clientDataHash)
    }
    func generateAssertion(_ keyId: String, clientDataHash: Data) async throws -> Data {
        try await DCAppAttestService.shared.generateAssertion(keyId, clientDataHash: clientDataHash)
    }
}

// MARK: Local dev / staging only — never compiled into Release

#if DEBUG && targetEnvironment(simulator)
struct SimulatorSoftwareDeviceKeyProvider: DeviceKeyProvider {
    private static let account = "dev_sim_signing_key_raw"

    private func key() throws -> P256.Signing.PrivateKey {
        if let raw = KeychainStore.readData(account: Self.account) {
            return try P256.Signing.PrivateKey(rawRepresentation: raw)
        }
        let key = P256.Signing.PrivateKey()
        try KeychainStore.saveData(
            key.rawRepresentation,
            account: Self.account,
            accessibility: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        )
        return key
    }
    func publicKeyDER() throws -> Data { try key().publicKey.derRepresentation }
    func sign(_ payload: Data) throws -> Data { try key().signature(for: payload).derRepresentation }
}

struct SimulatorDevAppAttestProvider: AppAttestProvider {
    var isHardwareBacked: Bool { false }

    func generateKey() async throws -> String { "dev-sim-\(UUID().uuidString)" }
    func attestKey(_ keyId: String, clientDataHash: Data) async throws -> Data {
        Data("dev-sim-attestation:\(keyId)".utf8)
    }
    func generateAssertion(_ keyId: String, clientDataHash: Data) async throws -> Data {
        Data("dev-sim-assertion:\(keyId)".utf8) + clientDataHash
    }
}
#endif

enum SecurityProviders {
    static func make() -> (keys: any DeviceKeyProvider, attest: any AppAttestProvider) {
        #if DEBUG && targetEnvironment(simulator)
        (SimulatorSoftwareDeviceKeyProvider(), SimulatorDevAppAttestProvider())
        #else
        (SecureEnclaveDeviceKeyProvider(), LiveAppAttestProvider())
        #endif
    }
}
```

Rules:

- Inject `SecurityProviders.make()` into `AppAttestClient`, `AuthSessionCoordinator`, and device registration instead of calling `DCAppAttestService` or `SecureEnclave` directly.
- Send `isHardwareBacked` to the server as an explicit attestation mode. **Production backends MUST reject** any non-hardware mode, and stub payloads fail Apple certificate-chain verification anyway. Only dev/staging backends may accept them, behind a server-side allowlist.
- Add a CI or release check that the Release build contains no `dev-sim-` strings, for example `strings MyApp.app/MyApp | rg dev-sim-` should return nothing.
- Simulator stubs prove UI and networking flow only. They prove **nothing** about key protection or attestation.

### Before shipping: verify the real hardware handshake

On a **physical iPhone** (USB debug build with `appattest-environment = development`, then a TestFlight build with `production`), confirm end to end:

1. **Secure Enclave signing:** the key is created with `SecureEnclave.isAvailable == true`, and the server verifies an ECDSA P-256 signature against the registered public key.
2. **App Attest attestation:** the server decodes the CBOR attestation object and validates the Apple App Attest root chain, `rpIdHash` (Team ID + Bundle ID), nonce, and `aaguid` (`appattestdevelop` vs `appattest` + 7 zero bytes).
3. **Assertion replay protection:** `signCount` **strictly increases** across consecutive assertions, and a replayed assertion is rejected.
4. **Reinstall / restore:** deleting and reinstalling the app forces a new key and attestation. Keychain `ThisDeviceOnly` items do not migrate to a new device.

---

## 4. Hardened `URLSession` & Single-Flight Refresh

- Keep **App Transport Security (ATS)** enabled (`NSAllowsArbitraryLoads` MUST NOT be `true`); iOS 26 `URLSession` negotiates hybrid post-quantum TLS 1.3 (`X25519MLKEM768`) by default.
- Use an `actor` for **single-flight token refresh** so concurrent `401` responses coalesce onto one refresh request instead of racing and invalidating rotating refresh tokens:

```swift
actor AuthSessionCoordinator {
    private var refreshTask: Task<String, Error>?

    func validAccessToken(forceRefresh: Bool = false) async throws -> String {
        if !forceRefresh, let token = KeychainStore.readString(account: "access_token"), !isExpiringSoon(token) {
            return token
        }
        if let inFlight = refreshTask {
            return try await inFlight.value
        }
        let task = Task<String, Error> {
            defer { self.refreshTask = nil }
            return try await performRefresh()
        }
        refreshTask = task
        return try await task.value
    }
}
```

- Never attach `Authorization: Bearer` headers to guest auth endpoints (`/auth/login`, `/auth/refresh`, `/api/app/auth`).
- Disable redirect-following on auth/signed endpoints via a custom `URLSessionTaskDelegate` (`willPerformHTTPRedirection` returning `nil`) so tokens/assertions cannot leak cross-origin.

---

## 5. Universal Links, Background Privacy & Logging

- **Universal Links:** validate host + path strictly; **never** pass access/refresh tokens or session secrets in URL query parameters (use one-time opaque codes exchanged over POST).
- **App Switcher Snapshot Redaction:** observe `@Environment(\.scenePhase)` and overlay a privacy blur/shield when `scenePhase != .active` on screens showing financial, medical, or auth secrets.
- **Logging (`os.Logger`):** keep default redaction (`privacy: .private`); never log tokens, assertions, OTPs, or Keychain values with `privacy: .public`.
- Run `node scripts/check-apple-entitlements.mjs` before every commit and release.

## See Also

- `apple-security` — CryptoKit PQC (`MLKEM768`, `MLDSA65`, `XWingMLKEM768X25519`), 256-bit AEAD, GRDB parameterized SQL
- `ios-app` — APNs, `PrivacyInfo.xcprivacy`, TestFlight & App Store Connect
- `crypto-post-quantum` — cross-stack PQC & crypto-agility rules
