---
name: ios-ui-hig
version: 1.1.0
description: >-
  Native iOS (iPhone & iPad) HIG design craft for SwiftUI 6+ and UIKit:
  two-layer iOS 26 Liquid Glass (.glassEffect, GlassEffectContainer, modifier
  order, fallbacks), concentric geometry, TabView, NavigationStack with typed
  NavigationPath, sheets and presentationDetents, Safe Area & Dynamic Island,
  semantic system colors, Dynamic Type, haptics (.sensoryFeedback), safe
  UIViewRepresentable bridging, VoiceOver, and verification on iPhone Simulator,
  Xcode Previews, and XCUITest. Use when designing or editing native iOS UI.
---

# iOS Native UI & Apple HIG Patterns (SwiftUI + UIKit — iPhone & iPad)

**ALWAYS invoke when designing or editing SwiftUI views, navigation, sheets, themes, Dark Mode, haptics, accessibility, or UIKit bridges on the `ios` stack.**

## 1. Core Navigation & Layout Structure (iPhone First)

| Pattern | Use | Avoid |
|---|---|---|
| Top-level sections (2–5 destinations) | `TabView` with semantic `Tab("...", systemImage: "...")` (floating Liquid Glass tab bar on iOS 26, `.tabBarMinimizeBehavior(.onScrollDown)` when reading) | Custom fake bottom bars that fight the Home Indicator |
| Drill-down flows | `NavigationStack(path: $router.path)` + `.navigationDestination(for: Route.self)` | Nested `NavigationStack` inside another `NavigationStack` |
| Short tasks, filters, forms, quick previews | `.sheet(item:)` with `.presentationDetents([.medium, .large])` and `.presentationDragIndicator(.visible)` | Full-screen modal for a 2-field confirmation |
| Focused immersive flows (onboarding, scanner, auth) | `.fullScreenCover(item:)` with explicit cancel/back path | Trapping the user with no dismissal affordance |
| Search | `.searchable(text: $query)` attached to `NavigationStack` / list container | Hand-rolled text boxes above the nav bar |

```swift
enum AppRoute: Hashable {
    case itemDetail(id: String)
    case securitySettings
}

struct RootTabView: View {
    @State private var selectedTab = 0
    @State private var homePath = NavigationPath()

    var body: some View {
        TabView(selection: $selectedTab) {
            Tab("Home", systemImage: "house", value: 0) {
                NavigationStack(path: $homePath) {
                    HomeView(path: $homePath)
                        .navigationTitle("Home")
                        .navigationDestination(for: AppRoute.self) { route in
                            switch route {
                            case .itemDetail(let id): ItemDetailView(id: id)
                            case .securitySettings: SecuritySettingsView()
                            }
                        }
                }
            }
            Tab("Account", systemImage: "person.crop.circle", value: 1) {
                NavigationStack { AccountView().navigationTitle("Account") }
            }
        }
    }
}
```

## 2. Two-Layer iOS 26 Liquid Glass, Craft & Semantic Theme Tokens

- **Two-layer Liquid Glass hierarchy (Content vs Functional Chrome):**
  - Keep primary content (lists, feeds, reading surfaces, forms) on calm native system backgrounds — **never** apply Liquid Glass to every row or stack translucent glass on top of glass.
  - Let system `TabView`, navigation bars, toolbars, search, sheets, and popovers adopt Liquid Glass automatically (remove custom backgrounds/scrims that break scroll-edge effects).
  - For genuinely custom floating controls: apply layout, padding, and shape modifiers **before** `.glassEffect(...)`; group adjacent glass elements inside one `GlassEffectContainer` (so refraction and `glassEffectID` morphs stay coherent); mark `.interactive()` only when the control accepts touch; gate with `#available(iOS 26, *)` and provide a clean `.regularMaterial` fallback for earlier OS versions.
- **iOS craft & anti-AI-slop:**
  - **Concentric geometry:** nest inner corner radii cleanly (`innerRadius = max(0, outerRadius - padding)`) and keep one deliberate shape rhythm instead of arbitrary mixed radii.
  - **Zero "card soup" or decorative clutter:** prefer grouped inset lists, clean dividers, and whitespace over nested bordered cards; avoid `ALL CAPS` eyebrow kickers, non-interactive decorative pills over photos/rows, and button walls (1 clear primary CTA per screen/sheet).
  - **Numbers & SF Symbols:** apply `.monospacedDigit()` (`tabular-nums`) to live counters, prices, and timers; match SF Symbol weight/scale to adjacent text.
- **Safe Area & Dynamic Island:** let scrollable content extend edge-to-edge while keeping interactive controls and headers inside safe areas (`.safeAreaInset(edge: .bottom)` for sticky primary CTAs above the Home Indicator). Never hardcode status-bar or notch pixel heights.
- **Colors & Dark Mode:** define brand tokens in Asset Catalog color sets (Light, Dark, High Contrast) and pair with semantic UIKit/SwiftUI backgrounds (`Color(.systemBackground)`, `Color(.secondarySystemBackground)`, `Color.primary`, `Color.secondary`). Never hardcode light-only hex backgrounds or default to generic purple/neon gradients.
- **Typography & Dynamic Type:** prefer built-in text styles (`.title2`, `.headline`, `.body`, `.subheadline`, `.footnote`) or custom font families registered with `Font.custom(..., size:, relativeTo:)` + `@ScaledMetric` so text scales smoothly at Accessibility sizes without clipping.
- **Touch targets & Haptics:** keep every tappable control at least **44×44 pt** (`.contentShape(Rectangle())` when icon-only) and attach purposeful tactile feedback via `.sensoryFeedback(.impact(flexibility: .soft), trigger: ...)` or `.sensoryFeedback(.success, trigger: ...)` (only on meaningful confirmations/state changes).
- Read `.claude/skills/design-system/SKILL.md` first (mirrored to `.agents/skills/`, `.grok/skills/`, `.kimi-code/skills/`) for project-specific brand tokens and layout decisions.

## 3. Safe SwiftUI ↔ UIKit Bridging

```swift
struct NativeCameraBridge: UIViewControllerRepresentable {
    var onCodeScanned: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onCodeScanned: onCodeScanned) }

    func makeUIViewController(context: Context) -> ScannerViewController {
        let vc = ScannerViewController()
        vc.delegate = context.coordinator
        return vc
    }

    func updateUIViewController(_ uiViewController: ScannerViewController, context: Context) {
        context.coordinator.onCodeScanned = onCodeScanned
    }

    final class Coordinator: NSObject, ScannerDelegate {
        var onCodeScanned: (String) -> Void
        init(onCodeScanned: @escaping (String) -> Void) { self.onCodeScanned = onCodeScanned }
        func didScan(_ value: String) { onCodeScanned(value) }
    }
}
```

- Never mutate `@Observable` state synchronously inside `updateUIViewController` / `updateUIView`.
- Use `[weak self]` in delegates and closures to avoid retain cycles.
- Keep UI updates on `@MainActor`; dispatch network/crypto/DB work off the main thread.

## 4. Accessibility (VoiceOver, Reduce Motion, Contrast)

- Label icon-only buttons with `.accessibilityLabel("...")` and group compound rows with `.accessibilityElement(children: .combine)`.
- Respect `@Environment(\.accessibilityReduceMotion)` (replace spring/zoom transitions with cross-fades) and `@Environment(\.dynamicTypeSize)` (switch dense horizontal rows to vertical stacks at `.accessibility1+`).

## 5. Visual & Functional Verification Routine

Before marking any iOS UI task done:
1. Build and run unit/UI tests on iPhone Simulator: `node scripts/ios-dev.mjs test`.
2. Render SwiftUI `#Preview`s via `xcrun mcpbridge` (when available) or boot and launch on iPhone Simulator (`node scripts/ios-dev.mjs run`) to inspect Light Mode, Dark Mode, Dynamic Type (`xcrun simctl ui booted content_size extra-extra-extra-large`), and smaller vs Pro iPhone screen sizes.
3. Add or update `XCUITest` flows for critical user journeys (login, tabs, sheets, error states).

## Forbidden

| Action | Why |
|---|---|
| Loading Playwright or web CSS/Tailwind/Preline rules on `ios` | Native iOS verifies via Simulator, Xcode Previews, and `XCUITest` |
| Hardcoding notch/Dynamic Island pixel offsets | Breaks across iPhone SE, standard, Pro Max, and iPad |
| Putting heavy crypto, DB, or network calls on `@MainActor` | Drops frames / triggers watchdog hangs |
| Ignoring Dark Mode or Dynamic Type scaling | Fails HIG and App Review accessibility expectations |

## See Also

- `ios-app` — Xcode MCP, APNs, Privacy Manifest, TestFlight
- `ios-security-attest` — App Attest, Secure Enclave, Keychain, URLSession auth
- `swift-ios` — `ios-dev.mjs` and `xcrun simctl` commands
- `apple-testing` — Swift Testing and `XCUITest`
