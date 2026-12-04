---
name: macos-native
version: 1.6.0
description: Apple native stack (Mac & iPhone). SwiftUI + AppKit (Mac) + UIKit
  (iOS/iPadOS). Stores: SwiftData, Core Data, or GRDB + sqlite-vec (hybrid FTS5
  + vec0). Metal 4/3 + Accelerate. On-device AI: Foundation Models, MLX Swift,
  Core ML. A DMG or a pkg is only when the user asked to ship.
---

# Native macOS & Apple Platforms

SwiftUI, AppKit (Mac), and UIKit (iOS/iPadOS) all stay. A screen is SwiftUI. A control SwiftUI does not own is AppKit on Mac or UIKit on iPhone/iPad.

- The process, the signature, the DMG, and the pkg are skill `macos-app`.
- Native macOS UI, HIG, Liquid Glass (`.glassEffect()`), SwiftUI ↔ AppKit bridging, keyboard `Commands`, semantic colors, VoiceOver, and Xcode Preview / `XCUITest` verification are skill `macos-ui-hig`.
- SwiftUI guidance, Instruments, and the security audit are the skills Xcode already exported. The path is `xcrun agent plugin path --plugin-format claude`. Read them there. Do not copy them into the repo.
- The only MCP is `xcrun mcpbridge`. Playwright, Figma, and Context7 do not load on this stack. The app's own store is not an MCP server.
- A new SwiftUI store is SwiftData, skill `apple-persistence`. Core Data is that family when the file already exists or the OS is older than macOS 14 or iOS 17. SQL you migrate is GRDB, skill `grdb-sqlite`. Nearest neighbors + hybrid FTS5 search on the device are `sqlite-vec` in that SQLite file, skill `sqlite-vec`. pgvector stays on a Postgres server. CloudKit syncs the SwiftData or Core Data store. It does not sync a `vec0` table.
- The local build and `open` are skill `swift-macos`.
- GPU and CPU on the Mac and on the iPhone are skill `apple-metal` (Metal 4 `MTLTensor`/`MTL4MachineLearningCommandEncoder`, Metal 3, Accelerate). One shader. The view bridge (`NSViewRepresentable` / `UIViewRepresentable`) is the split.
- On-device AI is skill `apple-ai` (Apple Foundation Models, MLX Swift / `MLXFoundationModels` for local quantized open-weights LLMs & embeddings, and Core ML on the Neural Engine).
- Secrets and tokens live in Apple Keychain (never `UserDefaults` / `@AppStorage`); GRDB SQL uses bindings only (`arguments: [...]`).

When a step needs a piece and it is missing, install that piece. The commands are in `macos-app`, section "Install when missing". A full Xcode download starts only after the user agrees. Command Line Tools, the plugin link, SourceKit, the `mcpbridge` entry, a notarization profile, and one simulator runtime install as soon as the step needs them.
