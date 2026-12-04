---
name: react-standards
version: 2.2.2
description: "Project conventions for React 19.3 + Tailwind CSS 4.3 codebases. Mandates the LABELS / STYLES const pattern (defined at file top, before hooks, with `as const` for stable references — prevents re-renders, centralises styles, supports i18n drop-in), controlled debug logging (no raw console.log), semantic Tailwind tokens (no raw colours, no dark: on those tokens), separate-file SVG icons, mandatory loading/empty states, modal data-flow contract (`onUpdated` callback), and third-party chart integration (no useRef DOM mutation). Pairs with `tailwind-patterns` v2.1, `react-theme-apply`, and `react-ui-patterns` v2.1. Invoke at the start of any new React project or component file."
---

# React 19.3 + Tailwind CSS 4.3 — Project Standards

> Conventions that apply to **every** component in the codebase. Pairs with `react-patterns` (architecture), `tailwind-patterns` (tokens), `react-ui-patterns` (state), and `shadcn-ui` (primitives).

## Version Requirements

- **React ≥ 19.3.1** — MANDATORY for new projects (`ViewTransition`, Fragment refs, `browser()`, Trusted Types; `CVE-2026-126187` hits `19.3.0`). Existing 19.0–19.2 apps: Flight floor 19.0.9 / 19.1.10 / 19.2.9 or jump to 19.3.1+
- **Tailwind CSS ≥ 4.3.0** — MANDATORY (CSS-first `@theme`, Oxide; 4.3 scrollbar / `@container-size` / `zoom-*` / stacked `@variant`)
- **TypeScript ≥ 5.6** strict mode
- **Client HTTP:** axios ≥ 1.21.0 via one `api` instance (`allowAbsoluteUrls: false`). Inertia page forms stay on `useForm()`

## Label Constants Pattern

```tsx
// ✅ Labels as CONST at the top, BEFORE hooks
const LABELS = {
    title: 'Dashboard',
    save: 'Save',
    cancel: 'Cancel',
    errorRequired: 'This field is required',
} as const;

export default function Dashboard() {
    const [data, setData] = useState(null);
    
    return <h1>{LABELS.title}</h1>;
}

// ❌ NEVER scatter string literals across JSX
return <h1>Dashboard</h1>; // ❌ Duplicated, hard to maintain
```

**Rules:**
- Labels in `CONST` objects before state hooks for stable references
- For i18n projects, use `next-intl` or `i18next` — same CONST pattern applies with `t()` calls
- Error strings centralized in a shared constants file

## Debug Logging

```tsx
// Controlled debug system per component
const ENABLE_DASHBOARD_DEBUG = false;

const debugLog = (...args: unknown[]) => {
    if (ENABLE_DASHBOARD_DEBUG) console.log('[Dashboard]', ...args);
};

export default function Dashboard() {
    debugLog('Rendering with data:', data);
    // ...
}
```

**Rule:** Never leave raw `console.log`. Always use controlled debug pattern.

## TailwindCSS Class Organization (CONST Pattern)

**MANDATORY:** Define all CSS classes as constants at the TOP of the file, before the component.

### Why

1. **No re-renders** — string constants have stable references (no new object per render)
2. **Single source of truth** — change style once, updates everywhere
3. **Clean JSX** — readable templates, no class soup
4. **Prevents React state warnings** — no inline objects/strings changing reference
5. **Easy theming** — swap tokens in one place

### Pattern

```tsx
// ═══════════════════════════════════════════
// 1. LABELS (before hooks)
// ═══════════════════════════════════════════
const LABELS = {
    title: 'Dashboard',
    save: 'Save',
} as const;

// ═══════════════════════════════════════════
// 2. STYLES (semantic tokens, not raw colors)
// ═══════════════════════════════════════════
const STYLES = {
    // Layout
    page: 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8',
    section: 'space-y-6',
    grid: 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4',

    // Cards
    card: 'bg-card border border-card-line rounded-xl p-6 hover:shadow-md transition-shadow',
    cardHeader: 'flex items-center justify-between border-b border-card-divider pb-4 mb-4',
    cardTitle: 'text-lg font-semibold text-foreground',
    cardDescription: 'text-sm text-muted-foreground mt-1',

    // Table
    table: 'w-full text-sm',
    tableHeader: 'text-left text-muted-foreground font-medium border-b border-border',
    tableRow: 'border-b border-border hover:bg-muted/50 transition-colors',
    tableCell: 'px-4 py-3 text-foreground',

    // Buttons
    btnPrimary: 'px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary-hover font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors',
    btnSecondary: 'px-4 py-2 bg-layer border border-layer-line text-layer-foreground rounded-lg hover:bg-layer-hover font-medium transition-colors',
    btnDestructive: 'px-4 py-2 bg-destructive text-destructive-foreground rounded-lg hover:bg-destructive-hover font-medium transition-colors',
    btnGhost: 'px-4 py-2 text-muted-foreground hover:bg-muted rounded-lg transition-colors',

    // Forms
    input: 'w-full h-10 px-3 rounded-md border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent transition-colors',
    label: 'block text-sm font-medium text-foreground mb-1',
    fieldError: 'mt-1 text-sm text-destructive',

    // Status badges
    badgeSuccess: 'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-success-soft text-success-soft-foreground',
    badgeWarning: 'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-warning-soft text-warning-soft-foreground',
    badgeDanger: 'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-destructive-soft text-destructive-soft-foreground',

    // Typography
    heading: 'text-2xl font-bold text-foreground',
    subheading: 'text-lg font-semibold text-foreground',
    body: 'text-sm text-foreground',
    muted: 'text-sm text-muted-foreground',
} as const;

// ═══════════════════════════════════════════
// 3. COMPONENT
// ═══════════════════════════════════════════
export default function Dashboard() {
    const [data, setData] = useState(null);

    return (
        <div className={STYLES.page}>
            <h1 className={STYLES.heading}>{LABELS.title}</h1>
            <div className={STYLES.grid}>
                <div className={STYLES.card}>
                    <h2 className={STYLES.cardTitle}>Stats</h2>
                    <p className={STYLES.cardDescription}>Overview</p>
                </div>
            </div>
        </div>
    );
}
```

### Composing Styles

```tsx
// ✅ Combine with template literal when conditional
<tr className={`${STYLES.tableRow} ${isSelected ? 'bg-primary/5' : ''}`}>

// ✅ clsx/cn for complex conditions
import { cn } from '@/lib/utils';
<button className={cn(STYLES.btnPrimary, isFullWidth && 'w-full', className)}>
```

### Rules

1. **CONST at top** — before hooks, before component
2. **`as const`** — TypeScript ensures immutability
3. **Semantic tokens** — `bg-card` not `bg-white`, `text-foreground` not `text-gray-900`
4. **No inline class strings > 3 utilities** — extract to STYLES
5. **Shared styles** — create a `styles.ts` file for cross-component constants

```tsx
// src/styles.ts — shared across components
export const SHARED_STYLES = {
    page: 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8',
    btnPrimary: 'px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary-hover ...',
    input: 'w-full h-10 px-3 rounded-md border border-border bg-background ...',
} as const;
```

### ❌ FORBIDDEN

```tsx
// ❌ Inline class soup — unreadable, unstable reference
<div className="flex flex-col gap-4 p-6 bg-white rounded-lg shadow-sm">

// ❌ Raw colors instead of tokens
const STYLES = { card: 'bg-white text-gray-900' };  // ❌ Breaks dark mode

// ❌ Dynamic class construction (breaks Tailwind purge)
const color = 'blue';
<div className={`bg-${color}-500`}>  // ❌ Purged!

// ❌ Styles inside component (new object every render)
export default function Bad() {
    const styles = { card: 'bg-card p-4' };  // ❌ Inside = new ref every render
    return <div className={styles.card} />;
}
```

## SVG Icons

```tsx
// ✅ Separate files, import with ?react (Vite) or as components
// src/components/icons/CheckIcon.svg
import CheckIcon from '@/components/icons/CheckIcon.svg?react';
import { CheckIcon, AlertIcon } from '@/components/icons';

// ❌ Inline SVG
<svg viewBox="0 0 24 24">...</svg> // ❌ Bloats JSX
```

## Loading States

```tsx
// ✅ Always show loading feedback
export default function DataTable() {
    const [loading, setLoading] = useState(true);
    
    if (loading) {
        return <SectionLoader />;  // Overlay for content sections
    }
    
    return <Table data={data} />;
}

// ✅ Button loading
<Button onClick={handleSave} loading={saving}>
    {saving ? <LoadingSpinner /> : LABELS.save}
</Button>
```

**Rule:** Every data-heavy section needs a loading state.

## Modal Data Flow

```tsx
// ✅ onUpdated callback for parent refresh
interface EditModalProps {
    item: Item;
    isOpen: boolean;
    onClose: () => void;
    onUpdated: () => void;  // Required callback
}

function EditModal({ item, isOpen, onClose, onUpdated }: EditModalProps) {
    const handleSave = async () => {
        await api.update(item.id, formData);
        onUpdated();  // Trigger parent refresh
        onClose();
    };
}

// Parent usage
<EditModal
    item={selectedItem}
    isOpen={showModal}
    onClose={() => setShowModal(false)}
    onUpdated={() => refetchData()}  // Refresh list
/>
```

## Third-Party Libraries (Charts)

```tsx
// ✅ Let React handle re-rendering
{chartData && (
    <ApexChart
        key={JSON.stringify(chartData)}  // Force remount on data change
        options={chartOptions}
        series={chartData}
        type="area"
    />
)}

// ❌ Manual DOM manipulation
const chartRef = useRef(null);
chartRef.current.updateSeries(newData); // ❌ NEVER

// ✅ Memoize expensive computations
const processedData = useMemo(() => {
    return heavyTransform(rawData);
}, [rawData]);
```

**Rules:**
- No `useRef` for updating third-party components
- Conditional rendering: `data && <Component />`
- `useMemo` for expensive computations
- Loading states before rendering charts

## See Also

- Memory `react-theme-parity` + skill `react-theme-apply` — CSS-first; `node scripts/check-theme-tokens.mjs` before done
- `react-patterns` v2.1 — React 19.3 hooks, Activity, ViewTransition, axios contract
- `tailwind-patterns` v2.1 — `@theme`, Oxide, Tailwind 4.3 utilities
- `shadcn-ui` v2.1 — primitives without `forwardRef`, `data-slot` slots
- `react-ui-patterns` v2.1 — loading/error/empty + TanStack Query v5
- `zod-validation` v2 — Zod 4 schemas for forms + env vars
- `_shared/skills/ui-ux-audit` v2 — WCAG 2.2 AA validation
