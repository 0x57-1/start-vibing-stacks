---
name: react-native-security
version: 1.1.0
description: >-
  Defensive storage, session, and Post-Quantum TLS/crypto security for
  Expo/React Native apps. Use when adding login, refresh tokens, tenant
  headers, biometric lock, offline encryption, TLS pinning, or deep links.
  Not for bypassing SSL, root, or store DRM.
---

# React Native session security

## Tokens

| Store | Use |
|---|---|
| `expo-secure-store` (Keychain / Keystore) | `access_token`, `refresh_token` |
| `expo-secure-store` | `account_uuid` if it is a tenant secret in context |
| Memory (React state) | UI session flag only |
| `AsyncStorage` / MMKV without encryption | **Forbidden** for tokens |

Access token ~60 min; refresh is **one-time** on many APIs (rotate, then
invalidate the old one). Queue a **single** refresh; never fire two parallel
`/refresh` calls.

## HTTP

- One axios instance. `allowAbsoluteUrls: false`. `Authorization: Bearer`.
- Tenant header (e.g. `X-Tenant-Account`) on every business route.
- `EXPO_PUBLIC_API_URL` is the API origin only — not a secret.

## Deep links + universal links

Allowlist scheme + host. Do not pass tokens in query strings.

## Android backup / iOS backup

Exclude token stores from auto-backup. SecureStore defaults are safer than
files in `DocumentDirectory`.

## Post-Quantum TLS & Mobile Cryptography (Dec 2026)

- **TLS 1.3 PQ Hybrid (`X25519MLKEM768`):** enabled automatically by native OS stacks (**iOS 26 `URLSession`** and modern **Android BoringSSL / Cronet**) when talking to an OpenSSL 3.5+ / Cloudflare server. Keep ATS enabled and never force TLS 1.2 or legacy cipher lists.
- **Certificate pinning (if used):** pin **backup / intermediate SPKI hashes**, never a single classical leaf cert — otherwise PQC certificate rotation bricks deployed mobile builds.
- **JWT handling:** never trust client-side JWT signature verification for authorization; if decoding claims with `expo-jwt`, require **`expo-jwt >= 1.8.3`** (`CVE-2026-143977` `alg: none` bypass).
- **Offline / E2EE encryption:** store 256-bit keys in `expo-secure-store` (Keychain/Keystore hardware-backed); use **AES-256-GCM** or **XChaCha20-Poly1305** with `expo-crypto` CSPRNG nonces and AAD — never AES-128, ECB, unauthenticated CBC, or `Math.random()`.

## Forbidden

| Action | Why |
|---|---|
| Token in `EXPO_PUBLIC_*` or `app.json` extra | Shipped in the binary |
| Log `Authorization` or refresh body | Leak |
| Certificate-pinning **bypass** / user-CA trust for prod | Weakens TLS |
| Root/jailbreak **bypass** as a product feature | Policy |
| `expo-jwt < 1.8.3` or client-side JWT authz | `CVE-2026-143977` (`alg: none`) |

Pinning (optional hardening) is allowlisted SPKI hashes with backup pins in **your** app, not
disabling TLS checks.

## See Also

- `crypto-post-quantum` — cross-stack PQC & 256-bit AEAD standards
- `react-native-secure-coding` — MASVS coding rules
- `react-native-http` — interceptor + refresh queue
- memory `react-native-authorization`
