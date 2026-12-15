---
name: android-ui-compose
version: 1.1.0
description: >-
  Build and verify native Jetpack Compose + Material 3 Expressive screens:
  tonal surface hierarchy, spring MotionScheme (spatial vs effects), shape
  morphing, type-safe Navigation 3 / Compose routes, adaptive bars and rails,
  edge-to-edge insets, accessible themes, TalkBack semantics, previews, and
  emulator screenshots.
---

# Jetpack Compose & Material 3

Keep route-level state separate from screen content. Collect `StateFlow` with `collectAsStateWithLifecycle()` at the route. Pass immutable state and event callbacks to a stateless composable so previews and tests need neither DI nor a `NavController`.

## 1. Navigation & Window Size

Use Kotlin serialization with Navigation Compose type-safe routes. Pass stable IDs, not entities or credentials. Resolve the entity through the destination's repository.

```kotlin
@Serializable data object Inbox
@Serializable data class Message(val id: Long)

@Composable
fun MailHost(nav: NavHostController) {
    NavHost(navController = nav, startDestination = Inbox) {
        composable<Inbox> {
            InboxRoute(onOpen = { id -> nav.navigate(Message(id)) })
        }
        composable<Message> { entry ->
            MessageRoute(id = entry.toRoute<Message>().id)
        }
    }
}
```

- Use `Scaffold` with a `NavigationBar` on compact windows and a `NavigationRail` on wider windows. Derive selection from the back stack. Preserve the destination across resize and rotation.
- Use `ModalBottomSheet` for contextual actions. Handle Back and dismiss consistently; remove the sheet from composition once hidden.
- Call `enableEdgeToEdge()` before `setContent`. Apply `Scaffold`'s `innerPadding` once and consume it with `consumeWindowInsets(innerPadding)`. Use `WindowInsets` for cutouts and `imePadding()` for keyboard overlap; avoid double system-bar padding.

## 2. Material 3 Expressive Craft, Theme & Accessibility

- **Tonal surface hierarchy (zero nested card cages):** separate visual planes using Material 3 surface container roles (`surfaceContainerLowest` → `surfaceContainerHigh`) and spacing instead of stacking heavy drop shadows or bordered cards inside cards.
- **Expressive typography, shapes & color:** define Light, Dark, and High Contrast tokens in `MaterialTheme` (supporting Dynamic Color on API 31+ with an explicit domain-grounded fallback — avoid generic purple/neon gradients). Pair bold Display/Headline scale with calm Body text, set `fontFeatureSettings = "tnum"` on numeric values/counters, and use purposeful M3 shape hierarchy (including shape morphing on selected toggles/FAB menus) rather than one uniform radius everywhere.
- **Spring-based motion (`MotionScheme`) & predictive back:** separate **spatial** springs (position/size transitions, subtle organic overshoot) from **effects** springs (color/opacity, zero overshoot); support Android predictive back gestures cleanly and honor reduced motion.
- **Native Android anti-AI-slop:** never import iOS UI conventions (no iOS-style top-left back chevrons or fake iOS segmented tab bars), skip `ALL CAPS` eyebrow kickers and decorative non-interactive chips over cards/images, and keep one clear primary action (`ButtonGroup` / `FloatingToolbar` / `FAB`) per screen.
- **Accessibility:** use `sp`, flexible text containers, and at least 48 dp touch targets. Supply localized labels for actionable icons and `null` descriptions for decorative images. Expose roles, selection, state, and headings through Compose Semantics; check TalkBack focus order, announcements, and focus return after dismissal. Never rely on color alone.

## 3. Visual Verification

1. Exercise loading, content, error, and empty states with `@Preview` on phone and tablet (`@PreviewScreenSizes`, `@PreviewFontScale`, or explicit `fontScale = 2f`). Include dark mode and long strings.
2. Use `createComposeRule()` to verify visible labels, actions, and state changes (`android-testing`).
3. Run on Android Emulator. Check gesture navigation, keyboard, rotation, and large text. Capture a synthetic screen with `adb exec-out screencap -p > screen.png` and inspect clipping, contrast, and spacing. Previews do not exercise system UI.
