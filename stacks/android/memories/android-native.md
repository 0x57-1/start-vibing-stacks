---
name: android-native
version: 1.1.0
description: Native Android stack (Kotlin + Jetpack Compose). macOS/local
  toolchain bootstrap (JDK 21 Temurin, Android Studio SDK, arm64-v8a _ps16k
  AVD), AGP 9 built-in Kotlin, Material 3, Navigation 3, Room 3 / SQLDelight /
  datastore-tink, Play Integrity, Android Keystore, FCM, and Google Play AAB.
---

# Native Android (Kotlin + Jetpack Compose)

Compose owns screens and navigation. A `ViewModel` exposes immutable `StateFlow` state; screens collect it with `collectAsStateWithLifecycle()` and send events back. Keep platform services and storage behind injected interfaces. Bridge existing Views with `AndroidView` where needed.

- **Environment & macOS (Apple Silicon) bootstrap:** run `node scripts/android-dev.mjs doctor` first. On macOS, install via `brew install --cask android-studio temurin@21` (+ optional `scrcpy`) and install the SDK into `~/Library/Android/sdk` via Studio's Setup Wizard (never `brew android-commandlinetools` or `android-platform-tools`). Use `arm64-v8a` `_ps16k` (16 KB page-size) emulator images only. Keep Gradle repos outside cloud-synced folders (Google Drive / iCloud / Dropbox) or relocate `org.gradle.projectcachedir`. Full checklist & `.gitignore` live in `kotlin-android`.
- **AGP 9 & Dec 2026 defaults (`android-app`):** AGP 9.5+ has **built-in Kotlin** — do **not** apply `org.jetbrains.kotlin.android` (`kotlin-android`); pin JDK 21 daemon via `gradle-daemon-jvm.properties` + `foojay-resolver-convention`, target API `37` (`>= 36` Play floor) with 16 KB page compliance, use Compose BOM (`2026.12.00`), Navigation 3 (`1.2.x`), Hilt `2.61+`, OkHttp 5 + Retrofit 3, and `ktlint-gradle` `15.x` + Slack Compose lint.
- Material 3, type-safe Navigation 3 / Compose, adaptive layouts, edge-to-edge insets, TalkBack, previews, and Android Emulator screenshots (`node scripts/android-dev.mjs screenshot`) live in skill `android-ui-compose`.
- Play Integrity (`1.6.x` — note emulators return empty `deviceRecognitionVerdict`, keep debug stub in `BuildConfig.DEBUG`), Android Keystore + StrongBox, Biometric `1.4.x`, Tink `1.24.x` + `datastore-tink` (**never** deprecated `EncryptedSharedPreferences`), single-flight refresh, and verified App Links live in skill `android-security-integrity`.
- Stores: Room 3 (`androidx.room3`, KSP-only) by default, SQLDelight for SQL-first projects, Proto DataStore / `datastore-tink` for preferences & encrypted tokens (`android-persistence`).
- JVM tests, Coroutines Test, Turbine, Robolectric + Roborazzi JVM screenshot tests, MockWebServer3, Room migrations, and Compose instrumentation on Android Emulator live in skill `android-testing`.
- Local Gradle, doctor, screenshot, logcat, and `adb` commands live in skill `kotlin-android` (`node scripts/android-dev.mjs doctor|build|test|instrumented|run|screenshot|logcat|lint|format|emulators`).
- Keep private keys in Android Keystore and persisted tokens in Tink AEAD-encrypted storage (`datastore-tink`). Run `node scripts/check-android-security.mjs` before commit. Never sign or upload an Android App Bundle unless the user explicitly asked to ship.
