# Meridian Market Intelligence Design System

Meridian is a source-first financial information interface for global and
Pakistani markets. Its visual language pairs an institutional navy terminal
with a restrained champagne accent, compact data typography, and clear status
signals. It is intentionally not a generic admin dashboard.

## Principles

- **Evidence before decoration:** quote values and chart points come only from
  the public market-data APIs. Never add mock prices, inferred chart points, or
  a live label when no current quote is available.
- **Provenance is part of the quote:** show provider, source/fetch time, unit,
  market scope, and stale/estimate/fallback state wherever the data is shown.
- **Density with hierarchy:** use compact rows and tabular figures, with clear
  headings, separators, and deliberate whitespace around key sections.
- **Motion supports reading:** transitions are short and subtle; respect the
  user's reduced-motion preference.
- **One system, both themes:** keep component structure and semantic colors
  consistent between dark and light themes.

## Tokens

The canonical values live in [`src/app/globals.css`](../src/app/globals.css).
Use these variables instead of introducing component-specific palette values.

### Color

| Token | Dark | Light | Use |
| --- | --- | --- | --- |
| `--app-bg` | `#08111e` | `#f2f5f8` | Application canvas |
| `--sidebar-bg` | `#0a1422` | `#f9fbfd` | Navigation rail |
| `--panel` | `#0e1a2a` | `#ffffff` | Cards and surfaces |
| `--panel-raised` | `#122136` | `#f8fafc` | Raised controls and menus |
| `--text-primary` | `#eef3fb` | `#142237` | Primary text |
| `--text-secondary` | `#a0aec0` | `#52647a` | Supporting text |
| `--text-muted` | `#74849a` | `#6d7f94` | Labels and captions |
| `--accent` | `#d6bd8b` | `#97733a` | Brand and focus emphasis |
| `--positive` | `#43d5a0` | `#12815b` | Positive movement / success |
| `--negative` | `#ff777d` | `#c44850` | Negative movement / failure |
| `--warning` | `#e6b968` | `#9a6b1f` | Delayed or degraded data |
| `--neutral` | `#92a2b7` | `#67798e` | Unchanged / unknown |

Use semantic status colors only for status and change. Do not rely on color
alone: pair it with a label, icon, or signed value.

### Type

- UI: Geist Sans (`--font-ui`).
- Market values and timestamps: Geist Mono (`--font-data`) with tabular figures.
- Page title: 26–35 px, medium weight, tight tracking.
- Panel title: 14–16 px, medium weight.
- Body: 11–14 px; table and metadata: 8–10 px.
- Eyebrows and column labels: 8–9 px, semibold, uppercase, tracked.

Financial values should use tabular numerals and preserve meaningful decimal
precision. Label units explicitly; index points are not currency.

### Spacing, shape, elevation

Use the 4 px spacing scale: `--space-1` through `--space-12` (4, 8, 12, 16,
20, 24, 32, 40, 48 px). Standard component gaps are 8–16 px; major sections
use 20–32 px.

Use `--radius-xs` (6 px) for compact labels, `--radius-sm` (9 px) for controls,
`--radius-md` (13 px) for cards, `--radius-lg` (17 px) for major panels, and
`--radius-xl` (22 px) only for large enclosing surfaces. Prefer fine
`--border`/`--border-strong` separators to heavy shadows; use the provided
shadow tokens for elevation and overlays.

## Components and variants

Reusable UI lives in `src/components/market-hub/`.

- **Market cards:** the ten requested global-market instruments, with category,
  instrument, price/unit, absolute and percentage 24-hour movement, source,
  fetch time, and freshness. Unavailable data displays as unavailable, never as
  a zero or sample quote.
- **Financial table:** semantic table with sortable-looking but non-fictional
  values, provider link, timestamps, status, responsive horizontal scrolling,
  and instrument selection for history.
- **Dedicated markets:** `/gold`, `/silver`, `/currency`, `/petroleum`,
  `/cryptocurrency`, and `/psx` share one responsive terminal shell and
  source/freshness presentation. Navigation never substitutes one market scope
  for another.
- **Calculators:** metal valuations use a fresh selected quote, standard unit
  conversions, and an explicit purity factor. International spot calculations
  are labeled estimates; Sarafa calculations require an actual local quote.
  Currency cross-rates use only the selected Pakistani market's published
  buy/sell/midpoint rates.
- **Price indicators:** positive, negative, and neutral states; null changes
  say that the 24-hour baseline is unavailable.
- **Standalone ticker:** `/widget/ticker` uses the public compact ticker API,
  matches the six requested market identities exactly, marks stale and
  unconfirmed values, pauses on interaction, and disables continuous motion
  when reduced motion is requested. Its route can be framed without applying
  framing permissions to the rest of the application.
- **Status badges:** live, delayed, estimate, unavailable, healthy, degraded,
  failed, and unknown. Badges always include text.
- **Live indicator:** animated pulse is reserved for a current live quote.
  Stale snapshots and unavailable feeds use non-pulsing warning/neutral states.
- **Charts:** reusable Recharts history explorer for gold, silver, Pakistani
  currency markets, cryptocurrency, and KSE-100. Instrument and scope
  selectors keep series distinct; crypto can switch only between USD and PKR
  values actually stored with each snapshot. Tooltips retain observation time,
  source, estimate, and fallback metadata.
- **Chart data:** 24-hour views filter the seven-day API response and are
  enabled only when at least two recorded observations exist. Seven- and
  30-day views query stored history directly. Dense series are sampled from
  actual observations (preserving extrema, endpoints, and missing-value gaps);
  no prices are generated or interpolated. The latest stored observation time
  remains visible when the selected period has no usable points.
- **News and insights:** show editorial updates only when a verified news feed
  is connected. System observations are derived from live API snapshots with a
  valid 24-hour baseline and never infer why a price moved.
- **Tooltips:** brief provenance and context; do not hide essential status in a
  hover-only interaction.
- **Navigation:** responsive rail/drawer with a shared animated active marker.
- **Modal and drawer:** shared focus management, Escape-to-close, focus return,
  and a backdrop; use for secondary context, not primary workflows.
- **Notifications:** transient success/warning/error messages with dismissal.
- **Loading and errors:** shimmer skeletons preserve layout; errors state
  whether a previously loaded client snapshot is being shown.

Available primitives include `Button`, `StatusBadge`, `LiveIndicator`,
`Tooltip`, `Skeleton`, `EmptyState`, `ErrorState`, `Toast`, `Modal`, and
`Drawer`. Use the shared component variants rather than adding one-off
button, status, or overlay styling.

## Motion

The app uses `motion/react` from the `motion` package and wraps the interactive
surface in `<MotionConfig reducedMotion="user">`.

- Page and card entrance: brief opacity/vertical offset, staggered by a small
  delay.
- Numbers: keyed value transitions, never simulated tickers.
- Cards: at most a subtle 3 px hover lift.
- Chart: gentle entrance after real history is loaded.
- Dropdowns, navigation, modal, drawer, and toast: short opacity/position
  transitions.
- Skeleton shimmer and live pulse are CSS-driven and disabled by the global
  `prefers-reduced-motion` rule.

Use the shared `--duration-*` and `--ease-standard` tokens for new transitions.
Do not animate layout continuously or run decorative loops on market values.

## Responsive behavior

- **Desktop (>1080 px):** persistent 248 px navigation rail; three-column
  instrument cards; chart and provenance monitor side-by-side.
- **Tablet (621–1080 px):** compact top bar, navigation in a drawer, chart and
  source monitor stacked.
- **Mobile (<=620 px):** two-column quote cards, compact controls, stacked
  sections, and horizontally scrollable financial table.
- **Narrow mobile (<=380 px):** badges reduce to status dots while retaining
  accessible text; instrument values and source details remain available.

Keep controls comfortably tappable, never force the page itself to scroll
horizontally, and preserve a visible focus ring.

## Data and accessibility rules

- Public reads use `/api/rates/all`, `/api/rates/history/[symbol]`, and
  `/api/health/scrapers`; do not import server-only ETL or Supabase modules into
  client components.
- The dashboard's market-status summary is derived from recorded scraper
  health and rate snapshots. A missing feed, synchronization record, or
  editorial news source must remain explicitly unavailable.
- Do not add a fallback price in the UI. A missing quote, baseline, history
  series, source, or timestamp must remain explicitly unavailable.
- A failed refresh may retain the prior in-memory snapshot only with a visible
  warning that it was not confirmed by the latest request.
- Use `aria-label`, `aria-pressed`, `aria-expanded`, dialog semantics, keyboard
  focus, and status text for controls and interactive data.
- Reduced motion, keyboard navigation, clear contrast, and non-color status
  cues are required for new components.

## Implementation map

- Tokens and responsive foundations: [`src/app/globals.css`](../src/app/globals.css)
- Application shell and data views: [`src/components/market-hub/market-dashboard.tsx`](../src/components/market-hub/market-dashboard.tsx)
- Shared primitives: [`src/components/market-hub/components.tsx`](../src/components/market-hub/components.tsx)
- Quote cards and table: [`src/components/market-hub/market-widgets.tsx`](../src/components/market-hub/market-widgets.tsx)
- Historical chart: [`src/components/market-hub/market-chart.tsx`](../src/components/market-hub/market-chart.tsx)
- Historical series selection and retrieval: [`src/components/market-hub/market-history-chart.tsx`](../src/components/market-hub/market-history-chart.tsx)
- Market status and data-derived observations: [`src/components/market-hub/market-insights.tsx`](../src/components/market-hub/market-insights.tsx)
- Dedicated market routes and shared data views: [`src/components/market-hub/market-pages.tsx`](../src/components/market-hub/market-pages.tsx)
- Validated calculator formulas: [`src/components/market-hub/market-calculations.ts`](../src/components/market-hub/market-calculations.ts)
- Interactive calculator controls: [`src/components/market-hub/market-calculators.tsx`](../src/components/market-hub/market-calculators.tsx)
- Theme preference: [`src/components/market-hub/theme-store.ts`](../src/components/market-hub/theme-store.ts)
