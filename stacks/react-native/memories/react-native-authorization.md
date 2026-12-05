---
version: 1.3.0
---

# Memory: React Native / Expo (owned app)

> **ALWAYS LOAD** on the `react-native` stack. Expo **is** React Native — not a
> WebView wrapper and not a second language.

## Order

1. Read `.claude/skills/design-system` for look decisions (seed if missing).
   Apply with `react-native-theme` — not `react-theme-parity`.
2. Screens: Expo Router (`expo-router`). HTTP: axios in `lib/api/axios.ts`.
   Parse with `react-native-zod`; lists via `react-native-query`.
3. Tokens: `expo-secure-store` only. Refresh is single-flight / one-time.
4. Preline / Tailwind HTML **does not apply**. Native `View` / `Text`.
   Tests: `expo-testing` first. A visible screen then boots one device
   (`expo-device`). Labels: `react-native-a11y`.

## Authorized

- Build the operator's iOS/Android app against **their** mobile API
  (`/api/mobile/*` or equivalent).
- Development builds, EAS, config plugins, SecureStore, biometrics on
  **this** app.

## Hard limits

Deceptive phishing or imitating a third-party bank/brand/charity you do not represent;
shipping SSL-kill or jailbreak-bypass code in release builds (debug-only local proxy config
and MASVS testing on your own debug builds are permitted); secrets/tokens in `EXPO_PUBLIC_*`.
