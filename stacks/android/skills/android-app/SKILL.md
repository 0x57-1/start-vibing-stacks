---
name: android-app
version: 1.0.0
description: >-
  Configure a native Kotlin Android app, Gradle Version Catalog, Hilt or Koin,
  FCM push notifications, release signing, and Google Play Console AAB
  distribution. Use for Android application modules, not Expo / React Native.
---

# Native Android App Lifecycle, FCM & Google Play

Use the project's Gradle wrapper. Keep debug builds independent of upload credentials. **Do not sign a release or upload to Google Play Console unless the user explicitly asked to ship.**

## 1. Gradle & App Lifecycle

- Start with JDK 21+, Kotlin 2.1+, Android Gradle Plugin (AGP) 8.9+, and a compatible Gradle wrapper. Check the AGP compatibility matrix before changing Kotlin, Gradle, or `compileSdk`.
- Pin plugins and libraries in the Gradle Version Catalog (`gradle/libs.versions.toml`). Match the Compose compiler plugin to Kotlin; use the Compose BOM for UI artifacts. Respect AGP's built-in Kotlin support where enabled.
- Keep `applicationId` stable after publication. Give debug variants a distinct application ID and separate backend configuration. Resolve resources and manifest placeholders per variant.
- Use one DI framework. With Hilt, annotate the application `@HiltAndroidApp`, entry activities `@AndroidEntryPoint`, and injected view models `@HiltViewModel`. With Koin, load modules once in `Application.onCreate()`. Scope repositories to the app and screen state to the navigation entry.

## 2. FCM Push Notifications

1. Register a non-exported `FirebaseMessagingService` for `com.google.firebase.MESSAGING_EVENT`. Create notification channels on Android 8+ before posting.
2. Declare `android.permission.POST_NOTIFICATIONS` and request it in context on Android 13+ (API 33). Handle refusal without blocking the app.
3. Sync the current registration token after sign-in and on `onNewToken()`. Upsert by installation and account over authenticated HTTPS. Retry transient failures with WorkManager; recheck account ownership before sending queued updates.
4. On logout, revoke the account's registration on the backend before clearing credentials, cancel stale sync work, and delete the local FCM token when appropriate. Token deletion alone does not remove a server association.
5. Keep `onMessageReceived()` short. Queue longer work, avoid sensitive notification text, and validate destinations before opening a screen. Test foreground, background, denied permission, and account switches.

## 3. Release Signing & AAB

- Gitignore `keystore.properties`, `*.jks`, and `*.keystore`; never commit them. Keep the upload key outside the repo. Read signing inputs from protected CI secrets or the local properties file, never from source or logs.
- For an explicitly requested release, verify the package, track, increasing `versionCode`, release checks, and Play App Signing enrollment. Fail if the upload key is absent; never substitute debug signing.
- Run `./gradlew bundleRelease` (or the selected flavor's bundle task). Verify the signed `.aab` under the app module's `build/outputs/bundle/`. Upload through Google Play Console to the requested track. Default to Internal Testing; production rollout requires explicit approval.

## See Also

`kotlin-android` for local commands, `android-ui-compose` for screens, `android-security-integrity` for device authentication, and `android-testing` for release checks.
