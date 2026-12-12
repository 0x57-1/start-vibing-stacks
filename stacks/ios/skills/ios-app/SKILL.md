---
name: ios-app
version: 1.1.0
description: >-
  Native iOS app lifecycle, Xcode MCP (xcrun mcpbridge), iPhone Simulator
  workflows, APNs push notifications, PrivacyInfo.xcprivacy, capabilities &
  entitlements, and TestFlight / App Store Connect archive & upload. Use when
  creating, configuring, building, or shipping a native SwiftUI/UIKit iOS app.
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

## 4. TestFlight & App Store Connect Shipping (Only When Asked)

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
