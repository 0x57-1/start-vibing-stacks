---
name: android-app
version: 1.1.0
description: >-
  Configure a native Kotlin Android app with AGP 9 built-in Kotlin, Gradle
  Version Catalog, Compose BOM, Navigation 3, Hilt or Koin, OkHttp 5 / Retrofit 3,
  FCM push notifications, Play targetSdk / 16 KB page compliance, release signing,
  and Google Play Console AAB distribution. Not Expo / React Native.
---

# Native Android App Lifecycle, AGP 9, FCM & Google Play

Use the project's Gradle wrapper (`./gradlew`). Keep debug builds independent of upload credentials. **Do not sign a release or upload to Google Play Console unless the user explicitly asked to ship.**

## 1. AGP 9, Gradle & Dec 2026 Ecosystem Baseline

- **Toolchain baseline (Dec 2026):** JDK 21 (Temurin, pinned via `gradle/gradle-daemon-jvm.properties` + `foojay-resolver-convention` `1.0.0`), **AGP 9.5.x** (`com.android.application`), **Gradle wrapper 9.9.x**, **Kotlin 2.5.x**, and **KSP2 (`2.3.x`)**.
- **AGP 9 built-in Kotlin (critical):** AGP 9 enables Kotlin compilation by default — **do NOT apply `org.jetbrains.kotlin.android` (`kotlin-android`)** (incompatible with the AGP 9 DSL). Apply `org.jetbrains.kotlin.plugin.compose` (matching Kotlin version) and `org.jetbrains.kotlin.plugin.serialization` as needed; Gradle aligns KGP automatically.
- **Google Play Store SDK & 16 KB page floors:** Play requires `targetSdk >= 36` (recommend `compileSdk = 37` / `minorApiLevel = 2` and `targetSdk = 37` for new apps; `minSdk = 28` or `24` hard floor). Apps targeting API 35+ must support **16 KB page sizes** (enforced Feb 2027) — pure Kotlin/JVM apps comply automatically; verify native `.so` alignment with APK Analyzer and `_ps16k` emulator images.
- **Pin everything in `gradle/libs.versions.toml`:**
  - UI & Navigation: Compose BOM (`2026.12.00` → Compose UI `1.13.x`, Material 3 `1.5.x`, M3 Adaptive `1.3.x`), **Navigation 3** (`androidx.navigation3:navigation3-{runtime,ui}:1.2.x` + `lifecycle-viewmodel-navigation3:2.11.x` + `hilt-lifecycle-viewmodel-compose:1.4.x`) for new Compose apps (or type-safe Nav2 `2.10.x` on existing apps — never mix both). Avoid deprecated `material-icons-extended`.
  - DI: **Hilt `2.61+`** (AGP 9 compatible; `@HiltAndroidApp`, `@AndroidEntryPoint`, `@HiltViewModel`) for Android-only apps; Koin `4.2.x` when sharing a KMP graph.
  - Networking & Images: **OkHttp 5 (`5.5.x`) + Retrofit 3 (`3.0.x`)** with first-party `converter-kotlinx-serialization` (or Ktor `3.6.x` for KMP), **Coil 3 (`3.7.x`)** sharing the app `OkHttpClient`.
  - Lint & Formatting: **`org.jlleitschuh.gradle.ktlint` (`15.x` / `io.github.ktlint.core:ktlint-cli:2.0.0`)** + **Slack `compose-lint-checks` (`1.6.x`)** inside `lintDebug`. Skip stale `detekt 1.x` until `dev.detekt 2.0` reaches stable.
- Keep `applicationId` stable after publication. Give debug variants a distinct `applicationIdSuffix` (e.g., `.debug`) and separate backend configuration.

## 2. FCM Push Notifications

1. Register a non-exported `FirebaseMessagingService` for `com.google.firebase.MESSAGING_EVENT`. Use **Firebase BoM `35.3.x`** (main artifacts — `-ktx` modules were removed in BoM 34+) and `com.google.gms.google-services` `4.6.x`. Keep `google-services.json` gitignored (inject in CI from secrets).
2. Create notification channels on Android 8+ before posting. Declare `android.permission.POST_NOTIFICATIONS` and request it in context on Android 13+ (API 33). Handle refusal without blocking the app.
3. Sync the current registration token after sign-in and on `onNewToken()`. Upsert by installation and account over authenticated HTTPS. Retry transient failures with WorkManager (`2.12.x`); recheck account ownership before sending queued updates.
4. On logout, revoke the account's registration on the backend before clearing credentials, cancel stale sync work, and delete the local FCM token when appropriate. Token deletion alone does not remove a server association.
5. Keep `onMessageReceived()` short. Queue longer work, avoid sensitive notification text, and validate destinations before opening a screen. Test foreground, background, denied permission, and account switches.

## 3. Release Signing & AAB

- Gitignore `keystore.properties`, `*.jks`, and `*.keystore`; never commit them. Keep the upload keystore **outside** the repo and outside cloud-synced folders (e.g., `~/.gradle/gradle.properties` or CI secrets).
- For an explicitly requested release, verify `applicationId`, track, increasing `versionCode`, `node scripts/check-android-security.mjs`, and Play App Signing enrollment. Fail if the upload key is absent; never substitute debug signing.
- Run `./gradlew bundleRelease` (or the selected flavor's bundle task). Verify the signed `.aab` under `app/build/outputs/bundle/` (optionally test install locally via `bundletool`). Upload through Google Play Console to the requested track (default: Internal Testing; production rollout requires explicit approval).

## See Also

`kotlin-android` for macOS/local toolchain bootstrap & `adb` commands, `android-ui-compose` for screens, `android-security-integrity` for Play Integrity & Keystore, `android-persistence` for Room 3 / SQLDelight / DataStore, and `android-testing` for JVM/Roborazzi/instrumented tests.
