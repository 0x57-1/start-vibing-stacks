---
name: android-security-integrity
version: 1.0.0
description: >-
  Protect native Android device authentication with Play Integrity Standard
  requests, Android Keystore signing, StrongBox, BiometricPrompt, encrypted
  token storage, OkHttp / Ktor refresh, verified App Links, and release checks.
---

# Android Device Identity, Play Integrity & Transport

The backend decides whether to accept a request. Never trust a client verdict, log tokens, or embed server credentials in an APK. Run `node scripts/check-android-security.mjs` before commit.

## 1. Play Integrity API

1. Warm up `StandardIntegrityManager` with `prepareIntegrityToken()` before a protected action. Reuse the prepared provider, not a verdict. Prepare again if the provider expires.
2. Obtain a short-lived, single-use server nonce. Define a canonical encoding with the backend for the nonce, session binding, HTTP method, route, and body digest. Send its URL-safe Base64 SHA-256 digest as `requestHash` on the standard request. The nonce is part of the hashed input, not a separate Standard API field.
3. Send the integrity token with the action over HTTPS. The backend decodes via Google Play, independently recomputes the hash, checks freshness, package, signing certificate, app recognition, and required device/licensing verdicts, then atomically consumes the nonce. Reject stale, mismatched, or replayed requests.
4. Inject mockable `IntegrityProvider` and `DeviceKeyProvider` interfaces. Keep emulator fakes in `src/debug` or test sources only, strictly gated by `BuildConfig.DEBUG` and bound to an isolated test backend. Release binds real providers only. A service failure must never activate a mock.

## 2. Android Keystore & BiometricPrompt

- Generate a non-exportable ECDSA P-256 device signing key in `AndroidKeyStore`. Use `KeyGenParameterSpec.Builder` with `PURPOSE_SIGN`, `ECGenParameterSpec("secp256r1")`, and `DIGEST_SHA256`.
- On API 28+ with StrongBox support, request `setIsStrongBoxBacked(true)`. On `StrongBoxUnavailableException`, retry without StrongBox only if policy permits TEE fallback. Verify hardware backing via `KeyInfo`; do not assume a fallback is hardware-backed.
- Register the public key during authenticated enrollment. For `/api/app/auth`, sign the canonical challenge with `SHA256withECDSA`. The server checks the registered key, account binding, expiry, and one-time challenge. Re-enroll after key invalidation.
- For user-authorized signatures, require per-use authentication on the key and pass the initialized `Signature` in `BiometricPrompt.CryptoObject`. Sign only with the returned object after success. Cancellation ends the operation.

## 3. Token Storage & Refresh

- Encrypt persisted tokens with Tink AEAD (256-bit AES-GCM) before writing ciphertext to Proto DataStore. Protect the keyset with Android Keystore. Bind associated data to the account and record purpose. Never store plaintext tokens in `SharedPreferences`, backups, or logs.
- Use single-flight refresh per session. In Ktor, acquire a coroutine `Mutex` and recheck the current token after locking. In an OkHttp `Authenticator`, coordinate concurrent callers around one refresh on a separate client without that authenticator. Avoid blocking the dispatcher needed to complete refresh.
- Retry once with the fresh token. Reject repeated 401s, clear revoked sessions, and discard late refresh results if logout or an account switch changed the session.

## 4. Release Boundary

- Reference `res/xml/network_security_config.xml` from the manifest. Disallow cleartext and use system trust anchors only in release. Keep user CAs out of release configuration.
- Verify HTTPS App Links with `android:autoVerify="true"` and `/.well-known/assetlinks.json` containing the Play app-signing certificate fingerprint. Allowlist hosts and paths, authorize the destination, and never put tokens in query parameters.
- Apply `FLAG_SECURE` to sensitive windows. Enable R8 shrinking and obfuscation with narrow ProGuard keep rules. Test a minified build and store mapping files privately. Obfuscation cannot protect embedded secrets.
