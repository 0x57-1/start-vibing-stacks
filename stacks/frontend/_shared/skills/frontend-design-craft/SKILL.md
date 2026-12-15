---
name: frontend-design-craft
version: 1.0.0
description: >-
  Intentional, anti-AI-slop web design craft for websites, landing pages,
  dashboards, and web apps across React, Next.js, Vue/Nuxt, Svelte, Angular,
  and server-rendered HTML. Covers Brand vs Product mode, DESIGN.md /
  design-system alignment, tailored color palettes beyond generic defaults,
  strict typography discipline, non-template hero composition, art-directed
  imagery, calibrated motion, and pre-delivery visual critique.
---

# Frontend Design Craft (Web — Anti-AI-Slop)

Strong web design commits to an unmistakable visual point of view, matches the
opening screen to the page's true purpose, and lets **typography, proportion,
color, imagery, and motion** carry the experience rather than decorative UI
chrome. Always read `.claude/skills/design-system/SKILL.md` and any repo
`DESIGN.md` first — respect established brand tokens in existing codebases, and
record new design decisions there when starting fresh or redesigning.

## 1. Choose the Right Mode First: Brand vs Product

A landing page and an operational app obey different rules — never collapse them
into one template:

| Mode | Examples | Opening Viewport | Density & Motion |
|---|---|---|---|
| **Brand / Editorial** | Landing pages, storefronts, portfolios, events, long-form stories | Bold full-bleed or monumental hero bleeding cleanly to `y = 0` behind a borderless header | Generous negative space, expressive display scale, cohesive scroll moments |
| **Product / Utility** | Dashboards, SaaS consoles, docs, directories, news feeds, search tools, CVs | **Zero marketing hero banner** — open directly into live workspace, controls, masthead + grid, or data | Calm surfaces, crisp grid tension, native immediate scroll, high scan speed |

## 2. Tailored Visual Direction & Color Discipline

- **Derive palette from the real subject, not category reflexes:** honor
  explicit style requests wholeheartedly; otherwise pull palette, contrast, and
  material mood from the subject's real domain and audience.
- **Break default AI palettes:** avoid reflexive warm beige/cream + terracotta
  or dark slate + generic purple/cyan neon glow unless the brand explicitly
  demands it. Explore rich chromatic color-blocking, deep ink/forest/roast
  darks, cool architectural stone/silver, sunlit pastels, or crisp gallery
  light.
- **Token hygiene:** define clean semantic CSS variables or Tailwind `@theme`
  tokens (OKLCH or calibrated hex) for page background, secondary surface,
  primary text, muted text (`>= 4.5:1` WCAG AA contrast), and **one deliberate
  accent**. Reserve extra colors for genuine semantic status.
- **Header & navigation:** keep desktop nav on a single compact line with the
  brand wordmark noticeably stronger than menu links. When fixed on scroll, give
  it clean surface separation once scrolled so content never collides behind nav
  text.

## 3. Strict Typography Discipline

- **At most 2 font families** across the project (1 versatile sans across
  weights, or a purposeful 2-font pairing — never reach automatically for a
  generic display serif + Inter/Roboto/Space Grotesk). Load cleanly via
  `next/font`, `@font-face`, or `<link rel="preconnect">`.
- **No 3rd monospace font** for prices, timers, KPIs, or counts — use
  `font-variant-numeric: tabular-nums` on the body font (reserve monospace for
  actual code, terminals, or technical docs).
- **At most 3 body font sizes** below the hero (`--text-heading`, `--text-body`,
  `--text-sm`; allow a 4th compact step only on explicitly requested dense
  dashboards/tables). Differentiate subheadings, buttons, and labels via
  **weight, family, and color** rather than inventing intermediate `20–24px`
  steps. Above-the-fold hero `<h1>` and navbar brand wordmark are exempt from
  this 3-size cap.
- **Readable rhythm:** zero `< 13px` (`0.8125rem`) text above the fold; keep
  consecutive body paragraphs and bullet lists at one consistent body size (no
  oversized `.lead` splits or shrunken caption-size bullets); use sentence case
  for UI labels and table headers; cap body prose at `<= 65ch`; tighten display
  tracking (`-0.02em` to `-0.05em`).

## 4. Hero Composition (Brand Mode Only — Ditch the 50/50 Split)

- **Abandon the 50/50 split template:** never trap the `<h1>` in a half-width
  left column beside a right-hand media box with a long paragraph, dual CTA
  buttons, a horizontal rule, and a 3–4 column stat strip at the bottom.
- **Razor-sharp hero copy:** pair monumental display type (`clamp(3.5rem, 7.5vw,
  8rem)`, tight `0.9–1.0` line-height) or edge-to-edge visuals with **at most
  1–2 short lines (`<= 25` words)** and **one clear primary action** — no bottom
  KPI/spec strip.
- **Strong spatial directions (adapt freely):**
  - *Centered monumental headline + wide interactive stage* (`70–92%` viewport
    width) rising above an interactive workbench or live product preview visible
    above the fold.
  - *Full-bleed photographic or living-canvas takeover* (`min-height: 100dvh`
    from `y = 0`) with headline and CTA anchored in a high-contrast clearing.
  - *Layered depth & foreground occlusion* (`z-index` display lettering behind a
    cutout product/subject).
  - *Wall-to-wall poster or corner-to-corner choreography* over bold chromatic
    color-blocking or painterly edge gradients.
- **Sustain ambition below the fold:** carry the same color conviction, surface
  craft, and varied pacing (asymmetric editorial splits, wide visual stages,
  focused reading blocks) all the way to the footer instead of collapsing into
  generic 3-column card rows after screen one.

## 5. Imagery & Calibrated Motion

- **Art-directed visuals:** skip decorative photos inside dense workspaces where
  they compete with controls. Where imagery earns its place, match aspect ratios
  (`16:9`, `4:5`, `3:2`, `1:1`) to containers, keep lighting/palette cohesive,
  and use local/relative assets, bespoke inline SVGs, or CSS/Canvas visuals
  (never invent external image URLs or machine-local paths). Ensure clean
  figure-ground separation so overlaid type hits WCAG AA without muddy dark
  scrims.
- **Motion discipline:** keep UI transitions brisk (`140–240ms`, ease-out such
  as `cubic-bezier(0.22, 1, 0.36, 1)` — never `ease-in` or `transition: all`).
  Animate `transform`, `opacity`, and `clip-path` only; avoid idle bobbing loops
  or unrequested glassmorphism; keep hero text visible at rest (never stuck at
  `opacity: 0`); and always honor `@media (prefers-reduced-motion: reduce)`.

## 6. Hard Anti-Patterns to Eliminate (AI-Slop Detector)

- **Zero eyebrow kickers:** start sections directly with `<h1>` / `<h2>` — no
  `ALL CAPS` micro-labels or `"Category · Batch · Status"` lines perched above
  headings.
- **Zero decorative chips/badges/pills:** no non-interactive badges, category
  tags, or rounded/square status pills above headings, over images, or inside
  cards. Convey metadata with clean typographic hierarchy; reserve bordered or
  pill shapes for interactive controls or genuine semantic status cells in data
  tables.
- **Zero nested card cages:** group content with whitespace, `1px` dividers, or
  subtle surface tint instead of bordered cards inside cards, side-tab accent
  borders, or fake sparklines.
- **Zero button walls:** at most **one primary CTA button** per marketing or
  content section (do not auto-pair every button with a secondary ghost button).
  Use non-button controls (segmented toggle, tabs, radios, switches, `<select>`)
  for modes, filters, or sizes.
- **Zero fake telemetry or decorative numbering:** omit decorative `01`/`02` or
  Roman prefixes unless steps are a real sequence, and omit synthetic `"LIVE"`
  dots, `"SCROLL"` cues, or rotated edge text.
- **Direct benefit-led copy:** cut filler (*"seamless"*, *"elevate"*,
  *"reimagined"*), lead headings with concrete user outcomes rather than raw
  specs, keep headlines whole without `<br><em>` italic splits, and avoid
  em-dashes (`—`) in generated UI copy (preserve user-supplied copy verbatim).

## 7. Pre-Delivery Critique & Visual Verification

Before finishing any web UI task:
1. Audit against §§1–6 (mode fit, palette beyond defaults, `<= 2` fonts, `<= 3`
   body sizes, zero eyebrows/decorative pills/nested cards/button walls,
   explicit CSS transitions, reduced motion).
2. Run local verification on `127.0.0.1` via `playwright-automation` and inspect
   screenshots across **desktop opening viewport**, **scrolled below-the-fold
   sections**, and **`375 / 390` mobile** (plus Dark/Light parity when
   supported). Fix clipping, overflow, contrast, or collision issues in one
   focused pass.

## See Also

- `design-system` — project-owned tokens, rationale, and component decisions (SoT)
- `project-ui-standard` — seeding & protecting `design-system` across targets
- `ui-ux-audit` + `accessibility-wcag22` — WCAG 2.2 AA & responsive gates
- `playwright-automation` — headless local visual walk on `127.0.0.1`
