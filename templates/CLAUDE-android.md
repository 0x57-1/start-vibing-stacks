# {{PROJECT_NAME}}

## Recent Changes

<!-- APPEND-ONLY LIFO. Each Claude instance PREPENDS a new `### YYYY-MM-DD · branch · vX.Y.Z` heading
     + 1-4 lines below it. Drop only the OLDEST entry when count > 10. NEVER edit a peer's entry. -->

### {{DATE}} · main · v0.1.0
Native Android app (Kotlin + Jetpack Compose). Gradle and Android Emulator workflows with Material 3, Android Keystore, Play Integrity, FCM, and Google Play.

## 30 Seconds Overview

{{PROJECT_NAME}} is a native Android app built in Kotlin with Jetpack Compose and Material 3. Local builds and JVM tests use the Gradle wrapper via `node scripts/android-dev.mjs`. Verify native UI on Android Emulator. Distribution goes through Google Play Console only when explicitly requested.

## Stack

| Piece | Where it lives |
|---|---|
| Interface | Jetpack Compose, Material 3, Navigation 3 / Compose, TalkBack (`android-ui-compose`) |
| Build & Emulator | JDK 21 (Temurin), AGP 9 (built-in Kotlin — no `kotlin-android` plugin), Kotlin 2.5+, Android SDK, Gradle, `adb` (`kotlin-android`) |
| Device Auth & Security | Play Integrity, Android Keystore + StrongBox, Tink AEAD + `datastore-tink` (`android-security-integrity`) |
| Push Notifications | FCM via `FirebaseMessagingService` (`android-app`) |
| Store | Room 3 / SQLDelight / Proto & Encrypted DataStore (`android-persistence`) |
| Tests | JUnit, Coroutines Test, Turbine, Robolectric + Roborazzi JVM screenshots, Compose UI tests (`android-testing`) |
| Ship | Signed AAB (16 KB page-size compliant), Google Play Internal Testing / Production (`android-app`) |

## Checklist

Run `node scripts/android-dev.mjs doctor` first on a new machine (on macOS Apple Silicon: `brew install --cask android-studio temurin@21`, SDK in `~/Library/Android/sdk`, `arm64-v8a` `_ps16k` AVD, avoid cloud-synced repo folders). Run `node scripts/android-dev.mjs build` and `node scripts/android-dev.mjs test`. For screen changes, run `node scripts/android-dev.mjs run`, `node scripts/android-dev.mjs screenshot`, or `node scripts/android-dev.mjs instrumented`. Run `node scripts/check-android-security.mjs` before commit.

## Forbidden

| Action | Why |
|---|---|
| Storing tokens in plaintext `SharedPreferences` or DataStore | Use Tink AEAD with Keystore-protected keys |
| Shipping debug integrity or device key providers | Release requires real providers and server verification |
| Using Playwright / web CSS / Expo idioms on native screens | Verify with Compose previews, UI tests, and Android Emulator |
| Committing signing material or uploading bundles unprompted | Keep upload keys private and ship only on explicit request |
| Allowing cleartext traffic or user CAs in release | Enforce the release network security configuration |
