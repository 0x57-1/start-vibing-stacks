---
name: macos-ui-hig
version: 1.0.0
description: >-
  Native macOS and Apple HIG UI patterns for SwiftUI 6+ and AppKit/UIKit:
  Liquid Glass (.glassEffect), NavigationSplitView, Inspector, Settings scene,
  MenuBarExtra, SwiftUI-AppKit bridging (NSViewRepresentable/NSHostingView
  without retain cycles), standard macOS keyboard Commands, semantic system
  colors, VoiceOver, @FocusState, and visual verification via Xcode Previews
  (xcrun mcpbridge) and XCUITest. Use when designing or editing macOS/Apple UI.
---

# macOS & Apple Native UI / HIG Patterns (SwiftUI + AppKit — 2026)

**ALWAYS invoke when designing screens, windows, toolbars, menus, dark mode,
keyboard navigation, or SwiftUI ↔ AppKit bridges on the `macos` stack.**

## Core Architecture Split (Never Force One Toolkit Everywhere)

| Surface | Primary Toolkit | Why |
|---|---|---|
| Windows, navigation, forms, settings, inspectors, popovers | **SwiftUI** (`WindowGroup`, `NavigationSplitView`, `Settings`, `MenuBarExtra`, `.inspector`) | Declarative state with `@Observable`, automatic HIG layout & Dynamic Type |
| Massive tables (>10k rows), custom text editors, `NSDocument`, complex drag/responder chain, custom `NSWindow` chrome | **AppKit** (`NSTableView`, `NSTextView`, `NSDocument`, `NSWindowController`) | Mature desktop performance and full responder-chain fidelity |
| GPU canvas / shaders | **Metal** wrapped via `NSViewRepresentable` (`MTKView`) | See `apple-metal` |

## macOS HIG & Liquid Glass (macOS 26+)

- Prefer standard window chrome: `NavigationSplitView` (sidebar + detail + optional `.inspector(isPresented:)`), `.toolbar` with semantic placements (`.navigation`, `.primaryAction`, `.automatic`), and `.searchable`.
- **Liquid Glass:** apply `.glassEffect()` and `GlassEffectContainer` selectively to floating controls, toolbars, and transient overlays — **never** stack glass layers over dense data tables or reading surfaces where contrast degrades.
- Always ship a proper **`Settings` scene** (`⌘,`) instead of stuffing preferences into a modal sheet.
- Support **multi-window** cleanly unless the app is intentionally single-window (`Window("Main", id: "main")`).
- Respect system window restoration, minimum window sizes (`.frame(minWidth:minHeight:)`), and split-view column limits (`.navigationSplitViewColumnWidth(min:ideal:max:)`).

## Standard macOS Keyboard Commands & Focus

Every Mac app must feel native to keyboard-first users:

```swift
@main
struct WorkspaceApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
        .commands {
            CommandGroup(after: .newItem) {
                Button("New Item") { /* action */ }
                    .keyboardShortcut("n", modifiers: .command)
            }
            SidebarCommands()
            ToolbarCommands()
        }

        Settings {
            PreferencesView()
        }
    }
}
```

- Preserve standard macOS shortcuts (`⌘,` Settings, `⌘N` New, `⌘W` Close Window, `⌘F` Find, `⌘Z`/`⇧⌘Z` Undo/Redo, `Esc` dismiss).
- Use `@FocusState` and `.focusable()` so every interactive control is reachable via Full Keyboard Access (`Tab` / arrow keys).

## Safe SwiftUI ↔ AppKit Bridging

```swift
struct NativeListBridge: NSViewRepresentable {
    var items: [RowItem]
    var onSelect: (RowItem.ID) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onSelect: onSelect) }

    func makeNSView(context: Context) -> NSScrollView {
        // Configure NSTableView once; bind delegate/dataSource to context.coordinator
        ...
    }

    func updateNSView(_ nsView: NSScrollView, context: Context) {
        // Diff-update only when data changed — avoid full reloadData() on every SwiftUI tick
        context.coordinator.onSelect = onSelect
    }

    final class Coordinator: NSObject {
        var onSelect: (RowItem.ID) -> Void
        init(onSelect: @escaping (RowItem.ID) -> Void) { self.onSelect = onSelect }
    }
}
```

- Never mutate SwiftUI `@Observable` state synchronously inside `updateNSView` (causes layout feedback loops).
- Guard delegates/closures with `[weak self]` to prevent `NSWindow` / `NSViewController` retain cycles.
- Keep UI state on `@MainActor`; dispatch heavy I/O, GRDB writes, Metal, or MLX inference off the main actor.

## Semantic Tokens, Light/Dark Mode & Accessibility

- Use semantic system colors (`Color.primary`, `Color.secondary`, `Color(nsColor: .windowBackgroundColor)`, `Color(nsColor: .controlBackgroundColor)`, `.tint(.accentColor)`) or Asset Catalog color sets with explicit Light, Dark, and High Contrast appearances — **never** hardcode raw light-only hex values.
- Support **VoiceOver** (`.accessibilityLabel`, `.accessibilityHint`, `.accessibilityElement(children: .combine)`), **Dynamic Type** (avoid fixed heights that clip scaled text), and **`@Environment(\.accessibilityReduceMotion)`** (simplify transitions when enabled).
- Document app-specific visual tokens and component choices in `.claude/skills/design-system/SKILL.md` (and `.agents/skills/design-system/SKILL.md`).

## Visual & Functional Verification Routine

Before marking any macOS UI task done:
1. Build debug target with `xcodebuild -scheme <scheme> -destination 'platform=macOS' build` (or via Xcode MCP `xcrun mcpbridge`).
2. Render SwiftUI Previews via `xcrun mcpbridge` (when available) or `open` the built `.app` to inspect Light Mode, Dark Mode, window resizing, and sidebar collapse.
3. Run unit + UI tests: `xcodebuild test -scheme <scheme> -destination 'platform=macOS'` (including `XCUITest` for critical flows and keyboard shortcuts).
4. Read Xcode's bundled Apple skills at `$(xcrun agent plugin path --plugin-format claude)` (`swiftui-specialist`, `accessibility-*`, `xctrace`) when tuning complex SwiftUI or diagnosing hitches.

## Forbidden

| Action | Why |
|---|---|
| Porting web CSS/Tailwind/Preline idioms into SwiftUI | Produces non-native Mac UX |
| Hardcoding raw hex backgrounds instead of semantic colors | Breaks Dark Mode & Increased Contrast |
| Running DB/network/AI work on `@MainActor` | Triggers spinning beachball (hangs) |
| Overriding standard `⌘W`/`⌘Q`/`⌘,` shortcuts | Violates macOS HIG muscle memory |
| Loading Playwright/web verification tools on `macos` | Use `xcodebuild`, `xcrun mcpbridge` previews, and `XCUITest` |

## See Also

- `macos-app` — Xcode toolchain, MCP `xcrun mcpbridge`, signing, notarization, DMG/pkg
- `swift-macos` — local build/run/test commands
- `apple-testing` — Swift Testing, XCTest, XCUITest
- `apple-security` — Keychain, sandbox, entitlements, ATS
