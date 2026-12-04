# {{PROJECT_NAME}}

## Recent Changes

<!-- APPEND-ONLY LIFO. Each Claude instance PREPENDS a new `### YYYY-MM-DD · branch · vX.Y.Z` heading
     + 1-4 lines below it. Drop only the OLDEST entry when count > 10. NEVER edit a peer's entry. -->

### {{DATE}} · main · v0.1.0
Native macOS app. SwiftUI and AppKit. Metal and on-device AI when the feature needs them.

## 30 Seconds Overview

{{PROJECT_NAME}} is a native Mac app. Screens are SwiftUI. AppKit covers documents, large tables, custom drawing, and the responder chain. A download is a signed and notarized DMG, or a pkg when the user asked for an installer.

## Stack

| Piece | Where it lives |
|---|---|
| Interface | SwiftUI + AppKit (Mac) + UIKit (iOS/iPadOS), bridged via `NSViewRepresentable` / `UIViewRepresentable` |
| Build | `xcodebuild`, scheme from `xcodebuild -list` |
| GPU and CPU | Metal 4 (`MTLTensor` / `MTL4MachineLearningCommandEncoder`), Metal 3, and Accelerate (`apple-metal`) |
| Store & Vectors | SwiftData / Core Data / GRDB + on-device hybrid search (`sqlite-vec` `vec0` + FTS5) |
| On-device AI | Apple Foundation Models, MLX Swift (`MLXFoundationModels`), or Core ML (`apple-ai`) |
| Security | Keychain for secrets (never `UserDefaults`), parameterized GRDB SQL, ATS on, `audit-xcode-security-settings` |
| Ship | Developer ID, notarization, DMG or pkg (`macos-app`) |
| MCP | `xcrun mcpbridge` only. Apple's skills stay in the Xcode plugin |

## Checklist

Follow skill `macos-app` in order. Debug and test come before a Release build. Sign the `.app`, then the DMG or the pkg, then notarize, then staple. Do not install Xcode, and do not notarize, unless the user asked.

## Forbidden

| Action | Why |
|---|---|
| Install Xcode unprompted | The toolchain is already on the machine, or the user installs it |
| Drop AppKit or SwiftUI | Both are the interface |
| A shader for a model Core ML can run | Core ML places it on the Neural Engine |
| Notarize or build a DMG without being asked | Shipping is a separate step |
| Print an Apple ID password or create a certificate | The identity is in the keychain |
