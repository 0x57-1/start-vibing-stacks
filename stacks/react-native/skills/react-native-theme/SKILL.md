---
name: react-native-theme
version: 1.3.0
description: >-
  Native styling, mobile design craft (anti-AI-slop), theme tokens, layout,
  animation, and visual verification for Expo / React Native: StyleSheet or
  existing NativeWind v4 / Uniwind tokens, useColorScheme() dark/light parity,
  Android Edge-to-Edge + SafeArea, Dynamic Type (maxFontSizeMultiplier),
  Reanimated 4 + Gesture Handler worklets, FlashList v2, @expo/ui native
  controls, and Maestro + RNTL visual verification. Not web HTML/Preline.
---

# React Native Theme, Motion & Visual Verification (2026)

Project `.claude/skills/design-system/SKILL.md` (mirrored to `.agents/skills/design-system/SKILL.md`)
is the single source of truth for **design decisions** (color, type, spacing, roles).
**Implement** them with native primitives — never web HTML or Preline recipes.

## Tokens & Dark / Light Parity

Centralize tokens in one typed module (`lib/theme.ts`):

```ts
import { useColorScheme } from 'react-native';

export const palettes = {
  light: {
    bg: '#F8FAFC',
    surface: '#FFFFFF',
    fg: '#0F172A',
    muted: '#475569',
    border: '#E2E8F0',
    accent: '#2563EB',
    danger: '#DC2626',
  },
  dark: {
    bg: '#0B0F14',
    surface: '#111827',
    fg: '#F4F6F8',
    muted: '#94A3B8',
    border: '#1F2937',
    accent: '#3D8BFF',
    danger: '#F87171',
  },
} as const;

export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16, full: 9999 } as const;

export function useTheme() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { scheme, colors: palettes[scheme], space, radius };
}
```

- **StyleSheet vs NativeWind v4 / Uniwind:** use `StyleSheet.create` by default; use NativeWind v4 or Uniwind **only if** the repo already ships it in `package.json`. Do not add a second styling engine mid-task.
- Parents pass **semantic role** (`variant="primary" | "ghost" | "danger"`, `size="sm" | "md"`), never raw hex colors or ad-hoc margin props.

## Safe Area, Android Edge-to-Edge & Dynamic Type

- Wrap root in `<SafeAreaProvider>` (`react-native-safe-area-context`) and use `useSafeAreaInsets()` or `<SafeAreaView edges={['top', 'bottom']}>` so Android 15/16 Edge-to-Edge system bars and iOS notches/home indicators never clip content.
- Keep `KeyboardAvoidingView` (or `react-native-keyboard-controller`) around every form screen.
- Respect **Dynamic Type**: avoid fixed heights on text containers, allow wrapping, and cap only extreme headings/badges with `maxFontSizeMultiplier={1.5}` when layout would otherwise break.
- Minimum touch target: **44×44 pt** (`hitSlop` when the visible icon is smaller).

## Lists, Motion & Native Controls

| Need | Pick |
|---|---|
| Long feeds / grids | **`@shopify/flash-list`** (FlashList v2) or tuned `FlatList` with stable `keyExtractor` |
| Smooth 60/120fps animations & gestures | **`react-native-reanimated`** (Reanimated 4 worklets on UI thread) + **`react-native-gesture-handler`** |
| Platform-native iOS/Android controls | **`@expo/ui`** (SwiftUI / Jetpack Compose primitives — see `expo-official` → `upstream/expo-ui`) |

## Mobile Design Craft (Anti-AI-Slop)

- **Native phone ergonomics, not a shrunk web page:** avoid stacking bordered cards inside cards for every section — prefer clean full-width list rows with `StyleSheet.hairlineWidth` dividers, tonal surface hierarchy, and generous touch breathing room (`>= 44×44 pt`).
- **Focused color & typography budget:** derive the palette from the real brand/domain (avoid generic dark-slate + purple/cyan neon glow), keep `<= 2` font families, use `fontVariant: ['tabular-nums']` on prices/timers/counts, and avoid `ALL CAPS` eyebrow kickers or decorative non-interactive pills over list rows and images.
- **Clear screen hierarchy & platform feel:** keep one unmistakable primary CTA per screen or bottom sheet, respect iOS vs Android native navigation/header conventions (or use `@expo/ui`), and trigger `expo-haptics` only on meaningful confirmations rather than every scroll or minor tap.

## Mobile Visual & Functional Verification Routine

Before marking any mobile UI task done:
1. Run static + unit checks:
   ```bash
   npx tsc --noEmit
   npm test            # Jest + React Native Testing Library
   npx expo export     # catches broken imports / Metro bundle errors offline
   ```
2. Run **Maestro E2E** (when `.maestro/` flows exist or for critical user journeys) on iOS Simulator / Android Emulator, or inspect via `expo-device`:
   - Verify 375pt compact width (no clipped labels or horizontal overflow)
   - Toggle Light / Dark mode and check contrast
   - Open keyboard on form screens to verify inputs stay visible

## Forbidden

| Action | Why |
|---|---|
| Preline / shadcn web JSX (`div`, `className` HTML) | Web markup — crashes or breaks native ergonomics |
| `react-theme-parity` CSS pipeline | Web-only workflow |
| Inline hex strings scattered across screens | Token drift + broken Dark Mode |
| Heavy JS-thread animations (`Animated` without `useNativeDriver`) | Drops frames on mid-range Android |
| `ScrollView` wrapping 100+ dynamic rows | Memory spikes — use FlashList / FlatList |

## See Also

- `design-system` — project-specific visual decisions
- `react-native-patterns` — lists, SafeArea, on-device SQLite/AI
- `react-native-a11y` — accessibilityRole, labels, 44pt targets
- `expo-testing` + `expo-device` — RNTL + simulator verification
