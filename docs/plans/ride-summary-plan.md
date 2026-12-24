# Plan: summarise ride data on the server (issue #29)

**For:** whoever builds #29, and the owners of the tasks that build on it: #30, #32, #36 to #41, #44.
**Status:** approved by Roii on 2026-12-24. All three steps are written; no pull request yet.

**Sources:** issue #29; `docs/api-contract.md`; `docs/acceptance-checklist.md` ("Rules kept from the old app"); the
velodrome-data skill; the archived first version, tag `archive/app-v1-2026-12-24` ("archive"). Numbers marked
"measured" are read-only queries on the local dev backup on 2026-12-24; "VM" marks read-only queries on the VM database
the same day.

## Goal

`POST /api/summary` returns real values instead of made-up ones. Almost every chart is drawn from this one endpoint.
The request and the answer stay exactly as agreed in the contract, so nobody else's work changes.

## How it works

1. **Read the rides** of the chosen riders and dates, one row per real ride, cleaned in SQL.
2. **Rides to days:** `day_summary` turns the rides of one day into one value.
3. **Days to periods:** `period_summary` turns the days into a week, month, year or the whole range.
4. A period without any value is `null`.

Steps 2 to 4 are plain Python functions, so they can be tested without a database. **No pandas:** reading a whole team's
season takes 0.1 to 0.3 s and ten seasons (51,000 rides) under 1 s (measured), and the grouping itself is small.

## The rules

| Case | Result |
|---|---|
| Ride stored twice | Counted once. Keep the copy that has a ride time, then the one with power, then the lowest `workout_id`. All copies are compared, also those outside the chosen dates: 35 of the 52 on the laptop have copies on different days (measured). |
| Planned workout that was never ridden | Not a ride (`ride_happened_sql`, already in `data/rules.py`) |
| Distance above 1,000 | Metres, turned into km |
| Impossible value | Left out: `null` for that ride, the ride's other values stay |
| Last day of the range | Included |
| Ride without power data | Kept |
| Day or period without a value | `null`, never 0, and it doesn't count in an average |
| Week that starts before the range | Named by its Monday, but only days inside the range count |
| `count` | The number of rides that have a value for that metric |
| `band` | The lowest and highest ride value of the period. For temperature: the lowest `temp_min` and highest `temp_max`. |
| `top` | The best days of the range, best first |

These give the old app's results: Trainings Total is day `sum` for distance and day `max` for climb and TSS, and TSS Weekly
Average is day `mean`, then period `mean`.

### Limits for impossible values

| Value | Limit | From |
|---|---|---|
| Time, TSS, climb, IF, average power, normalized power | 12 h, 1,000, 8,000 m, 1.6, 600 W, 700 W | The skill and the archive |
| Best power | 2,500 W | The skill. #30 may make it stricter. |
| Temperature | -20 to 50 °C | **New.** 118 rides have a highest temperature above 50, up to 100 (measured) |
| Calories, energy | above 0, up to 12,000 kcal or kJ | **New.** 21 and 31 rides are above it; the highest energy is 117 million kJ (measured) |

## Checked against the VM database (2026-12-24, read-only)

| Checked | Result | Effect on the plan |
|---|---|---|
| Speed, rides query only | 2026 season (7,545 rides) 0.11 s, ten years (51,614 rides) 0.36 s | None |
| Answer-key riders, spring 2024 | 71, 48 and 68 rides, the same as on the laptop | None |
| Rides stored twice | 35 in 2023, 10 in 2024, 10 in 2025, none in 2026 | **Changed:** which copy to keep. In 9 of the 10 from 2024 only the second copy has a ride time, and the archive's rule kept the first. |
| Distance | No value above 1,000 in 2024 to 2026; mixed units in 2023 | None |
| Highest temperature above 50 | 51 rides in 2024, 24 in 2025, 10 in 2026 | The new limit is needed for new rides too |
| Calories and energy above 12,000 | None after 2022; the highest since 2025 are 7,576 and 6,977 | The new limit is safe |
| Ride time above 12 h | One ride in 2026, 14.95 h | Its time is left out; not checked whether it is real |
| Energy | None in 2023, about a quarter of the rides in 2024, about 97% in 2025 and 2026 | Energy charts are empty for 2023 and partial for 2024 |
| Database login `velodrome_app` | Can read | Enough for this task |

`scripts/expected_totals.py` also keeps the first copy, so step 1 changes its rule too.

## What is ready after this task

| Metrics | Number | After #29 |
|---|---|---|
| Training: distance, climb, time, TSS, IF, calories, energy, temperature | 8 | Real |
| Average and normalized power, variability index | 3 | Real |
| Best power in watts | 16 | Real |
| Best power in W/kg, and the two weight metrics | 18 | #30 (Hillel) |
| Questionnaire | 9 | #40 |

**Until #30 and #40 are done, a request for one of those 27 metrics gets error 501 with "This metric is not available yet."**
Made-up values next to real ones would be worse. 501 is new, so it is added to the contract page.

**Hillel's #30 plugs in at one place:** it adds a function that gives each ride its W/kg values, and steps 2 to 4 stay the
same. He can start before this is merged, because only step 1 of this plan matters to him.

## Files

| File | Change |
|---|---|
| `src/velodrome/data/rules.py` | Bring back `clean_rides_cte()` and its limits from the archive, using Hillel's `ride_happened_sql()`; add the new limits |
| `src/velodrome/data/ride_values.py` | New: the SQL for each metric, and the query that reads the rides |
| `src/velodrome/data/summary.py` | New: rides to days, days to periods, band and top days |
| `src/velodrome/api/metrics.py` | `POST /api/summary` uses them. `GET /api/metrics` stays a sample (#44). |
| `docs/api-contract.md` | Mark the endpoint as real, and add 501 |
| Skill (`SKILL.md`) | Say that `clean_rides_cte()` is back, and add the new limits |

No change to the database, no new package, and no file written on the server.

## Steps

Each step ends with a short report, and waits for approval before the next.

1. **Clean rides:** the rules and the query, checked against `scripts/expected_totals.py`.
2. **Grouping:** the Python functions with their unit tests.
3. **Endpoint:** connect them, compare with the expected totals, measure the speed, update the docs, and open the PR.

## Testing

- **Unit tests (no database):** Monday weeks; a range across New Year; the last day; missing days; two rides on one day for
  each summary type; `count`; `band`; `top` with fewer than three days; the 501 answer; riders and series in the order
  of the request.
- **Integration tests (made-up rides, rolled back afterwards):** a ride stored twice (also when only the second copy has a time), metres and km, a planned workout, a
  ride late on the last day, a ride without power, each impossible value.
- **Against the answer key:** a test compares the endpoint with the functions of `scripts/expected_totals.py` for the
  checklist's three riders and periods. It prints no rider data, and is skipped where those riders don't exist (CI).
- **No file written:** the endpoint runs in an empty folder, which stays empty.
- **Speed:** 30 riders, one season, by day and by week. Target: under 1 second for the API, so that the chart stays under the
  3 seconds of #51. **Measured on the laptop, 2026-12-24:** 0.07 to 0.2 s by day or by week, about 0.4 s for ten years,
  0.06 s or less for one rider.
- **Commands:** `pytest`, `pytest -m integration`, and CI.

## Risks

| Risk | What we do |
|---|---|
| The answer key and the endpoint share a mistake | They share no code for cleaning or grouping |
| Laptops have rides only up to 2024 | The rules are tested with made-up rides. The plan was checked on the VM; a read-only check of the results can follow before the release. |
| Without a login anyone can call it | True for every endpoint until #24. Nothing is released before that. |
| #30 changes the same file | #30 needs only `ride_values.py`. Agree on it with Hillel after step 1. |
