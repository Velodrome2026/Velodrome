# Plan: rider classes (issue #32)

**For:** Roii, who builds #32, and Hillel, whose power radar (#38) reads the same benchmark table.
**Status:** approved by Roii on 2026-12-24, with both proposals (425 W, and removing a greyed rider). Steps 1 and 2 are written.

**Sources (read on 2026-12-24):** issues #32, #38 and #41; `docs/acceptance-checklist.md` 3.9 to 3.11 and its list of
decisions; the Feature Review, pages 11, 17, 21, 33 and 34; the old site's public JavaScript;
`src/velodrome/api/power_profile.py` and `src/velodrome/data/ride_values.py`.

## Goal

A coloured badge next to each rider shows what kind of rider they are, and a menu shows only one kind. The rules are the
old app's.

## The rule

The server takes the rider's best value from all rides in the chosen dates, and compares it with four limits:

| Class | Badge | Limit (must be above it) |
|---|---|---|
| Sprinter | S, blue | 5 s: 1,344 W |
| Puncher | P, purple | 5 min: 7.34 W/kg |
| Climber | C, pink | 20 min: 6.29 W/kg |
| Time trialist | TT, orange | 20 min: 425 W |
| All-rounder | A, green | Two or more of the four |
| Domestique | D, red | None of the four |

| Case | Result |
|---|---|
| Exactly on a limit | Not passed |
| Other dates | The class can change, as in the old app. While the new classes load, the badges and the greying stay as they were, and nothing is said about the new dates yet |
| Rides, but no power data | Domestique, as in the old app |
| No rides in the dates | No class. The rider shows "No data", as now |
| Power, but no weight | The rider can only be a sprinter, time trialist, all-rounder of these two, or domestique |

Issue #32 says a rider without power data is "not Domestique". The acceptance checklist, written later, decided for the old
rule. The plan follows the checklist.

## One benchmark table

The four limits are the 75th-percentile values of the old app's benchmark table: 5 percentiles, 10 durations, in W and W/kg.
#38 and #41 need the whole table. It is in one file, `src/velodrome/data/benchmarks.py`, which came with #38 (PR #76).

The old app's own copies differ in one value for these 10 durations, the 75th percentile of 20 minutes:

| Where in the old app | Value |
|---|---|
| Rider classes and power filter | 425 W |
| Radar | 426 W |

**Decided: 425 W everywhere.** The classes stay exactly as they were, and the radar's band moves by 1 W.

## What the user sees

- **Badge:** in the rider's row, between the pin and the name. Pointing at it shows the class; for an all-rounder also the reasons, for example
  "All-rounder: sprinter, time trialist". Screen readers get the same text, so the colour is never the only sign.
- **Class menu:** under Team and Season: "No class filter", then the six classes.
- **With a class chosen:** the other riders are greyed. The order of the list doesn't change, and selected riders stay in
  the charts.
- **Clicking a greyed rider:** can't be selected, as in the old app. **Decided:** a rider who was already selected can still
  be removed. The old app didn't allow that, so the rider was stuck until the filter was off.
- **No rider in the class:** a line says so.
- **Classes still loading, or failed:** the list works without badges. After a failure there is a message and "Try again",
  and no class filter is applied.

## Files

| File | Change |
|---|---|
| `src/velodrome/data/rider_class.py` | New: the four limits, read from the table, and the rule |
| `src/velodrome/data/identity.py`, `src/velodrome/teams.py` | The query for a roster's rider ids and the team keys, moved out of `api/roster.py`: API files don't import from each other |
| `src/velodrome/api/power_profile.py` | `GET /api/rider-classes` becomes real. The other two endpoints stay sample data. |
| `docs/api-contract.md`, `frontend/openapi.json`, `frontend/src/api-types.ts` | Updated or generated again |
| `frontend/src/riders/` | Loading the classes, the badge, the menu and the greying |
| Tests | See below |

The answer's format in the contract doesn't change. No database change and no new package.

## Steps

Each step ends with a short report, and waits for approval before the next.

1. **Server:** the rule, the real endpoint, and their tests.
2. **Web app:** the badge and the class menu, with screenshots. It starts from #33, which changes the same row.
3. **Review and PR**, when Roii says so.

## Testing

- **Rule (unit):** each class; exactly on each limit and just above it; two and four limits passed; no power data; power
  without a weight.
- **Limits (unit):** the four limits are the old ones. The table itself is tested with #38.
- **Endpoint (test database):** the best value may come from different rides; both end dates count; a ride stored twice; a
  rider without rides has no class; only riders of the roster are returned; login is needed.
- **Against the answer key:** `scripts/expected_totals.py` calculates the class separately. Compare the three checklist riders
  in periods A, B and C (3.9), and then a whole roster.
- **Web app:** badge text; new dates or season load new classes, and a late old answer changes nothing; the filter greys the
  right riders; selected riders stay; a failure leaves the list working.
- **In a browser, on the local database:** badges with long names, and the menu.
- **Commands:** `pytest`, `pytest -m integration`, `npm run check`, `npm test`, and CI.

## What the numbers look like

Measured on 2026-12-24 on the local dev backup, main team, with the planned rule in a throwaway script:

| Dates | S | P | C | TT | A | D | No rides |
|---|---|---|---|---|---|---|---|
| 8 weeks in spring 2024 (30 riders) | 9 | 0 | 0 | 0 | 1 | 20 | 0 |
| Season 2024 (30 riders) | 12 | 3 | 2 | 1 | 4 | 8 | 0 |
| Season 2023 (29 riders) | 6 | 2 | 0 | 4 | 5 | 12 | 0 |

With short dates most riders are domestiques, because few reach their best in 8 weeks. That follows from the old rule.

Loading the rides took 0.1 to 0.2 s for 2024, and 1.7 s for season 2023, which was read for the first time.

## Risks

| Risk | What we do |
|---|---|
| #32 and #38 were built at the same time, each with its own benchmark table | The tables were identical. #38 was merged first, and #32 uses its table |
| Some riders have no weight in 2026, so they can never be punchers or climbers | Known gap in the data; it needs its own task |
| The badge leaves less room for long names | Measured on the local data, seasons 2020 to 2026: 4 of 153 names on the main team are cut off, none in 2022 to 2024. Pointing at a name shows all of it. "No data" and a badge should never be on the same row. |
