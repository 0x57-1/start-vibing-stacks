---
name: react-native-secure-coding
version: 1.2.0
description: >-
  OWASP MASVS-style secure coding for the user's Expo/React Native app. Use
  when reviewing app source, logging, WebViews, or store secrets. Defensive
  and owned-app testing only — no third-party app cracking or exploit packs.
---

# Mobile secure coding (owned app)

Scope: source **this repo** ships. Not assessment of third-party APK/IPA.

## Secrets

- No API keys, PIX keys, or refresh tokens in JS. Anything in the bundle is
  public. Use the user API (`/api/mobile/*`) with user credentials.
- `.env` → `.gitignore`. Commit `.env.example` with empty values.
- `EXPO_PUBLIC_*` is compiled in. Treat as public config.

## WebView

Default: **do not** embed the web panel in a WebView. Use native screens +
the mobile API. If a WebView is required: HTTPS only, no `javascript:` URLs,
no mixed content, disable file access.

## Logging

Never log tokens, passwords, 2FA codes, full PIX keys, or raw card data.
Redact in Sentry / console.

## Input

Zod-validate every API body. Amounts as numbers with min. PIX key types
enumerated (`DOCUMENT` / `EMAIL` / `PHONE` / `RANDOM`).

## 2FA

TOTP / email code on a dedicated screen. Throttle resend. Recovery codes
are single-use.

## Platform

- iOS ATS on. Android `usesCleartextTraffic` false in prod.
- Permissions: ask only when the screen needs camera/notifications.
- No `android:debuggable` in release.

## Forbidden

| Action | Why |
|---|---|
| Exploit PoCs or instrumentation targeting third-party apps (MASVS testing on your own debug builds is permitted) | Unauthorized third-party testing |
| Shipping a debug menu that dumps SecureStore in release builds | Secret leak |
| Deceptive imitation of a third-party bank or brand you do not represent | Impersonation (hard limit) |
| Hardcoded `ak_…` tokens | Stolen session |
| `Math.random()` for tokens/nonces, or AES-128 / ECB / CBC without MAC | Weak crypto — use `expo-crypto` CSPRNG + 256-bit AEAD (`crypto-post-quantum`) |
| `expo-jwt < 1.8.3` | `CVE-2026-143977` (`alg: none` auth bypass) |

## See Also

- `security-baseline` — generic OWASP
- `react-native-security` — storage / session
- memory `mobile-secure-coding`
