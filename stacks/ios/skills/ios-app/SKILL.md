---
name: ios-app
version: 1.3.1
description: >-
  Native iOS app lifecycle, Xcode MCP (xcrun mcpbridge), iPhone Simulator &
  connected physical iPhone real-time testing/debugging (xcrun devicectl,
  live console logs, screenshots, XCUITest, lldb), APNs push notifications,
  PrivacyInfo.xcprivacy, capabilities & entitlements, and TestFlight / App Store
  Connect archive & upload. Use when creating, configuring, building, debugging
  on Simulator or physical iPhone, or shipping a native SwiftUI/UIKit iOS app.
  Not Expo / React Native.
---

# Native iOS App Lifecycle, APNs & TestFlight

SwiftUI owns screens, navigation, and reactive state (`@Observable`). UIKit stays available for `UIApplicationDelegateAdaptor` (APNs tokens, background URL sessions), camera/scanner capture, and specialized `UIViewRepresentable` controls. Do not archive or upload to TestFlight unless the user explicitly asked to ship.

## 1. Xcode MCP & Apple Bundled Skills

- The **only** MCP server for this stack is `xcrun mcpbridge` (server name `xcode`). Do not load Playwright, Figma, Context7, or database MCPs.
- Apple's official SwiftUI / Instruments / security skills ship inside Xcode at `$(xcrun agent plugin path --plugin-format claude)`. Read them there — never copy them into the repo:
  - `swiftui-specialist` / `swiftui-whats-new-27`
  - `device-interaction` (iPhone Simulator & physical device controls)
  - `audit-xcode-security-settings` (before Release / TestFlight)
  - `xctrace` (Instruments CPU, memory, and hitch profiling)
  - `accessibility-*` (VoiceOver, contrast, Dynamic Type)
  - `app-intents-specialist` (Shortcuts / Spotlight / Siri)

## 2. Bootstrapping & Project Structure

When creating a brand-new iOS Xcode project from the CLI, **never hand-edit `.xcodeproj/project.pbxproj` UUIDs**. Author a declarative `project.yml` and generate the project with **`xcodegen generate`** (`brew install xcodegen` if missing):

```yaml
name: MyMobileApp
options:
  bundleIdPrefix: com.example
  deploymentTarget:
    iOS: "18.0"
targets:
  MyMobileApp:
    type: application
    platform: iOS
    sources: [Sources/App]
    entitlements:
      path: Sources/App/MyMobileApp.entitlements
    settings:
      base:
        PRODUCT_BUNDLE_IDENTIFIER: com.example.mymobileapp
        SWIFT_VERSION: "6.0"
  MyMobileAppTests:
    type: bundle.unit-test
    platform: iOS
    sources: [Tests/UnitTests]
    dependencies:
      - target: MyMobileApp
```

Re-run `xcodegen generate` whenever adding targets, capabilities, or SwiftPM packages in `project.yml`.

```swift
import SwiftUI
import UserNotifications

@main
struct MyMobileApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        WindowGroup {
            RootTabView()
        }
    }
}
```

- Keep `@Observable` models on `@MainActor`; push networking, SwiftData `ModelActor` work, GRDB queries, and Secure Enclave / App Attest operations into structured `async` services.
- Include a **`PrivacyInfo.xcprivacy`** Privacy Manifest declaring required-reason APIs (`NSPrivacyAccessedAPITypes`, e.g., `UserDefaults`, file timestamps, disk space) and collected data types so App Store Connect validation passes cleanly.

## 3. APNs Push Notifications

1. Enable **Push Notifications** (and **Background Modes → Remote notifications** if using silent pushes) in Signing & Capabilities → generates `aps-environment` (`development` in Debug, `production` in Release).
2. Request notification permission **in context** (after onboarding or user opt-in, never blindly on first cold-launch frame):

```swift
final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let hexToken = deviceToken.map { String(format: "%02.2hhx", $0) }.joined()
        Task { await PushRegistrationService.shared.syncToken(hexToken) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        // Log non-PII diagnostic; APNs registration fails on Simulators without Apple Push entitlements.
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        [.banner, .sound, .badge]
    }
}
```

3. Send the hex APNs token over an authenticated TLS 1.3 endpoint bound to the current device/session; **revoke the device token on logout**.
4. Test locally on iPhone Simulator with `.apns` payload files:
   `xcrun simctl push booted <bundle-id> payload.apns`

## 4. Visual Verification & Real-Time Debugging (iPhone Simulator & Connected Physical iPhone)

Verify every UI change on a running iPhone Simulator **or directly on a connected physical iPhone** before calling it done. **You CAN build, install, launch with live logs, capture screenshots, run `XCUITest`, and debug via `lldb` on a connected physical iPhone in real time** — check `node scripts/ios-dev.mjs devices` whenever the user asks to test on their phone or when verifying hardware features (App Attest, Secure Enclave, APNs, camera, Face ID).

### Connected Physical iPhone (`xcrun devicectl` + `xcrun mcpbridge` + `lldb`)

Prerequisites (one-time on the iPhone): Developer Mode enabled (*Settings → Privacy & Security → Developer Mode*), trusted USB/Wi-Fi pairing with this Mac, valid dev signing Team, and screen unlocked during UI tests/screenshots. Scope is your signed app (iOS does not allow unlocking the phone or driving unrelated third-party apps).

```bash
# 1. Discover connected physical iPhone/iPad (shows UDID, iOS version, wired/Wi-Fi, DevMode)
node scripts/ios-dev.mjs devices

# 2. Build (with -allowProvisioningUpdates), install, launch & stream live stdout/errors
node scripts/ios-dev.mjs device-run --console

# 3. Capture a live PNG screenshot from the physical iPhone and Read it to verify UI
node scripts/ios-dev.mjs device-screenshot /tmp/ios-device.png

# 4. Run unit tests + XCUITest flows (taps, typing, assertions) directly on the iPhone
node scripts/ios-dev.mjs device-test

# 5. Live LLDB debugging on the physical iPhone (inspect stack traces, variables, crashes)
# xcrun lldb  →  (lldb) device select <DeviceName>  →  (lldb) device process attach -p <PID>

# 6. Simulate real-device conditions & inspect diagnostics
xcrun devicectl device simulate location --device "$UDID" --latitude -23.5505 --longitude -46.6333
xcrun devicectl device simulate biometrics --device "$UDID" --match
xcrun devicectl device process sendMemoryWarning --device "$UDID" --pid "$PID"
xcrun devicectl device process openURL --device "$UDID" "https://example.com/app/verify"
```

When Xcode is open with `xcrun mcpbridge` connected, `DeviceInteractionStartWorkspaceSession` → `DeviceInteractionInstallAndRun` → `DeviceEventSynthesize` → `DeviceInteractionEndSession` can also drive interactive sessions on the selected physical iPhone destination.

### Xcode open on Simulator (`xcrun mcpbridge` connected)

Follow Apple's bundled `device-interaction` skill lifecycle:

1. **`DeviceInteractionStartWorkspaceSession`**: attach to the open workspace and pick the iPhone Simulator destination.
2. **`DeviceInteractionInstallAndRun`**: build, install, and launch the current scheme.
3. **`DeviceEventSynthesize`**: drive the flow (tap / type / scroll / swipe), then capture a **screenshot** and the **UI hierarchy** after each step. Check for:
   - truncated or clipped text, overlapping views, and controls hidden under the Dynamic Island or home indicator
   - Dark Mode contrast and hard-coded colors
   - Dynamic Type at accessibility sizes (`AX1`–`AX5`) without layout breakage
   - missing accessibility labels in the hierarchy
4. **`DeviceInteractionEndSession`**: **always** close the session when done, including after failures.

For fast component iteration, render SwiftUI `#Preview` blocks through `xcrun mcpbridge` instead of relaunching the full app. Add previews for light/dark and large Dynamic Type variants:

```swift
#Preview("Dark · AX3") {
    ProfileCard(user: .preview)
        .preferredColorScheme(.dark)
        .dynamicTypeSize(.accessibility3)
}
```

### Xcode closed (headless CLI fallback)

```bash
node scripts/ios-dev.mjs run                                 # build + boot + install + launch
xcrun simctl io booted screenshot /tmp/ios.png               # capture the current screen
xcrun simctl ui booted appearance dark                       # toggle Dark Mode (use `light` to revert)
xcrun simctl ui booted content_size extra-extra-extra-large  # Dynamic Type check
xcrun simctl spawn booted log stream --level debug \
  --predicate 'subsystem == "com.example.mymobileapp"'       # live os.Logger output
ls -t ~/Library/Logs/DiagnosticReports/*.ips | head -5       # recent crash reports
xcrun xctrace list devices                                   # find the booted Simulator UDID
xcrun xctrace record --template 'Time Profiler' \
  --device "$SIM_UDID" --attach MyApp \
  --output /tmp/MyApp.trace                                  # CPU; also 'Allocations', 'Leaks', 'Animation Hitches'
```

- Read the screenshot after each capture; do not claim a layout is fixed without looking at it.
- Symbolicate `.ips` crash reports against the matching build's dSYM before diagnosing.
- Profile Release-like builds for performance numbers; Debug builds overstate CPU cost.

## 5. TestFlight & App Store Connect Shipping (Only When Asked)

Store App Store Connect API credentials (`Issuer ID`, `Key ID`, `.p8` key) in CI secrets or Keychain — never in git or `.env`.

```bash
# 1. Static security & simulator test gates first
node scripts/check-apple-entitlements.mjs
node scripts/ios-dev.mjs test

# 2. Archive for generic iOS device
xcodebuild archive \
  -project MyApp.xcodeproj \
  -scheme MyApp \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath build/MyApp.xcarchive

# 3. Export signed IPA using ExportOptions.plist (method: app-store-connect)
xcodebuild -exportArchive \
  -archivePath build/MyApp.xcarchive \
  -exportOptionsPlist ExportOptions.plist \
  -exportPath build/export

# 4. Upload to TestFlight / App Store Connect (API key stored outside repo)
xcrun altool --upload-app \
  --type ios \
  --file build/export/MyApp.ipa \
  --apiKey "$ASC_KEY_ID" \
  --apiIssuer "$ASC_ISSUER_ID"
```

- Always verify `aps-environment = production`, `com.apple.developer.devicecheck.appattest-environment = production`, and absence of `get-task-allow` in Release archives.
- Increment `CFBundleVersion` (`CURRENT_PROJECT_VERSION`) on every TestFlight upload.

## Install When Missing

| Missing | Action |
|---|---|
| `xcodebuild -version` fails | Confirm with user before installing Xcode from App Store / developer.apple.com, then `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer && sudo xcodebuild -runFirstLaunch` |
| No iPhone Simulator runtime | `xcodebuild -downloadPlatform iOS` |
| Missing `xcode` MCP | `npx --yes start-vibing-stacks@latest migrate --apply` (writes `xcrun mcpbridge` across targets) |

## See Also

- `ios-ui-hig` — SwiftUI 6+ / iPhone & iPad HIG, `TabView`, `NavigationStack`, sheets, Liquid Glass
- `ios-security-attest` — App Attest (`DCAppAttestService`), Keychain + Secure Enclave device auth, URLSession hardening
- `swift-ios` — local `ios-dev.mjs` and `xcrun simctl` commands
- `apple-security` — CryptoKit PQC (`MLKEM768`, `MLDSA65`), ATS, GRDB SQL safety
- `apple-testing` — Swift Testing, XCTest, XCUITest
- `mobile-exploratory-qa` — optional non-blocking CI persona QA (`mobile-agent-testers` on iOS Simulator via AXe)
