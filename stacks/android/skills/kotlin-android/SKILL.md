---
name: kotlin-android
version: 1.1.0
description: >-
  Local native Android CLI cookbook and macOS (Apple Silicon) toolchain
  bootstrap: JDK 21 Temurin, Android Studio SDK, arm64-v8a 16 KB AVD setup,
  cloud-sync pitfalls, .gitignore essentials, Gradle wrapper, adb screenshots,
  USB/wireless debugging, logcat, deep links, lint, and instrumented tests.
---

# Kotlin Android — macOS Bootstrap, Gradle, Emulator & adb

Start any new Android machine or repo by running `node scripts/android-dev.mjs doctor` to verify JDK 21, Android Studio, `ANDROID_HOME`, `adb`, `emulator`, AVDs, and workspace path before writing code.

## 1. macOS (Apple Silicon) Toolchain Bootstrap

### Recommended install path (avoid duplicate SDKs/ADBs)
```bash
# Install Android Studio (latest stable) + Temurin JDK 21 (matches CI) + optional scrcpy mirroring
brew install --cask android-studio temurin@21
brew install scrcpy
```
- **Do NOT install** `brew install --cask android-commandlinetools` (ships an older `cmdline-tools` in a second SDK root and pulls JDK 27), `brew install --cask android-platform-tools` (creates a conflicting second `adb`), `brew install gradle` (always use the repo's `./gradlew`), `brew install kotlin` (supplied by AGP built-in Kotlin), or NDK unless the app has C/C++ native code.
- Open Android Studio once → run the **Standard Setup Wizard** (installs SDK into `~/Library/Android/sdk`) → in *Settings → Languages & Frameworks → Android SDK → SDK Tools* tick **Android SDK Command-line Tools (latest)**.

### Shell environment (`~/.zshrc`)
```bash
export JAVA_HOME="$(/usr/libexec/java_home -v 21)"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
# Optional default AVD used by scripts/android-dev.mjs:
export ANDROID_AVD="Medium_Phone_API_37"
```
Also commit `gradle/gradle-daemon-jvm.properties` (`./gradlew updateDaemonJvm --jvm-version=21 --jvm-vendor=adoptium`) with `org.gradle.toolchains.foojay-resolver-convention` `1.0.0` in `settings.gradle.kts` so Android Studio, CLI, and CI reuse the same JDK 21 Gradle daemon.

### Apple Silicon AVD & 16 KB page-size image (`arm64-v8a` only)
Never download `x86_64` system images on M-series Macs. Apps targeting API 35+ must support **16 KB page sizes** (Play enforcement Feb 2027), so test on a `_ps16k` image:
```bash
sdkmanager --licenses
sdkmanager --install \
  "cmdline-tools;latest" "platform-tools" "emulator" \
  "platforms;android-37.2" "build-tools;36.0.0" \
  "system-images;android-37.2;google_apis_playstore_ps16k;arm64-v8a"

avdmanager create avd \
  -n Medium_Phone_API_37 \
  -k "system-images;android-37.2;google_apis_playstore_ps16k;arm64-v8a" \
  -d medium_phone
```
Budget ~20–35 GB disk for Android Studio + SDK + 1–2 AVDs + `~/.gradle` caches (~4 GB RAM per running AVD).

### Cloud-synced folders (Google Drive / iCloud / Dropbox) & `.gitignore`
- **Avoid building Android repos inside cloud-synced folders** (Google Drive "My Computer", iCloud, Dropbox): `.gradle/`, `build/`, `.kotlin/`, and `.idea/` thrash sync daemons and corrupt Gradle locks. Prefer moving the clone outside sync (e.g., `~/Developer/`) or relocating caches via `org.gradle.projectcachedir` + `kotlin.project.persistent.dir`.
- **`.gitignore` essentials:** ignore `.gradle/`, `build/`, `.kotlin/`, `local.properties`, `.idea/`, `*.iml`, `*.apk`, `*.aab`, `*.jks`, `*.keystore`, `keystore.properties`, `google-services.json`, `secrets.properties`, and `/artifacts/`; **explicitly keep** `!gradle/wrapper/gradle-wrapper.jar` and `!gradle/wrapper/gradle-wrapper.properties`.

## 2. Project Commands (`scripts/android-dev.mjs`)

```bash
node scripts/android-dev.mjs doctor                     # verify JDK, SDK, AVDs, adb & workspace path
node scripts/android-dev.mjs build                      # ./gradlew assembleDebug
node scripts/android-dev.mjs test                       # ./gradlew testDebugUnitTest (JVM)
node scripts/android-dev.mjs emulators                  # list connected adb devices & AVDs
node scripts/android-dev.mjs run                        # boot AVD if needed, installDebug & launch
node scripts/android-dev.mjs screenshot /tmp/screen.png # capture live PNG from emulator/device
node scripts/android-dev.mjs logcat                     # dump recent app-scoped logcat
node scripts/android-dev.mjs instrumented               # ./gradlew connectedDebugAndroidTest
node scripts/android-dev.mjs lint                       # ktlintCheck / detekt / lintDebug
node scripts/android-dev.mjs format                     # ktlintFormat (when declared)
```

For the static security gate run `node scripts/check-android-security.mjs`.

## 3. Gradle Wrapper

```bash
./gradlew --version
./gradlew projects
./gradlew :app:assembleDebug :app:testDebugUnitTest :app:lintDebug
./gradlew :app:connectedDebugAndroidTest
```

Replace `:app` and `Debug` with the actual module and variant. For a failing task rerun just that task with `--stacktrace`.

## 4. Physical Android Device (USB / Wireless) & Emulator `adb`

No USB driver is needed on macOS: enable *Developer options → USB debugging* on the phone, accept the RSA prompt, and verify with `adb devices -l`. For Android 11+ wireless debugging on the same Wi-Fi: `adb pair <ip>:<pairing-port>` then `adb connect <ip>:<port>` (mirror live screen with `scrcpy`).

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell cmd uimode night yes
adb exec-out screencap -p > dark.png
adb shell cmd uimode night no
adb exec-out screencap -p > light.png
adb shell am start -W -a android.intent.action.VIEW -d 'https://example.invalid/inbox' "$APP_ID"
adb logcat --pid="$(adb shell pidof -s "$APP_ID")"
```

On API 31+ inspect App Links verification with `adb shell pm get-app-links "$APP_ID"`. Capture only synthetic data, redact logs before sharing, and restore the initial night mode after testing. See `android-app`, `android-testing`, and `android-ui-compose`.
