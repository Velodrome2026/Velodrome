# Design system

How the Velodrome web app looks and why. Read this before adding a page or a component.

The app is a data tool for coaches, directeurs sportifs and analysts: lots of numbers, tables and
charts, read often and quickly. So the design is quiet: neutral surfaces, one accent colour, colour
used for meaning (status, riders in a chart) and not for decoration.

Code: [frontend/src/design/](../frontend/src/design/) (tokens and base styles),
[frontend/src/layout/](../frontend/src/layout/) (the page frame).

## Rules

1. **Use tokens, never raw values.** Every colour, size, spacing, radius, shadow and duration comes
   from a `var(--…)` in [tokens.css](../frontend/src/design/tokens.css). If a value is missing, add a
   token, don't hardcode it.
2. **One accent colour** (`--color-accent`) for links, selection and the main action on a page.
3. **Status colours mean something.** Green is good, amber is a warning, red is a problem, blue is
   information. Never use them just to decorate.
4. **Numbers line up.** Use the `num` class (even-width digits) for numbers in tables and stats, and
   right-align number columns.
5. **Both themes.** Every screen works in light and dark. Check both before merging.
6. **Contrast meets WCAG AA**: 4.5:1 for text, 3:1 for chart lines and focus rings. The current tokens
   pass in both themes. Re-check when changing a colour.
7. **Keyboard works everywhere**: every control is reachable with Tab and shows the focus ring.
8. **No UI kit.** Components are our own, built on the tokens with CSS Modules. (The old system mixed
   two UI kits and looked inconsistent.)

## Tokens

### Colour

| Token | Light | Dark | Use for |
|---|---|---|---|
| `--color-bg` | #f5f6f8 | #0e1319 | Page background |
| `--color-surface` | #ffffff | #161c24 | Cards, sidebar, tables |
| `--color-surface-raised` | #ffffff | #1c232d | Menus, popovers |
| `--color-surface-sunken` | #eef0f3 | #1f2731 | Hovered rows, inputs, code |
| `--color-border` / `-strong` | #dde1e7 / #c2c9d2 | #2a3440 / #3b4756 | Dividers / input outlines |
| `--color-text` | #17202b | #e7ebf0 | Body text, numbers |
| `--color-text-muted` | #4f5a68 | #a6b0bd | Labels, secondary text |
| `--color-text-subtle` | #66717f | #8c97a5 | Hints, axis labels |
| `--color-accent` (+ `-hover`, `-soft`, `-text`) | #2257d6 | #5b8def | Links, selection, main action |
| `--color-on-accent` | #ffffff | #0b1220 | Text on an accent background |
| `--color-focus` | #2257d6 | #7aa3f3 | Keyboard focus ring |
| `--color-success` (+ `-soft`) | #13703a | #4cc27a | Good, complete, connected |
| `--color-warning` (+ `-soft`) | #a35a07 | #f0b44c | Partial data, check this |
| `--color-danger` (+ `-soft`) | #b42318 | #f47a6f | Errors, missing data, problems |
| `--color-info` (+ `-soft`) | #0b6a9e | #4cb3e6 | Neutral notes |

To change the accent (for example to team colours), change `--color-accent`, `-hover`, `-soft`,
`-text` and `--color-focus` in both themes, then re-run the contrast check (see below).

### Chart colours

Up to 6 riders or series, always in this order, so a rider keeps their colour across charts on a page.
Based on the Okabe–Ito palette, which stays distinguishable for the common forms of colour blindness.
Orange and sky are darkened in light mode so lines keep 3:1 contrast on white.

| Token | Light | Dark |
|---|---|---|
| `--chart-1` | #0072b2 blue | #3b9de0 |
| `--chart-2` | #c47f00 orange | #e69f00 |
| `--chart-3` | #009e73 green | #009e73 |
| `--chart-4` | #cc79a7 pink | #cc79a7 |
| `--chart-5` | #2f8fc9 sky | #8fd0f5 |
| `--chart-6` | #d55e00 vermilion | #d55e00 |
| `--chart-grid`, `--chart-axis` | gridlines, axis text | |
| `--chart-band`, `--chart-band-strong` | p10–p90 / p25–p75 benchmark bands behind rider data | |

More than 6 series: don't add colours. Show the top riders and put the rest in a table, or let the
user pick.

### Typography

Font: **Inter** (variable), bundled with the app (no request to Google). Fallback: the system font.

| Token | Size | Use for |
|---|---|---|
| `--text-xs` | 12px | Axis ticks, badges, sidebar status |
| `--text-sm` | 13px | Table cells, secondary text |
| `--text-md` | 14px | Body text (default) |
| `--text-lg` | 16px | Card titles |
| `--text-xl` | 20px | Page titles |
| `--text-2xl` | 24px | Stat values |
| `--text-3xl` | 32px | A single headline number |

Weights: `--weight-regular` 400, `--weight-medium` 500 (labels, nav), `--weight-semibold` 600
(titles, stat values). Line height: `--leading-normal` 1.5 for text, `--leading-tight` 1.2 for
titles and numbers.

### Spacing, shape, elevation, motion

| Group | Tokens |
|---|---|
| Spacing (4px grid) | `--space-0-5` 2 · `-1` 4 · `-2` 8 · `-3` 12 · `-4` 16 · `-5` 20 · `-6` 24 · `-8` 32 · `-10` 40 · `-12` 48 |
| Radius | `--radius-sm` 4 (badges, focus) · `-md` 8 (buttons, nav items) · `-lg` 12 (cards) · `-full` (dots, pills) |
| Shadow | `--shadow-sm` (cards that float over content) · `--shadow-md` (menus, popovers). Cards on the page use a border, not a shadow. |
| Motion | `--duration-fast` 120ms (hover) · `--duration-base` 200ms (open/close) · `--ease-standard`. Turned off when the user asks for reduced motion. |
| Layout | `--sidebar-width` 232px · `--topbar-height` 56px · `--content-max-width` 1440px · narrow layout below 768px |
| Layers | `--z-sticky` 10 · `--z-nav` 20 · `--z-overlay` 30 |

## Themes

The app follows the operating system's light or dark setting. To force one, set
`data-theme="light"` or `data-theme="dark"` on `<html>`. The dark values appear twice in
`tokens.css` (once for "follow the system", once for the forced theme): keep both blocks identical.

## Layout: `AppShell`

The frame around every page ([AppShell.tsx](../frontend/src/layout/AppShell.tsx)).

| Part | What it holds |
|---|---|
| Sidebar | Brand, main navigation (from [nav.tsx](../frontend/src/layout/nav.tsx)), connection status at the bottom |
| Top bar | The page title (from the active nav item). Later: season picker and page actions |
| Content | The page, max 1440px wide, 32px side padding (16px on narrow screens) |

**Narrow screens (below 768px):** the sidebar becomes a bar across the top; the menu scrolls
sideways, and the brand name and connection status are hidden.

**Navigation states:**

| State | Look |
|---|---|
| Default | Muted text, no background |
| Hover | Sunken background, full-strength text |
| Current page | Accent-soft background, accent text (`aria-current="page"`) |
| Keyboard focus | Focus ring |

**Accessibility:** "Skip to content" link first on the page; navigation is a `<nav>` landmark
labelled "Main"; the page title is the only `<h1>`; the browser tab title follows the page
("Riders · Velodrome"); the connection status is announced (`role="status"`) with a text prefix
("Connected:" / "Not connected:"), not only a coloured dot.

**Adding a page:** add an entry to `NAV_ITEMS` in [nav.tsx](../frontend/src/layout/nav.tsx) (path,
label, one-line description, 20px line icon) and a route in [App.tsx](../frontend/src/App.tsx).

## Checking contrast

When changing a colour token, check each text colour against each background it's used on (4.5:1)
and each chart colour against `--color-surface` (3:1), in both themes. Any WCAG contrast checker
works, for example the one in the browser's developer tools.

## Coming next

Base components (card, stat tile, table, chart frame with ECharts, loading, empty and error states)
are added in the next step and documented here.
