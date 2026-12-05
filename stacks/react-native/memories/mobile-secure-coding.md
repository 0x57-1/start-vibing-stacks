---
version: 1.1.0
---

# Memory: Mobile secure coding (owned RN app)

> MASVS-style rules for **this** app's source. Not third-party APK/IPA cracking.

- Secrets stay off the JS bundle. `.env.example` only in git.
- No WebView of the web panel unless the user explicitly asks — prefer the
  mobile API + native screens.
- Never log Bearer, refresh, 2FA, or full payment keys.
- Zod every write. ATS / no cleartext in production.
- Hard limits: no exploit PoCs against third-party apps; no deceptive imitation
  of third-party bank/brand UI; no SSL-kill or jailbreak-bypass shipped in release builds
  (debug-only local proxy configuration and MASVS testing on your own debug builds are permitted).

Skills: `react-native-security`, `react-native-secure-coding`, `react-native-http`.
