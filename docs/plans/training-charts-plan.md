# Plan: the five Training charts (issue #36)

**For:** whoever builds and reviews #36, and the owners of the next charts (#37 to #40), who will add to the same list.
**Status:** built on branch `hillel/training-charts`, 2026-12-24. Not reviewed yet.

**Sources:** issues #36, #25 and #51; the [API contract](../api-contract.md); the
[acceptance checklist](../acceptance-checklist.md), lines 5.4 to 5.7, 6.1 to 6.5 and "Rules kept from the old app";
the [chart card plan](chart-card-plan.md); the code on `main` at `0d56019`.

## Goal

The Dashboard shows real values in Trainings Total, Average Ride Temperature, Climb Trend, Distance Trend and TSS Weekly
Average, for the chosen riders and dates. The other 16 charts keep "This chart is not ready yet".

This is frontend work only. `POST /api/summary` already returns every value (#29), and `ChartCard` already draws every
kind of chart needed (#35). No change to the API, the database or the dependencies.

## The charts

| Chart | Kind | Subtitle | `granularity` | Series |
|---|---|---|---|---|
| Trainings Total | bars | Total distance · highest single ride for climb and TSS | `range` | `distance_km` day `sum`; `elevation_gain_m` day `max`; `tss` day `max` |
| Average Ride Temperature | line | Daily average, with the lowest and highest · °C | `day` | `temperature_c` day `mean`, `band` |
| Climb Trend | line | Daily climb · m | `day` | `elevation_gain_m` day `sum` |
| Distance Trend | line | Daily distance · km | `day` | `distance_km` day `sum` |
| TSS Weekly Average | line | Average of the days with a ride, per week · TSS | `week` | `tss` day `mean` |

Climb Trend is not in the contract's table. Its row follows the issue ("daily totals") and is added there.

## Decisions

1. **Trainings Total follows the old app.** The issue leaves open whether climb and TSS should be totals. The checklist
   settled it on 24 December: distance is summed, climb and TSS show the highest single ride. The subtitle says so,
   because the name suggests three totals. Changing it later means changing two words in the request.
2. **One request per chart.** Each card loads, fails and retries by itself. Combining charts into fewer requests waits for
   the measurements of #51.
3. **When a chart asks again:**

   | Change | What happens |
   |---|---|
   | Dates | The old values go away, the card shows "Loading", and a new request starts |
   | A rider is added | The chart and its zoom stay, the rider is marked "Loading", and a new request starts |
   | A rider is removed, or comes back | No request: the answer already has their values |
   | Layout, or another chart switched on or off | No request |
   | Another choice while loading | The old request is cancelled, and a late answer is ignored |

4. **Errors stay in their card**, with "Try again". If the roster itself failed to load, the Cyclists panel shows that
   error once, and the Dashboard says "Select a cyclist" instead of loading for ever.

## Files

| File | Change |
|---|---|
| `frontend/src/api.ts` | `getSummary(request, signal)`. `getJson` learns to send a body, so errors are handled in one place |
| `frontend/src/pages/dashboard/summaryCharts.ts` | New: the table above as data, by chart id. #37 to #40 add their charts here |
| `frontend/src/charts/useSummary.ts` | New: loads one chart's values by the rules of decision 3 |
| `frontend/src/pages/dashboard/SummaryChart.tsx` | New: joins a definition, the riders, the dates and `ChartCard` |
| `frontend/src/pages/dashboard/DashboardPage.tsx` | Shows `SummaryChart` when the chart has a definition, else the placeholder |
| `frontend/src/test/fakeApi.ts` | Answers `POST /api/summary`, and can hold or fail it separately from the rosters |
| `docs/api-contract.md` | The Climb Trend row |

Existing tests need small changes: `ConfigurationPanel.test.tsx` finds charts by the role `article`, while the card is a
`region`, and it reads the last request, which will now often be a summary.

## Steps

1. **Data:** `getSummary`, the definitions and `useSummary`, with their tests.
2. **Dashboard:** `SummaryChart`, the page and the existing tests.
3. **Check:** real data against the answer key, in the browser. Then the docs.

## Testing

**Automated** (`npm run check`, `npm test`, `npm run build`):

- Each of the five charts sends exactly the request in the table, with the chosen riders and dates.
- Every row of decision 3, including a late answer for old dates that must not replace the new one.
- An error shows only in its own card, and "Try again" loads it. A failed roster doesn't leave cards loading.
- TSS Weekly Average opens, also with a week without rides (it blanked the old site).
- A chart without a definition still shows the placeholder.

**The numbers:** `pytest -m integration tests/integration/test_api_summary_db.py` already compares Trainings Total and
TSS Weekly Average with the answer key. It doesn't cover the highest day of Climb Trend and Distance Trend, so those are
compared by hand.

**By hand, in Chrome and Edge at 1366 x 768,** with `python scripts/expected_totals.py` beside the app:

| Checklist line | Check |
|---|---|
| 6.1, 6.5 | Riders 4935, 22630 and 2581 in periods A, B and C match the script |
| 6.2 | The line lies inside its band. The script has no daily temperatures, so compare a few days with a read-only query |
| 6.3, 6.4 | The highest day matches. In period C, distances before and after 25 March 2023 are in the same range |
| 5.6, 6.5 | Period A: the week of 1 April 2024 is a gap |
| 5.7 | Period B: December comes before January, with the year |

The script prints rider data: no values or screenshots in git, issues or the pull request.

## Risks

| Risk | What we do |
|---|---|
| **No login yet (#25, Yuval, open).** Since #24 the riders panel on `main` only shows "Not signed in.", so no chart can load real data | Steps 1 and 2 use the fake API and don't need it. For step 3, a temporary server outside the repo added a token to `/api` requests. After #25, repeat a short check |
| #25 also changes `api.ts`, to send the token | Keep one shared request function, and agree with Yuval on who merges first |
| Long date ranges by day are heavy to draw | Measured on a laptop, 2026-12-24: 30 riders over 2024 take about 6 s for all five charts, above the 3 s target. Nearly all of it is the ride query: about 0.03 s with 12 riders, 2 to 5 s with 18. Fixing it belongs in #51 |
| Laptop data ends in 2024, so the default last 12 weeks are empty | Check with periods A, B and C |

## Not in this issue

Login (#25), print, downloads and the data table (#42), the other charts (#37 to #40), and speed work (#51).
