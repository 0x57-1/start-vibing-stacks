---
name: kotlin-android
version: 1.0.0
description: >-
  Local native Android CLI cookbook for Kotlin Gradle builds, Android Emulator
  selection, APK installation, adb screenshots, night mode, logcat, deep links,
  lint, formatting, and instrumented tests.
---

# Kotlin Android — Gradle, Emulator & adb

Run from the project root with JDK 21+, Android SDK platform-tools, and the checked-in Gradle wrapper. Use `gradlew.bat` on Windows. Choose a local test emulator explicitly when several devices are connected.

## 1. Project Commands

```bash
node scripts/android-dev.mjs build
node scripts/android-dev.mjs test
node scripts/android-dev.mjs emulators
node scripts/android-dev.mjs run
node scripts/android-dev.mjs instrumented
node scripts/android-dev.mjs lint
node scripts/android-dev.mjs format
```

`test` runs JVM tests. `instrumented` requires a connected test device. Formatting can rewrite source; review the diff. For the static security gate run `node scripts/check-android-security.mjs`.

## 2. Gradle Wrapper

```bash
./gradlew --version
./gradlew projects
./gradlew :app:tasks --all
./gradlew :app:assembleDebug :app:testDebugUnitTest :app:lintDebug
./gradlew :app:connectedDebugAndroidTest
```

Replace `:app` and `Debug` with the actual module and variant. For a failing task rerun just that task with `--stacktrace`. Check available Spotless or ktlint tasks before formatting. Release signing belongs to `android-app`.

## 3. Android Emulator & adb

List virtual devices with `emulator -list-avds`. Start one in Android Studio Device Manager or with `emulator -avd "$AVD_NAME"`. Check `adb devices -l` and set `ANDROID_SERIAL` to the selected emulator serial. Wait for `adb shell getprop sys.boot_completed` to return `1`.

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell cmd uimode night yes
adb exec-out screencap -p > dark.png
adb shell cmd uimode night no
adb exec-out screencap -p > light.png
adb shell am start -W -a android.intent.action.VIEW -d 'https://example.invalid/inbox' "$APP_ID"
adb logcat --pid="$(adb shell pidof -s "$APP_ID")"
```

Set `APP_ID` to the installed debug application ID. Use the project's test host for deep links; targeting a package tests routing, not App Links verification. On API 31+ inspect `adb shell pm get-app-links "$APP_ID"` and retry the intent without the package to check resolver behavior.

Capture only synthetic data, redact logs before sharing, and restore the initial night mode after testing. See `android-testing` and `android-ui-compose` for assertions and visual checks.
