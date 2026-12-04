---
name: macos-app
version: 1.4.1
description: Native macOS app process. SwiftUI and AppKit in the same
  app, from a debug build through a signed and notarized DMG or pkg.
  Use when the project is an .xcodeproj, an .xcworkspace, or the user
  asks for a Mac app, a disk image, or an installer. Not Expo.
---

# Native macOS app

SwiftUI and AppKit both stay. A screen is SwiftUI. A control SwiftUI does not own is AppKit, bridged in. Do not delete one toolkit to "simplify" the app.

Do not notarize, build a DMG, or build a pkg unless the user asked to ship. When a step needs a missing piece, use "Install when missing". A full Xcode download starts only after the user agrees.

## Xcode, and nothing else

The MCP for this stack is the bridge Xcode already installs: `xcrun mcpbridge`, server name `xcode`. It builds, runs, tests, renders a SwiftUI preview, and searches Apple's documentation. Do not add Playwright, a database, Figma, Sentry, Context7, or a second Xcode server.

Apple's skills ship inside Xcode, not in this package. The folder is the path printed by `xcrun agent plugin path --plugin-format claude`. Read the skill there. Do not copy it into the repo. The set that matters here:

- `swiftui-specialist` and `swiftui-whats-new-27` for SwiftUI
- `building-document-based-swiftui-applications` when the app is document-based (that path stays AppKit-capable)
- `xctrace` for a hang, CPU, or memory measurement
- `audit-xcode-security-settings` before a signed build
- `app-intents-specialist` when the app exposes an intent
- `device-interaction` for a simulator or a device
- `modernize-tests` for the test target
- the three `accessibility-*` skills when the screen is for VoiceOver, contrast, or Dynamic Type

Claude loads that folder when the Xcode plugin is linked. Grok and Kimi have no plugin export from Xcode. They use the same `xcrun mcpbridge` entry, and they read those `SKILL.md` files at the printed path.

`swift-lsp` is SourceKit, not an MCP. The install is below, and it runs when diagnostics are needed and `sourcekit-lsp` is missing.

## Install when missing

Nothing in this list is installed up front. When a step needs a piece and that piece is missing, install that piece. A full Xcode download starts only after the user agrees. The other commands run as soon as the step needs them.

| Missing | Install |
|---|---|
| `xcode-select -p` fails, and the tree is only a Swift package | `xcode-select --install`. This is Command Line Tools. It is not enough for a Mac `.app`. |
| A Mac app, and `xcodebuild -version` fails | The user agrees, then installs Xcode from the App Store or from developer.apple.com/download. After the app is on disk: `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer` and `sudo xcodebuild -runFirstLaunch`. Do not `brew install` Xcode. |
| `xcrun agent plugin path --plugin-format claude` fails after Xcode is selected | Xcode is too old for the agent plugin. Update Xcode. Do not invent a second MCP. |
| The path prints, and Claude does not show the Apple skills | `claude plugin install xcode@claude-plugins-official`. That links the folder. Grok and Kimi have no plugin command. They read the `SKILL.md` files under the printed path. |
| Editing Swift, and `xcrun --find sourcekit-lsp` fails | `claude plugin install swift-lsp@claude-plugins-official`. |
| The project has no `xcode` MCP | Add `"xcode": { "command": "xcrun", "args": ["mcpbridge"] }` to `.claude/settings.json`. `npx start-vibing-stacks migrate --apply` writes the same entry for Grok, Kimi, and Cursor. There is no npm package. |
| Shipping, and `security find-identity -p codesigning` has no Developer ID Application | Create Developer ID Application in the Apple Developer account. A pkg also needs Developer ID Installer. Download the certificate and install it in the login keychain. Do not create the Apple account. Do not print a password. |
| Shipping, and `notarytool` has no saved profile | `xcrun notarytool store-credentials <profile> --apple-id <email> --team-id <TEAM>`. The user types the app-specific password at the prompt. It does not go into the repo or the chat. |
| The user asked to run on a simulator whose runtime is not installed | `xcodebuild -downloadPlatform iOS` or `xcodebuild -downloadPlatform macOS`, matching `xcodebuild -showsdks`. One platform. |

## Checklist

1. Toolchain. `xcode-select -p` and `xcrun swift --version` succeed. If they fail, follow "Install when missing".
2. One app target. Bundle id is reverse-DNS. The deployment target is the oldest macOS the user named. Scheme names come from `xcodebuild -list`, not from a guess.
3. Interface. SwiftUI owns windows, navigation, settings, and menus. AppKit owns documents, a table with a large row count, custom drawing, and the responder chain. Bridge with `NSViewRepresentable` and `NSHostingView`.
4. Entitlements match the capabilities the app uses. An App Store build is sandboxed. A direct download says, in the target, whether it is sandboxed.
5. Debug. `xcodebuild -scheme <scheme> -destination 'platform=macOS' -configuration Debug build`, then `open` the `.app` that exists.
6. Tests. `xcodebuild test` on that destination. A Swift package of pure logic uses `swift test`.
7. Release. `-configuration Release` with the Hardened Runtime turned on.
8. Sign the `.app` with **Developer ID Application**. `codesign --force --options runtime --timestamp --sign "Developer ID Application: <Name>"`.
9. Notarize when shipping. `xcrun notarytool submit <file> --wait --keychain-profile <profile>`, then `xcrun stapler staple <file>`.
10. DMG when the user asked for a disk image. The image contains the signed `.app` and a link to `/Applications`. Sign the DMG with Developer ID Application. Notarize the DMG. Staple it.
11. Pkg when the user asked for an installer. `pkgbuild`, then `productbuild --sign "Developer ID Installer: <Name>"`. Notarize the pkg. Developer ID Installer is a different certificate from Developer ID Application.
12. Check. `codesign --verify --deep --strict --verbose=2` on the `.app`. `spctl --assess --type execute` on the `.app`. `spctl --assess --type open --context context:primary-signature` on the DMG.
13. Mac App Store upload only when the user asked. Do not create a certificate. The identity is already in the login keychain. Do not print the Apple ID password.

## SwiftUI

`@main struct AppName: App` with a `WindowGroup`. Menus are `Commands`. Preferences are a `Settings` scene. State lives in `@Observable`, not in the view. An AppKit type the scene must own is `NSApplicationDelegateAdaptor`.

## AppKit & UIKit (Mac + iOS/iPadOS)

`NSWindow`, `NSViewController`, and `NSDocument` stay AppKit on macOS. SwiftUI inside that window is `NSHostingController` or `NSHostingView`. On shared iOS/iPadOS targets, use **UIKit** (`UIViewRepresentable`, `UIHostingController`, `UICollectionView` for massive lists) the same way AppKit is used on Mac. A document-based Mac app does not become a `WindowGroup`.

## Concurrency, Optimization & Security

- Use Swift 6 strict concurrency: `@Observable` + `@MainActor` for UI state, `ModelActor` / `DatabasePool` off main actor for persistence and AI/Metal dispatches.
- Profile hangs, memory, and GPU frames with Instruments (`xctrace`) and `os_signpost` before micro-optimizing.
- Keep secrets/tokens in **Keychain** (never `UserDefaults` / `@AppStorage`), avoid `/bin/sh -c` with interpolated input in `Process()`, keep ATS on, and run `audit-xcode-security-settings` before any Release build.

## What a download is

A DMG is a volume. The user drags the app. It is not an installer.

A pkg is the installer. It is signed with Developer ID Installer.

Gatekeeper rejects a downloaded app that is not notarized. Sign the app before it goes into the DMG. Sign and notarize the DMG after. Staple the ticket so the app opens with no network.

## See also

- `macos-ui-hig` — SwiftUI 6+ / Liquid Glass, AppKit bridging, keyboard Commands, VoiceOver, and Xcode Preview/XCUITest verification
- `swift-macos` — the local build and `open` commands
- `apple-metal` — GPU and CPU on Mac and iPhone
- `apple-persistence` — SwiftData, Core Data, and CloudKit
- `grdb-sqlite` — SQLite when the model is SQL
- `apple-ai` — Foundation Models and Core ML
