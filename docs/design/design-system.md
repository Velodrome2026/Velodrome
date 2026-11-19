# Design system

How the Velodrome web app looks and why. Read this before adding a page or a component.
See every component live at **http://localhost:5173/design** (sample data, not in the menu).

Code: [frontend/src/design/](../../frontend/src/design) (tokens, base styles),
[frontend/src/components/](../../frontend/src/components) (components),
[frontend/src/charts/](../../frontend/src/charts) (chart frame and theme),
[frontend/src/layout/](../../frontend/src/layout) (page frame).

## Identity

The app is a working tool for coaches, directeurs sportifs and analysts: numbers, tables and charts,
read often and quickly. The look is quiet, with its character taken from the velodrome:

- **Track lines as colour.** The black measurement line is the ink. The blue stayers' line is the
  accent and the colour of **Fitness**. The red sprinters' line is the colour of **Fatigue**. **Form**
  uses the ink. A metric has the same colour on every chart and number.
- **Timing-board numbers.** One typeface, **Archivo**, at two widths: normal for reading, condensed for
  page titles and key numbers. Digits are even-width so columns line up.
- **The timing strip** is the one bold element: a page's key numbers sit in one bar split by thin rules,
  not in a grid of floating cards.
- **The mark**: a track seen from above with its three lines. The current page in the menu gets a
  short track line on its edge.

## Rules

1. **Use tokens, never raw values.** Every colour, size, spacing, radius and duration comes from a
   `var(--…)` in [tokens.css](../../frontend/src/design/tokens.css). Missing a value? Add a token.
2. **One accent** (`--color-accent`): links, selection and the one main action on a page.
3. **Colour means something.** Status colours (green good, amber check, red problem, blue info) and
   metric colours are never decoration. Never use colour alone: pair it with a word or a shape.
4. **Numbers**: right-aligned in tables, `num` class (even-width digits), a real minus sign (−),
   thousands separators, a fixed number of decimals per measure. Use [format.ts](../../frontend/src/lib/format.ts).
5. **Units** go in the panel description or the column header ("Avg power (W)"), not on every value.
6. **Missing is not zero.** Show "–" or "No data", say why in a footnote, never draw it as 0.
7. **Both themes, all widths.** Check light, dark and a phone-width screen before merging.
8. **Contrast meets WCAG AA**: 4.5:1 for text, 3:1 for chart lines and the focus ring. Current tokens
   pass in both themes; re-check when changing a colour.
9. **Keyboard works everywhere**: every control is reachable with Tab and shows the focus ring.
10. **Words**: sentence case, plain verbs, no all-caps labels, no arrows in button text. A button says
    what happens ("Save view", "Export CSV"). Errors say what failed and how to fix it.
11. **No UI kit.** Our own components on our tokens, with CSS Modules.
12. **Motion only when it means something**: a chart drawing in once, a control responding. Everything
    respects "reduce motion".

## Tokens

### Colour

| Token | Light | Dark | Use for |
|---|---|---|---|
| `--color-bg` | #f2f3f6 | #0f1217 | Page background |
| `--color-surface` | #ffffff | #171b22 | Panels, sidebar, tables |
| `--color-surface-raised` | #ffffff | #1e232c | Tooltips, menus |
| `--color-surface-sunken` | #eceef2 | #1f242d | Hovered rows, segmented control, skeletons |
| `--color-border` / `-strong` | #dfe2e8 / #c3c8d1 | #2a303b / #3c4452 | Dividers / input outlines, table header rule |
| `--color-text` | #14171c | #e8ebf0 | Body text, numbers |
| `--color-text-muted` | #4b5361 | #a8b0bd | Labels, secondary text |
| `--color-text-subtle` | #626b79 | #8d96a4 | Hints, footnotes, axis labels |
| `--color-accent` (+ `-hover`, `-soft`, `-text`) | #2541c4 | #7f95f3 | Stayers' line blue: links, selection, main action |
| `--color-on-accent` | #ffffff | #0c1022 | Text on an accent background |
| `--color-focus` | #2541c4 | #9cadf6 | Keyboard focus ring |
| `--color-success` (+ `-soft`) | #13703a | #4cc27a | Good, complete, connected |
| `--color-warning` (+ `-soft`) | #9a5406 | #f0b44c | Partial data, check this |
| `--color-danger` (+ `-soft`) | #b42318 | #f47a6f | Errors, problems |
| `--color-info` (+ `-soft`) | #0b6a9e | #4cb3e6 | Neutral notes, "Race" |

### Metric colours

| Token | Light | Dark | Metric |
|---|---|---|---|
| `--metric-fitness` | #2541c4 | #7f95f3 | Fitness (CTL), the stayers' line |
| `--metric-fatigue` | #c62d5b | #f0739a | Fatigue (ATL), the sprinters' line. Kept apart from error red |
| `--metric-form` | #3b4350 | #c5ccd6 | Form (TSB), the measurement line |

### Rider colours (charts)

Up to 6 riders, always in this order, so a rider keeps their colour across a page. Based on the
Okabe–Ito palette (distinguishable with the common forms of colour blindness); orange and sky are
darkened in light mode for 3:1 on white. More than 6: don't add colours; let the user pick.
`--chart-neutral` is for charts with one series that is neither a rider nor a metric (hours per
week): slate, so it never reads as Fitness or as a rider.

| Token | Light | Dark |
|---|---|---|
| `--chart-1` … `--chart-6` | #0072b2 · #c47f00 · #009e73 · #cc79a7 · #2f8fc9 · #d55e00 | #3b9de0 · #e69f00 · #009e73 · #cc79a7 · #8fd0f5 · #d55e00 |
| `--chart-neutral` | #5a6576 | #9aa5b4 |
| `--chart-grid`, `--chart-axis` | gridlines, axis text | |
| `--chart-band`, `--chart-band-strong` | benchmark bands (p10–p90, p25–p75) behind rider lines | |
| `--chart-scale-low` · `-mid` · `-high` | #c62d5b · #d3d8e0 · #2541c4 | #f0739a · #3a4250 · #7f95f3 |

The `--chart-scale-*` tokens colour 0–10 answers (questionnaire, ratings): red worst, grey at 5 (where
the form's slider starts), blue best. Red and blue stay apart with the common forms of colour
blindness. Always shown with a key that includes "No answer" (an empty cell).

### Typography

**Archivo** (variable weight and width), bundled with the app; no request to Google.

| Token | Size | Use for |
|---|---|---|
| `--text-xs` | 12px | Axis ticks, badges, footnotes, deltas |
| `--text-sm` | 13px | Table cells, labels, descriptions |
| `--text-md` | 14px | Body text (default) |
| `--text-lg` | 16px | Panel titles |
| `--text-xl` | 21px | Page title (semi-condensed) |
| `--text-2xl` | 28px | Stat values (condensed) |
| `--text-3xl` | 40px | One headline number |

Widths: `--stretch-normal` 100% (text), `--stretch-semicondensed` 87.5% (page and section titles),
`--stretch-condensed` 75% (stat values, brand name). Weights: 400, 500 (labels, nav), 600 (titles,
values), 700 (brand only).

### Spacing, shape, motion, layout

| Group | Tokens |
|---|---|
| Spacing (4px grid) | `--space-0-5` 2 · `-1` 4 · `-1-5` 6 · `-2` 8 · `-3` 12 · `-4` 16 · `-5` 20 · `-6` 24 · `-7` 28 · `-8` 32 · `-10` 40 · `-12` 48 |
| Radius (follows hierarchy) | `--radius-xs` 3 (focus, code) · `-sm` 6 (buttons, inputs, nav) · `-md` 10 (panels) · `-full` (badges, dots) |
| Controls | `--control-height-sm` 28 · `--control-height-md` 34 |
| Elevation | `--shadow-float` only for things that float (tooltips, menus). Panels use a border. |
| Motion | `--duration-fast` 120ms · `--duration-base` 200ms · `--ease-standard` |
| Layout | `--sidebar-width` 220 · `--topbar-height` 64 · `--content-max-width` 1440 · narrow layout below 768px |

**Themes:** the app follows the system setting; `data-theme="light|dark"` on `<html>` forces one. Dark
values appear twice in `tokens.css` (system and forced); keep the two blocks identical.

## Components

Import from `frontend/src/components`. Charts from `frontend/src/charts`.

### Panel

A titled section of a page; most content sits in one.

| Prop | What it does |
|---|---|
| `title`, `description` | Heading, and one line saying what is shown, the period and the unit |
| `actions` | Controls on the right of the header (segmented control, select, buttons) |
| `flush` | No body padding, for tables and charts that run to the edges |
| `footnote` | Source, coverage or how a number is computed, under a rule |

Accessibility: renders a `<section>` labelled by its title. Don't nest panels.

### StatStrip and Stat

The timing strip: a page's 3–6 key numbers in one bar.

| Prop (Stat) | What it does |
|---|---|
| `label`, `value`, `unit`, `decimals` | `value={null}` shows "–" and "No data", never 0 |
| `metric` | `fitness`, `fatigue` or `form`: a short line in the metric's colour, matching the chart |
| `delta` | `{ value, period, better: 'up' \| 'down' \| 'neither' }`: green when it moved the good way, red when the bad way, grey when neither. The direction is also said in words for screen readers |
| `hint` | A badge or short note under the number |
| `text` | Show text instead of a number, e.g. a date ("31 Dec 2024") or "84%" |

Do: keep to one strip per page, at the top. Don't: put charts or long text in a stat.

### DataTable

Sortable table for rides, riders and results.

| Prop | What it does |
|---|---|
| `columns` | `{ key, header, value, render?, numeric?, unit?, width?, sortable? }` |
| `caption` | Read by screen readers |
| `initialSort`, `maxHeight`, `empty` | Starting order; scroll inside with a sticky header; text when there are no rows |

Behaviour: click a header to sort; numbers start biggest first, text A to Z; click again to reverse.
Missing values always go last. Headers expose `aria-sort`. The table measures itself: when it fits,
its header stays pinned under the page's top bar while the page scrolls; when it doesn't, it scrolls
sideways inside its panel with soft shadows at the edges that have more columns.

Do: leave out a data column that is empty for the whole selection and say so in the panel
description ("No heart rate in the database for 2024."). Don't: fill 30 rows with "None".

### Chart

ECharts with the design tokens. `option` (memoise it), `summary` (what a screen reader hears instead of
the chart; say the main finding), `height`. Rules:

- Colour series with tokens from `useChartTokens()`: metric colours for fitness, fatigue and form,
  `series[0..5]` for riders.
- Units in the panel description, not as axis titles. A legend only when there is more than one series.
- Tooltips: a title (date or duration) and one row per series with its colour line and value.
- Benchmarks are shaded bands behind the riders, never extra coloured lines.
- Pages with charts load on demand (`lazy` in `App.tsx`), so ECharts isn't in the first download.
- Tooltip HTML comes from `tooltipTitle` and `tooltipRow` in
  [charts/tooltip.ts](../../frontend/src/charts/tooltip.ts).

**Why ECharts.** Reviewed for the Analytics page (issue #15, Nov 2026) against Recharts, visx, Nivo,
Plotly, Chart.js and Observable Plot, from knowledge of the libraries, not a benchmark. ECharts stays:
it covers every chart the app has (bars, stacked bars, linked stacked rows, heatmaps, radar), it is
already themed from our tokens in light and dark, it is imported piece by piece, and every chart
module is written against it. The others would each be a second library with its own theme: Recharts
is weaker on linked cursors and heatmaps, visx means hand-building every axis and tooltip, Nivo has
its own theming, Plotly is very large, Chart.js draws on canvas (our wrapper renders SVG), and
Observable Plot is not React and has little interaction. Reopen the choice only for a chart ECharts
cannot draw.

### Loading, empty and error

`DataState` swaps content for a state at the same height, so the page doesn't jump.

| State | Shows | Words |
|---|---|---|
| `loading` | `Skeleton`: three grey bars with one slow sweep (off with reduced motion) | – |
| `empty` | `EmptyState`: dashed track outline, title, what to try | "No rides with power in 2019. Try another season." |
| `error` | `ErrorState`: title, cause and fix, "Try again" | "The database didn't answer. Check that the database container is running." |

### CoverageMeter

How much of some data exists, e.g. the share of a rider's rides with power data: a short bar and the
percentage (never colour alone). Good ≥ 70% (green), partial 30–70% (amber), low < 30% (red), "None"
at 0, "<1%" for tiny shares, "–" when there is nothing to measure. `label` names it for screen
readers ("Ada Rider: rides with heart rate"). The thresholds show gaps; they don't judge riders.

### Badge

Short labels: `tone` = `neutral`, `info` ("Race"), `success`, `warning` ("Partial data"), `danger`.
One or two words. Don't use badges as buttons.

### Button

`variant`: `primary` (the one main action), `secondary` (other actions), `ghost` (toolbars).
`size`: `sm` or `md`. `loading` keeps the label, shows a spinner and blocks clicks.

### Select and SegmentedControl

`Select`: the browser's own dropdown, styled; for picking one of many (season, rider). Always has a
label (`hideLabel` hides it visually only). `SegmentedControl`: 2–4 short options side by side
("W/kg" / "Watts"); radio buttons underneath, so arrow keys work.

## Patterns

### Time-series channels (one ride)

Several measures over the same time (power, heart rate, cadence, speed, altitude, left/right
balance) are **stacked rows on one shared time axis, in one chart**, never one chart with several
y-axes. Every row is drawn in `--chart-neutral` (no channel colours to learn); the shared cursor is
the accent. Pointing at any row shows the same minute on all rows and on the route; the arrow keys
step through the minutes when the chart area has focus (Shift for 10, Home/End, Escape). A slider
under the rows zooms all of them. Channels with no data are left out and named. The same data is
available as a table in a disclosure under the charts.

### Power curve

Season best per duration on evenly spaced durations (5 s to 3 h), so short efforts get room. The
rider's season is the rider colour (`--chart-1`), the season before is dashed `--chart-neutral`,
and in W/kg the team's middle half is a `--chart-band-strong` band with its median as a thin dotted
line. Watts show no team band (riders weigh different amounts). Clicking a point opens the ride
where that best was set; the table next to the chart has the same links for keyboard users. When
fewer than 30% of the season's rides have power data, the description says the bests may not be
real; a season with no curve shows one message, not an empty chart and an empty table.

### Training load

Fitness (`--metric-fitness`) and fatigue (`--metric-fatigue`) on top; form (`--metric-form`) in a
row below on the same dates, over its zones (soft status colours: very tired red, building green,
fresh blue, losing fitness amber; neutral unshaded). Two rows so the zones never shade the fitness
lines. Zone names sit in a margin outside the plot. Above the chart, a strip with fitness (with its
7-day change), fatigue, form (with its zone as a badge) and peak fitness; below it, the days spent in
each zone, which is also the zones' legend.

### Questionnaire calendar

The daily questionnaire is a grid, not one chart per question: one row per question, one column per
day of the season, coloured with `--chart-scale-*`. Every row is worded so that 10 is the good end
("Calm (low stress)", "Freshness"), so one colour key fits all rows. The coaches' weekly rating sits
in its own strip below, with a gap, because it comes from a different person; it fills its week.
Days without an answer stay empty. Pointing at any cell shows that day's answers, sleep, travel and
the week's coach rating. On a phone the grid keeps a minimum width and scrolls inside its panel.

### Health timeline

Same day columns and label width as the questionnaire grid, so the two line up when read one above
the other. One row per kind (illness, injury, crash, equipment). Illness and injury days are coloured
by severity from `--chart-scale-mid` (mild) to `--chart-scale-low` (worst); crashes, equipment and
unscored days in `--chart-neutral`. Below it, a table of episodes (newest first). Form text is
escaped before it goes into a tooltip.

### Race results

Races list: season numbers, then one table row per race with the team's best placing (podium places
in the accent colour) and the DS verdicts as badges (above green, met neutral, below amber). A race
page: numbers, then for a stage race a GC chart (one line per rider in rider colours, best 6 at the
end, 1st at the top, one-line scrolling legend), then every result with a day filter. Names not
matched to a rider are italic and unlinked. The rider page has the same results table, with the race
column linking to the race.

### Compare

Riders are picked as toggle chips (up to 6, kept in the address, e.g. `?season=2023&riders=1,2`);
a picked chip takes the rider's colour (`--chart-1…6` in pick order), and that colour follows the
rider through the radar, the power table and the side-by-side table. The radar shows power as a
team rank (0–100) at 5 s, 1 min, 5 min and 20 min, over the team's middle half (shaded) and median
(dashed); the numbers beside it give W/kg with the rank in small text. The side-by-side table has
measures as rows and riders as columns, grouped like the rider page. HRV is never compared across
riders (different app scales).

### Analytics (the landing page)

The season at a glance, at `/`. Filters in one row above everything: season, team (All / Main team /
Development, shown only when both teams have riders that season) and the training measure (Hours / TSS).
All three live in the address (`/?season=2023&team=main&measure=tss`), defaults left out, and every
panel follows them. Then the number strip (riders, rides, hours, races, wins, UCI points), then:

- **Team training per week**, full width: the measure per week, and under it the riders who rode.
- **Rider training volume**: one horizontal bar per rider, most first. A bar opens the rider; the
  "Open riders" link in the panel header goes to the Riders page with the same season and team, which
  is the table behind the chart and the way in for keyboard users.
- **Race results by month**: UCI points, podiums and wins, with "Open races".
- **DS expectations**: rider race-days per month, stacked below / met / above.

Rules of the page:

- **Several measures are bar rows** (`pages/analytics/barRows.ts`): one row per measure on one shared
  axis, each with its own scale and its name above it, all in `--chart-neutral`, with one cursor and
  one tooltip across the rows. Never two y-axes, and no colour to tell rows apart.
- **Verdicts use `--chart-scale-low` · `-mid` · `-high`** (below, met, above), stacked in that order
  with a surface-coloured edge between the parts and a square-swatch key. The middle colour is pale
  against the panel in both themes, so the panel description always gives the three counts in words.
- **A season outside the race form** shows "No data" in the race numbers and an empty state in both
  race panels saying which seasons the form holds. It never shows 0.
- **One team and results without a team.** A result under a name not matched to a rider, or of a rider
  not on that season's roster, has no team, so it counts under All only. With a team chosen, both race
  panels and the number strip say how many are left out: the roster has gaps (in the Nov 2026 dev
  backup, 2025 has no main-team rows and 2023 one development row), which can leave out many results.
  The Races page has no team filter yet, so with a team chosen the link reads "Open races (both teams)".
- **Weeks stop at the last day with data.** Later weeks are missing, not zero training, so they are left
  out and the panel says where the data ends.
- **A stage race counts whole in the month it starts**; the footnotes say so.
- Riders left, the two race panels right; one column below 1100px.

### Data quality

Reports, never fixes. Opens with a number strip, then a coverage table (sources × seasons; each cell
tinted with `--chart-scale-high` by its share of that source's busiest season; the source column
stays put while seasons scroll), then one panel per problem. Every problem panel says what it means
and carries a "who can fix it" line: an info badge naming the role (name reviewer, roster owner,
database owner, team decision) and the action.

### Route

A GPS track is drawn as a plain line with no map tiles (no outside service, no addresses). The first
and last kilometre are removed by the API because rides often start and end at home; the page says
so. A loop gets one "Start and finish" marker. Markers and labels keep one on-screen size at any
width. Pointing at the route moves the charts' cursor to the nearest minute.

## Layout: AppShell

| Part | What it holds |
|---|---|
| Sidebar | Mark, main navigation ([nav.tsx](../../frontend/src/layout/nav.tsx)), connection status |
| Top bar | Page title (semi-condensed). A page can name itself with `usePageTitle({ title, back })`, e.g. "Riders / Chris Froome", where "Riders" links back to the list (keeping its season) |
| Content | Max 1440px, 32px side padding (16px on narrow screens) |

Narrow screens (below 768px): the sidebar becomes a bar across the top, the menu scrolls sideways,
and the current page's track line moves to the bottom edge.

Accessibility: "Skip to content" link, `<nav aria-label="Main">`, one `<h1>` per page, tab title
"Riders – Velodrome", connection status announced in words.

**Adding a page:** an entry in `NAV_ITEMS` (or `OTHER_PAGES` if not in the menu) in
[nav.tsx](../../frontend/src/layout/nav.tsx), and a route in [App.tsx](../../frontend/src/App.tsx).

## Checking a change

- `npm run check` (types and lint), `npm test` (component tests), `npm run build`.
- Look at `/design` in light and dark, and at phone width.
- After changing a colour, check its contrast against every background it's used on.
