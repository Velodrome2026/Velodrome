# Plan: the shared chart card (issue #35)

**For:** whoever reviews #35, and the owners of the charts that use it (#36 to #40, #42, #45).
**Status:** built on branch `hillel/chart-card`, 2026-12-24. Waiting for review.

**Sources:** issue #35; the Feature Review PDF, pages 25-34; the spec PDF, p. 19 (mockup) and p. 30 (screen S6);
the [acceptance checklist](../acceptance-checklist.md), section 5; the [API contract](../api-contract.md).

## How to use it

```tsx
const riders = useChartRiders()
<ChartCard title="Climb Trend" subtitle="Daily climb · m" kind="line" riders={riders} data={data} error={error} onRetry={retry} />
```

- `data` holds the answer of `POST /api/summary` as it is. `null` means there is nothing to show yet. When only
  the riders change, keep passing the last answer: the zoom stays, and a new rider is marked "Loading".
- The card owns what only changes the drawing: hidden riders, average line, group by, zoom, full screen.
- What changes the request (W or W/kg, granularity, one rider) belongs to the chart. Pass it in `settings`.
- See every kind and state at http://localhost:5173/dev/charts while `npm run dev` runs. It isn't in a build.

## Decisions (defaults, open to change in review)

1. **More than eight riders:** colours repeat with another shape: circle, square, triangle, diamond. That gives 32
   different looks. The shape is in the riders panel, the legend and the tooltip, and on the lines and bars.
2. **Average line:** the mean of the points that have a value. A real 0 counts. Its value is in the legend. It is
   offered on line and scatter charts only: bars and radars have one value per rider, so there is nothing to average.
3. **Bars with different units** (Trainings Total) have no shared axis. Each metric is drawn against its highest
   rider, with the real number on the bar. The mockup divides climb and TSS by 10 to fit one axis, which shows numbers
   that aren't the rider's. Bars with one unit have a normal axis.
4. **Radar:** drawn on polar axes, because ECharts' own radar draws a missing value in the centre, as if it were 0.
   Each duration is drawn against its highest rider. The benchmark bands and the table are #38.
5. **A day alone between two gaps** always gets a marker. Otherwise it would be invisible.
6. **Full screen is a button, not a menu** as in the mockup, because it is the only item so far. #42 adds print, downloads
   and the data table, and can turn it into the menu.
7. **Zoom:** hiding a rider keeps the zoomed dates and fits the values again, because the old range of values may be empty
   for the riders who are left.
8. **New dependency:** `echarts` (Apache-2.0), named in the issue. It works offline and sends no data outside.

## Testing

Automated: `npm run check`, `npm test`, `npm run build`. The tests cover gaps, the average, the order and year of the
labels, hiding a rider, the settings, full screen and the three states. The zoom is tested with the real ECharts.

By hand at `/dev/charts`, in Chrome and Edge at 1366 x 768: checklist lines 5.1 to 5.8, and 12 riders selected.

## Not in this issue

The real charts (#36 to #40), choosing them on the Dashboard (#34), print, download and data table (#42), weight dots
on a second axis (#37), bars over time (#45). Settings are lost on reload, as in the old app.
