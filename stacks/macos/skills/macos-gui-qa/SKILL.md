---
name: macos-gui-qa
version: 1.0.0
description: >
  Optional live macOS GUI and Accessibility (AX) verification using Peekaboo
  CLI/MCP — PID and window-ID targeting, background AX tree inspection,
  annotated element captures, MenuBarExtra and AppKit dialog testing, and TCC
  permission diagnostics. Complements xcodebuild + XCUITest; macOS-only.
---

# Live macOS GUI & Accessibility QA (Peekaboo)

## Critical Rules (Top — Post-Compact Safe)

1. **Complements — never replaces — `XCUITest` and `xcodebuild test`:** use Peekaboo for rapid interactive visual/AX verification of built local `.app` binaries, `MenuBarExtra` popovers, sheets, and multi-window layouts; commit durable assertions as `XCUITest` / Swift Testing cases.
2. **Target strictly by PID or window ID:** never send blind global clicks or keystrokes to whatever app happens to be frontmost — always scope commands to the locally built app's PID or window ID.
3. **Inspect the AX tree before clicking:** verify `accessibilityIdentifier`, labels, roles, and enabled states via the Accessibility tree rather than fragile screen-pixel coordinates.
4. **Stay strictly local:** only drive the project's own locally built macOS app — never automate third-party sites or external user applications.

## 1. TCC Permission Diagnostics (First Check)

Live macOS AX/screenshot inspection requires two macOS Privacy & Security (TCC) grants for the host terminal/agent process:
- **Accessibility** (inspecting AX hierarchy and invoking controls)
- **Screen Recording** (capturing annotated window images)

Check status up front (`peekaboo permissions` or `tccutil` diagnostics); if either permission is missing, report the exact TCC grant needed instead of retrying blind clicks.

## 2. Verification Loop

```bash
# 1. Build and launch the local macOS app via project script
node scripts/macos-dev.mjs build
node scripts/macos-dev.mjs run

# 2. Discover target app PID & windows
peekaboo list apps --json
peekaboo list windows --app MyApp --json

# 3. Capture annotated UI + AX element map (stable element refs)
peekaboo see --app MyApp --annotate --json

# 4. Exercise controls via element refs / AX roles (including MenuBarExtra & Settings)
peekaboo click --on <ELEMENT_ID> --app MyApp
peekaboo type "Search query" --app MyApp

# 5. Re-capture and confirm visual + AX state (VoiceOver labels, focus ring, Liquid Glass contrast)
peekaboo see --app MyApp --json
```

## 3. macOS-Specific Surfaces to Verify

- **`MenuBarExtra` / `LSUIElement` apps:** verify menu-bar icon click opens the popover, keyboard navigation (`Tab`, `Esc`) works, and Sparkle/Settings windows surface cleanly above other windows.
- **Native `Settings` scene & `Commands`:** verify `⌘,` opens Settings, menu bar items reflect current selection state, and disabled commands expose accurate AX states.
- **VoiceOver & Dynamic Layout:** verify every icon-only toolbar button has an `accessibilityLabel` (no raw SF Symbol names read aloud) and resizing the `NavigationSplitView` down to minimum width causes zero clipped controls.

## See Also

- `macos-app` — `node scripts/macos-dev.mjs`, `xcodebuild`, Xcode Previews (`xcrun mcpbridge`), and `XCUITest`
- `macos-ui-hig` — SwiftUI 6+, Liquid Glass, `NavigationSplitView`, AppKit bridging, and VoiceOver guidelines
- `apple-profiling` — `xcrun xctrace` profiling when GUI inspection reveals hitches or high memory
