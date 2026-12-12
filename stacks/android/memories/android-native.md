---
name: android-native
version: 1.0.0
description: Native Android stack (Kotlin + Jetpack Compose). Material 3,
  Gradle, Android Emulator, Play Integrity, Android Keystore, FCM push
  notifications, Room / SQLDelight / Proto DataStore, and Google Play bundles.
---

# Native Android (Kotlin + Jetpack Compose)

Compose owns screens and navigation. A `ViewModel` exposes immutable `StateFlow` state; screens collect it with `collectAsStateWithLifecycle()` and send events back. Keep platform services and storage behind injected interfaces. Bridge existing Views with `AndroidView` where needed.

- Gradle Version Catalog, Hilt / Koin, FCM push notifications, release signing, and Google Play Console uploads live in skill `android-app`.
- Material 3, type-safe Navigation Compose, adaptive layouts, edge-to-edge insets, TalkBack, previews, and Android Emulator screenshots live in skill `android-ui-compose`.
- Play Integrity, Android Keystore + StrongBox, biometric signing, encrypted tokens, single-flight refresh, and verified App Links live in skill `android-security-integrity`.
- Stores: Room by default, SQLDelight for SQL-first projects, Proto DataStore for small structured preferences (`android-persistence`).
- JVM tests, coroutine and Flow assertions, Room migrations, and Compose instrumentation on Android Emulator live in skill `android-testing`.
- Local Gradle and `adb` commands live in skill `kotlin-android` (`node scripts/android-dev.mjs build|test|instrumented|run|lint|format|emulators`).
- Keep private keys in Android Keystore and persisted tokens in Tink AEAD-encrypted storage. Run `node scripts/check-android-security.mjs` before commit. Never sign or upload an Android App Bundle unless the user explicitly asked to ship.
