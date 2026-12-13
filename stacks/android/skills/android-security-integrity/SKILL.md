---
name: android-security-integrity
version: 1.1.0
description: >-
  Protect native Android device authentication with Play Integrity Standard
  requests (1.6+), Android Keystore signing, StrongBox, BiometricPrompt (1.4+),
  Credential Manager passkeys, Tink AEAD + datastore-tink (replacing deprecated
  EncryptedSharedPreferences), OkHttp / Ktor refresh, verified App Links, and
  release checks.
---

# Android Device Identity, Play Integrity & Transport

The backend decides whether to accept a request. Never trust a client verdict, log tokens, or embed server credentials in an APK. Run `node scripts/check-android-security.mjs` before commit.

## 1. Play Integrity API

1. Warm up `StandardIntegrityManager` with `prepareIntegrityToken()` before a protected action. Reuse the prepared provider, not a verdict. Prepare again if the provider expires.
2. Obtain a short-lived, single-use server nonce. Define a canonical encoding with the backend for the nonce, session binding, HTTP method, route, and body digest. Send its URL-safe Base64 SHA-256 digest as `requestHash` on the standard request. The nonce is part of the hashed input, not a separate Standard API field.
3. Send the integrity token with the action over HTTPS. The backend decodes via Google Play, independently recomputes the hash, checks freshness, package, signing certificate, app recognition, and required device/licensing verdicts, then atomically consumes the nonce. Reject stale, mismatched, or replayed requests.
4. **Emulator vs. real-device Play Integrity:** Android Emulators always return an **empty** `deviceRecognitionVerdict` (never `MEETS_DEVICE_INTEGRITY`; `MEETS_VIRTUAL_INTEGRITY` is Play Games for PC only), and `MEETS_BASIC/STRONG_INTEGRITY` require an app installed via a Google Play testing track. Inject mockable `IntegrityProvider` and `DeviceKeyProvider` interfaces; keep emulator fakes strictly in `src/debug` or test sources gated by `BuildConfig.DEBUG` against an isolated test backend. Release binds real providers only, and a service failure must never fall back to a mock.
5. For user-authorized signatures, use `androidx.biometric:biometric:1.4.x` (`biometric-compose` `rememberAuthenticationLauncher` / `AuthenticationRequest`) with per-use Keystore auth and `BiometricPrompt.CryptoObject`; use `androidx.credentials:credentials:1.6.x` for passkeys.

## 2. Android Keystore & BiometricPrompt

- Generate a non-exportable ECDSA P-256 device signing key in `AndroidKeyStore`. Use `KeyGenParameterSpec.Builder` with `PURPOSE_SIGN`, `ECGenParameterSpec("secp256r1")`, and `DIGEST_SHA256`.
- On API 28+ with StrongBox support, request `setIsStrongBoxBacked(true)`. On `StrongBoxUnavailableException`, retry without StrongBox only if policy permits TEE fallback. Verify hardware backing via `KeyInfo`; do not assume a fallback is hardware-backed.
- Register the public key during authenticated enrollment. For `/api/app/auth`, sign the canonical challenge with `SHA256withECDSA`. The server checks the registered key, account binding, expiry, and one-time challenge. Re-enroll after key invalidation.
- For user-authorized signatures, require per-use authentication on the key and pass the initialized `Signature` in `BiometricPrompt.CryptoObject`. Sign only with the returned object after success. Cancellation ends the operation.

## 3. Token Storage & Refresh

- Encrypt persisted tokens with **Tink AEAD (`com.google.crypto.tink:tink-android:1.24.x`, 256-bit AES-GCM; supports X-Wing HPKE PQC)** via **`androidx.datastore:datastore-tink:1.3.x` (`AeadSerializer`)** wrapped by Android Keystore. **Never use `androidx.security:security-crypto` (`EncryptedSharedPreferences`)** — Google deprecated all its APIs in `1.1.0`. Bind associated data to the account and record purpose. Never store plaintext tokens in `SharedPreferences`, backups, or logs.
- Use single-flight refresh per session. In Ktor, acquire a coroutine `Mutex` and recheck the current token after locking. In an OkHttp `Authenticator`, coordinate concurrent callers around one refresh on a separate client without that authenticator. Avoid blocking the dispatcher needed to complete refresh.
- Retry once with the fresh token. Reject repeated 401s, clear revoked sessions, and discard late refresh results if logout or an account switch changed the session.

## 4. Release Boundary

- Reference `res/xml/network_security_config.xml` from the manifest. Disallow cleartext and use system trust anchors only in release. Keep user CAs out of release configuration.
- Verify HTTPS App Links with `android:autoVerify="true"` and `/.well-known/assetlinks.json` containing the Play app-signing certificate fingerprint. Allowlist hosts and paths, authorize the destination, and never put tokens in query parameters.
- Apply `FLAG_SECURE` to sensitive windows. Enable R8 shrinking and obfuscation with narrow ProGuard keep rules. Test a minified build and store mapping files privately. Obfuscation cannot protect embedded secrets.
