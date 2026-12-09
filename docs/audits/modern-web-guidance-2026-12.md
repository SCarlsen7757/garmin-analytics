# Frontend audit against Modern Web Guidance (December 2026)

Scope: `frontend/src` and `frontend/next.config.ts` after the Next.js 16.5, React 19.3, TypeScript 7 and Node.js 26 upgrade.

Method:
- `legacy-scan frontend/src` reported 0 findings. It covers only about 20% of the guidance corpus.
- Three reviews covered the rest by reading the full guides with `retrieve`:
  - accessibility and HTML
  - CSS, layout, color and motion
  - JS, performance and security
- Findings were cross-checked against the code and deduplicated.

Browser support: Baseline Widely available features are used without fallbacks. Newly or limited available features are used only as progressive enhancements that degrade safely, and no polyfills are added.

Constraints for every fix:
- Data semantics are unchanged: missing readings stay null and are shown as "No reading", running weeks without activities stay gaps, values stay metric, time follows the configured `TZ`, weeks start on Monday, and sleep dates are the ones Garmin attributes.
- The dark visual design is kept unless a finding requires a change.

Status legend: ☐ open, ☑ fixed.

## Accessibility and HTML

| ID | Status | Sev | Finding | Fix | Guide |
|---|---|---|---|---|---|
| A11Y-1 | ☑ | high | Charts (`chart.tsx` `Chart`, `insight-charts.tsx` `Plot`) are opaque `role="img"` canvases with no text alternative, and the ECharts `aria` module overwrites the React `aria-label` on the init node. | See [A11Y-1](#a11y-1). | accessibility §6 |
| A11Y-2 | ☑ | high | Calendar and streak heatmaps (`running-calendar.tsx`, `weekly-streak.tsx`) make every day a tab stop (up to ~370), show values only via hover `title` or click, encode intensity by colour alone, and level-1/2 colours are below 3:1 on the surface. The scroller has `aria-label` without a role. | See [A11Y-2](#a11y-2). | spatial-navigation, accessibility §5/§9, html §9 |
| A11Y-3 | ☑ | medium | Every view has the same `<title>`. | See [A11Y-3](#a11y-3). | accessibility §4 |
| A11Y-4 | ☑ | medium | No skip link. Sidebar, toggle and header filters come before `<main>`. | See [A11Y-4](#a11y-4). | accessibility §1 |
| A11Y-5 | ☑ | medium | Heading levels skip h1 → h3, and panels nest under the wrong h2. | See [A11Y-5](#a11y-5). | accessibility §1 |
| A11Y-6 | ☑ | medium | `aria-label` overrides visible labels ("Group by" vs "Aggregation", "Display" vs "Chart type") or duplicates them. The date-range select and the two date inputs have no visible label. At ≤550px the overview-period label is `display:none`. | See [A11Y-6](#a11y-6). | accessibility §3, forms §2 |
| A11Y-7 | ☑ | medium | Sync health detail ("Data may be out of date…", "Garmin is not connected") is only available as `title` and packed into `aria-label`. `disabled` removes the button from the tab order. | See [A11Y-7](#a11y-7). | accessibility §3 |
| A11Y-8 | ☑ | medium | Scrollable tables (runs, laps, two system tables) are not keyboard-scrollable, with no caption, `scope` or row headers. | See [A11Y-8](#a11y-8). | responsive-table, accessibility §1 |
| A11Y-9 | ☑ | medium | The run list has an empty `<th />` and a duplicate icon link per row ("Open {name}"). The Diff column explanation is a hover `title`. | See [A11Y-9](#a11y-9). | accessibility §3 |
| A11Y-10 | ☑ | medium | Terrain info button: `aria-expanded` is false while the popover is visible on hover or focus. `aria-describedby` is combined with a click toggle, and the popover repeats the button name. | See [A11Y-10](#a11y-10). | tooltip |
| A11Y-11 | ☑ | low | Pagination buttons become `disabled` while focused, so focus is lost, and the range text is not announced. Pagination renders twice. | See [A11Y-11](#a11y-11). | html §6, accessibility §2 |
| A11Y-12 | ☑ | low | "Choose a valid start and end date" appears without announcement. | See [A11Y-12](#a11y-12). | accessibility §8 |
| A11Y-13 | ☑ | low | The sidebar toggle name flips together with `aria-expanded`. The brand and back links use names that differ from the same-target nav links. | See [A11Y-13](#a11y-13). | accessibility §3 |
| A11Y-14 | ☑ | low | Landmark and ARIA polish: primary nav sits in `<aside>`, "Main navigation" is redundant, filters are not in `<search>`, `aria-label` sits on role-less divs in the system page, checkpoints have no list semantics, the decorative terrain SVG is announced, and the avatar letter is read. | See [A11Y-14](#a11y-14). | accessibility §1/§3, html §1, forms §1 |

### A11Y-1

1. Wrap each chart in `<figure>`, and put the accessible name on a wrapper rather than on the ECharts init node.
2. Configure ECharts with `aria: { enabled: true, label: { enabled: false } }`, so it no longer writes `aria-label` on that node, or give it the same description.
3. Add a native `<details><summary>Show data as table</summary>`.
4. The details element holds a `<table>` with a `<caption>`, `th scope="col"` headers, and units in the headers.
5. Null values render as "No reading", never as 0.
6. For dense series (more than 60 points, e.g. run samples), render a summary instead of every row: count, missing count, min, max, first and last date. Pass it via `aria-describedby`.
7. Give `Plot` an optional `summary` prop built from data the builders already have. Render it as a visually hidden `<figcaption>`.

### A11Y-2

1. Give the grid `role="grid"` with `aria-label`, weeks `role="row"`, and days `role="gridcell"` containing the button.
2. Use a roving tabindex: one cell has `tabIndex=0` and the rest have `-1`.
3. Arrow keys move by day within a week and by week across weeks, with `preventDefault` only when a target exists. Call `scrollIntoView({block:"nearest",inline:"nearest"})`.
4. Update the existing `role="status"` readout on focus and on pointer enter, not only on click, and drop `title`.
5. Add a visible "Less … More" legend. Sleep uses its existing band names.
6. Raise the low-level colours to at least 3:1 against `--surface`.
7. The scroller gets `role="region"` and keeps its label (see also CSS-7).

### A11Y-3

1. In `layout.tsx`, set `title: { default: "Garmin Analytics", template: "%s | Garmin Analytics" }`.
2. Add `generateMetadata` in `app/[[...view]]/page.tsx`. It awaits `params` and maps the view to "Overview", "Running", "Your runs", "Run details", "Sleep", "Health", "Explorer", "System" or "Page not found".
3. Share the view names from one non-client module with the nav and the h1.

### A11Y-4

1. Add a skip link "Skip to main content" as the first child of `.app-shell`.
2. Use the guide's `.visually-hidden:where(:not(:focus-within, :active))` recipe, shown fixed at the top-left when focused.
3. Make the target `<main id="content" tabIndex={-1}>`.

### A11Y-5

1. Use h2 for top-level panels, the calendar, the streak, the system, explorer and run-list panels, and the run detail panels.
2. Use h3 only for chart panels inside an existing `<section>` with an h2 group title.
3. Add a `headingLevel` prop with default 2.
4. Style headings via a `.panel-title` class instead of `.panel h3`, so nothing changes visually.

### A11Y-6

1. Remove redundant or overriding `aria-label`s.
2. Use visible `<label htmlFor>` with `useId` ids.
3. The visible texts are "Group by" and "Display".
4. The date-range select and the date inputs get labels, which may be visually hidden.
5. At ≤550px, replace `display:none` with the visually-hidden recipe.

### A11Y-7

1. Render the health title and detail as visible text with `role="status"`, and connect it with `aria-describedby`.
2. Drop `title`.
3. When Garmin is not configured, use `aria-disabled="true"` plus a click guard. Keep `disabled` only while busy.

### A11Y-8

1. The wrapper gets `tabIndex={0} role="region" aria-labelledby={captionId}`.
2. Add a visually hidden `<caption>` and `scope="col"`.
3. The Activity and Lap cells become `<th scope="row">`.

### A11Y-9

1. Remove the icon-link column. The name link already navigates.
2. Show the Diff explanation as visible note text or a caption sentence.

### A11Y-10

1. Remove `aria-describedby`.
2. Derive `aria-expanded` from actual visibility: pinned, or hovered/focused and not dismissed with Esc.
3. Remove the duplicated heading from the popover text.
4. Keep `role="tooltip"`, Escape and the pin. Do not add `interestfor` or `popover="hint"` polyfills.

### A11Y-11

1. Use `aria-disabled` plus a guard instead of `disabled`.
2. Make the range text `role="status"`.

### A11Y-12

1. Add `role="alert"` on the two notices.
2. Set `aria-invalid` and `aria-describedby` on the invalid date input.

### A11Y-13

1. Give the toggle a constant name, "Collapse sidebar", while `aria-expanded` carries the state.
2. Name the brand link "Overview" and the back link "Running".

### A11Y-14

1. Change the sidebar `aside` to a `div`, and label the nav "Main".
2. Wrap `.filter-bar` in `<search>`.
3. The system services become `<ul aria-label>` and the checkpoints a `<ul>`.
4. Add `aria-hidden="true"` to the terrain figure and the avatar.

## CSS, layout, color and motion

| ID | Status | Sev | Finding | Fix | Guide |
|---|---|---|---|---|---|
| CSS-1 | ☑ | medium | The sidebar collapsed state is read from `localStorage` after hydration, so the layout jumps and every chart re-renders. The 850px breakpoint is duplicated in JS. | See [CSS-1](#css-1). | css-layout §6, performance |
| CSS-2 | ☑ | medium | Loading placeholders reserve 220px, but charts are 280px or 240px. "Loading run/streak" reserve nothing (CLS). | See [CSS-2](#css-2). | skeleton |
| CSS-3 | ☑ | medium | The fixed sidebar cannot scroll at short viewports or high zoom. | `.sidebar { overflow-y: auto; overscroll-behavior: contain }`, and `.app-shell` `min-height: 100vh; min-height: 100dvh`. | form-factor-adaptation |
| CSS-4 | ☑ | medium | Heatmap and streak colours vanish in Forced Colors Mode. | See [CSS-4](#css-4). | color |
| CSS-5 | ☑ | medium | All font sizes are px (UI text 10–13px), ECharts text is fixed, and there is no OS text-scale opt-in. | See [CSS-5](#css-5). | typography, respect-os-text-scale |
| CSS-6 | ☑ | medium | Without `scrollbar-gutter`, the width jumps when data makes the page scroll, and every chart re-renders. | `html { scrollbar-gutter: stable }`. | css-layout §6 |
| CSS-7 | ☑ | low | Heatmap focus rings are clipped by the scrollers, and cells are 12px, below 24px. | See [CSS-7](#css-7). | single-line-overflow, accessibility §5 |
| CSS-8 | ☑ | low | Content grids switch on viewport width although the sidebar changes the usable width. | See [CSS-8](#css-8). | css-layout §4, size-aware-styling |
| CSS-9 | ☑ | low | The calendar `ResizeObserver` forces `scrollLeft` to the end on every resize, discarding the user's scroll. | Scroll to the latest week once on first render of the data only, and drop the observer. | css-layout §1 |
| CSS-10 | ☑ | low | `useFitColumns` attaches only after data loads, so the streak first renders 52 columns and then snaps. | Attach the measuring ref to an element that always renders (the panel section). Derive the fetched range and label from the same value. | css-layout, size-aware-styling |
| CSS-11 | ☑ | low | Numbers in tables, pagination and system facts are not tabular. | `td, .pagination, .system-facts dd, .system-checkpoint > span { font-variant-numeric: tabular-nums }`. | typography |
| CSS-12 | ☑ | low | No measure or wrapping control on descriptions, and headings are not balanced. | Descriptions (`.running-group-heading p, .panel-heading p, .muted-hint`) get `max-inline-size: 75ch; text-wrap: pretty`. `h1, h2, h3` get `text-wrap: balance`. | typography |
| CSS-13 | ☑ | low | Chart and heatmap colours are hex literals duplicated across five files. | See [CSS-13](#css-13). | css §5, dark-mode §3 |
| CSS-14 | ☑ | low | A global `*` reduced-motion reset with `!important` also kills colour transitions and the busy spinner. | See [CSS-14](#css-14). | motion |
| CSS-15 | ☑ | low | The sticky top bar can cover focused elements. | `html { scroll-padding-top: var(--topbar-height, 9rem) }`, with a `ResizeObserver` on `.topbar` writing `--topbar-height`. | form-factor-adaptation, html §6 |
| CSS-16 | ☑ | low | The run-name `<h1>` is truncated with an ellipsis. | Remove `nowrap` and ellipsis. Use `overflow-wrap: anywhere; text-wrap: balance`. | form-factor-adaptation |
| CSS-17 | ☑ | low | No `color-scheme` or `theme-color` metadata. | `export const viewport: Viewport = { colorScheme: "dark", themeColor: "#141d24" }`, using the actual `--background` value. | dark-mode §1/§2 |
| CSS-18 | ☑ | low | Form control borders (`--border` on `--surface`, ~1.5:1) fail the 3:1 non-text contrast. | Add `--control-border` (≥3:1) for selects, inputs and outline buttons only. | color |
| CSS-19 | ☑ | low | Dead CSS rules and a redundant global `* { box-sizing }`. Tailwind's preflight already sets box-sizing. | See [CSS-19](#css-19). | css §2/§3 |

### CSS-1

1. Persist the choice in a cookie (`sidebar=collapsed|expanded`) and read it in `app/[[...view]]/page.tsx`.
2. Render the correct class on the server.
3. With no cookie, the CSS media query decides, so drop the JS `matchMedia`.
4. This needs no inline script, which keeps the CSP in SEC-1 strict.

### CSS-2

1. Use one `--chart-height` custom property on the placeholders, set to the real chart height, as `min-block-size: var(--chart-height, 280px)`.
2. Apply it to `Chart`'s `dynamic` loading, the insight `Panel`, the calendar, the streak and the run view.
3. Keep `aria-busy`.

### CSS-4

```css
@media (forced-colors: active) {
  .calendar-day { forced-color-adjust: none; border: 1px solid CanvasText; }
}
```

Also adapt the pad cells. The A11Y-2 legend and the text readout give a non-colour path.

### CSS-5

1. Convert the font sizes to rem (px ÷ 16). Do not set a root `font-size`.
2. Convert the 1150/850/550px breakpoints to em.
3. Add `<meta name="text-scale" content="scale">` via Next metadata.
4. Scale ECharts `fontSize` by the computed root size ÷ 16.

### CSS-7

1. Give `.calendar-day:focus-visible` `outline-offset: -2px`.
2. Under `@media (pointer: coarse)`, cells become at least 24px.
3. `useFitColumns` uses a 24px cell under a coarse pointer.

### CSS-8

1. Set `container-type: inline-size` on `main`.
2. Replace the content-grid width media queries with `@container`.
3. Keep the media queries for the sidebar itself.
4. Use `minmax(0, 1fr)` consistently in `.stat-grid`.

### CSS-13

1. Define tokens on `:root`: `--warn`, `--error`, `--chart-grid`, `--chart-axis`, and the heat levels per calendar.
2. Add a `chartTheme()` helper that reads them via `getComputedStyle`.
3. Use `color-mix()` for the translucent copies.
4. The rendered colours stay the same, apart from the contrast fixes in A11Y-2.

### CSS-14

1. Remove the global rule.
2. Add a per-rule opt-in with `@media (prefers-reduced-motion: no-preference)`. The spinner and busy pulse slow down under `reduce` rather than vanishing.

### CSS-19

1. Delete the unused rules: `.welcome-banner`, `.banner-visual`, `.sidebar-note`, `.dot-separator`, `.analytics-caption`, `.eyebrow`, `.page-heading` and `.section-heading`. Verify each with grep first.
2. Remove the `*` rule.
3. Keep Tailwind: its preflight is the reset the design relies on.

## JS, performance, security

| ID | Status | Sev | Finding | Fix | Guide |
|---|---|---|---|---|---|
| JS-1 | ☑ | medium | `runStartWindows` (`lib/insight-data.ts`) hard-codes `Europe/Copenhagen` instead of the configured `TZ`. | Add a `timeZone` parameter. The caller passes the `useTimeZone()` value. While it is unknown, show the loading state. | capture-location-agnostic-data |
| JS-2 | ☑ | low | Range queries fire with the browser-zone "today" before `/api/config` or the overview resolve, then refire. | Gate the range-driven queries (`enabled`) until `overview.data?.today` is known, or `timeZone` is known for the custom preset. | capture-location-agnostic-data |
| SEC-1 | ☑ | medium | No security headers and no CSP for a page showing private health data. | See [SEC-1](#sec-1). | security, privacy |
| SEC-2 | ☑ | low | The proxy POST origin check throws on `Origin: null` (500 instead of 403). The Fetch Metadata check is a deny-list. | See [SEC-2](#sec-2). | validate-origins, security §3.7 |
| PERF-1 | ☑ | low | All below-the-fold chart panels render eagerly. | `content-visibility: auto; contain-intrinsic-size: auto 340px` on chart panels that are not in the first row. Never use it on the first row. The ECharts `ResizeObserver` already corrects the size. | defer-rendering-heavy-content |
| PERF-2 | ☑ | low | Range-driven `queryFn`s ignore TanStack's `signal`, so superseded requests are not aborted. This affects series, activities, calendar, stat-trend, streak and terrain. | `queryFn: ({ signal }) => … api.GET(path, { signal, params })`, as `insight-charts.tsx` already does. | js §2 |

### SEC-1

1. Add static headers via `headers()` in `next.config.ts`: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()` and `X-Frame-Options: DENY`.
2. Add a per-request nonce CSP in `proxy.ts` per `node_modules/next/dist/docs/app/guides/content-security-policy.md`: `default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic'`.
3. Add `'unsafe-eval'` to the CSP in development only.
4. The rest of the CSP: `style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`.
5. The proxy matcher excludes `api`, `_next/static`, `_next/image` and `favicon.ico`.

### SEC-2

1. Allow only `sec-fetch-site` of `same-origin` or `none`, or a missing header.
2. Parse `Origin` in a `try/catch`, and reject `null` or unparsable values.
3. Check `content-length` before reading the body.
