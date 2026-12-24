# Plan: power per kilogram, from one weight rule (issue #30)

**For:** Roii, who builds #30, and the owners of the tasks that use W/kg: #32, #37, #38, #41.
**Status:** approved by Roii on 2026-12-24. Steps 1 and 2 are written; no pull request yet.

**Sources:** issue #30; `docs/acceptance-checklist.md` ("Rules kept from the old app"); the old app's code on the VM
(`metrics_repository.py`, `workouts.py`) and its public JavaScript; the archived first version, tag
`archive/app-v1-2026-12-24` ("archive"). "Laptop" and "VM" mark read-only queries on 2026-12-24. The VM was not changed.

## Goal

`POST /api/summary` returns real values for the 16 W/kg metrics and the 2 weight metrics. One function decides a rider's
weight for a ride, and every W/kg value in the app uses it. After this, 45 of the 54 metrics are real; the other 9 are
the questionnaire (#40).

## The weight rule (as in the old app)

For each ride, the first of these that exists:

1. The mean of the last three weigh-ins in the four weeks before the ride's start.
2. The latest weigh-in before the ride, of any age.
3. The ProCyclingStats profile weight (`cyclists.pcs_weight`). The answer then says `uses_profile_weight: true`.
4. Otherwise no weight: W/kg is `null`, and watts stay.

- W/kg is worked out per ride, before rides are combined into days. So a best W/kg is the best ride by W/kg, which isn't
  always the ride with the most watts.
- `uses_profile_weight` is true when any ride behind the series uses the profile weight.
- A weight outside 45 to 100 kg is ignored (skill). There is one since 2020: 42.65 kg (VM).

The archive's rule (nearest weigh-in within 60 days, also after the ride) is not used.

### Where the weights of rides with power come from (VM)

| Year | Rides | Within 4 weeks | Older, up to a year | Over a year old | Profile | No weight |
|---|---|---|---|---|---|---|
| 2024 | 9,704 | 4,716 | 3,255 | 611 | 998 | 124 |
| 2025 | 7,696 | 4,462 | 2,590 | 81 | 86 | 477 |
| 2026 | 8,773 | 5,423 | 2,373 | 0 | 70 | 907 |

**Rides without a weight in 2026:** 907 rides of 6 riders (VM). 33 of the 35 riders with power data in 2026 have a weigh-in;
2 have none, and 4 more have rides before their first one and no profile weight. The importer didn't lose them: in the
TrainingPeaks answers it saved on the VM, one of the two has an empty weight in every entry, and the other has no entries. For most new riders, the import of measurements starts on 2025-12-25, so an
older weigh-in could still be in TrainingPeaks (not checked).

Until they have a weight, their W/kg is empty for those rides. In the old app's code, a missing weight there raises an
error, so one such rider would stop the whole request (read in the code, not tried). The old collector filled `pcs_weight`
of new riders with the weight from their TrainingPeaks profile (`tp_collector.py`); the new importer doesn't. Doing that
again is a separate task, because it changes the importer and the VM's data.

## The two weight metrics

| Metric | Old name | What it shows |
|---|---|---|
| `weight_kg` | "Daily weight measurements" | The weigh-ins of each day |
| `ride_weight_kg` (was `profile_weight_kg`) | "Weight over time" | The weight used for each ride's W/kg |

- **Rename:** the contract calls the second one "Weight (ProCyclingStats profile)". The old app overwrote that column with
  the weight it used, so its chart never showed the plain profile weight. Nothing uses the key yet.
- **`weight_kg` on days without a ride:** the old app dropped these weigh-ins. We show them: 371 of 3,503 weigh-in days
  since 2024 (VM).

## Limits for best power

Before this task the only limit was 2,500 W for every duration, so a 3-hour best of 997 W passed and would have topped the Best Powers chart. The
archive has a limit per duration, about 25% above the team's 99.9th percentile:

| 5 s | 10 s | 12 s | 20 s | 30 s | 1 min | 2 min | 5 min |
|---|---|---|---|---|---|---|---|
| 2,100 | 1,850 | 1,750 | 1,500 | 1,300 | 1,050 | 800 | 670 |

| 6 min | 10 min | 12 min | 20 min | 30 min | 1 h | 1.5 h | 3 h |
|---|---|---|---|---|---|---|---|
| 640 | 600 | 580 | 560 | 540 | 480 | 460 | 430 |

They change only 11 of 59,586 rides since 2020 (laptop), in watts and in W/kg. The old app had no limits. The archive's
second check (a longer duration may not beat a shorter one) is left out: it would drop values on 7% of the rides.

## Files

| File | Change |
|---|---|
| `src/velodrome/data/weight.py` | New: the weight rule as a plain function, and the queries for weigh-ins and profile weights |
| `src/velodrome/data/ride_values.py` | Adds W/kg and the used weight to the rides; #32, #38 and #41 can use it too |
| `src/velodrome/data/rules.py` | The best-power limit per duration |
| `src/velodrome/data/metrics.py` | The rename |
| `src/velodrome/api/metrics.py` | Weigh-ins as a series, `uses_profile_weight`; 501 only for the questionnaire |
| `scripts/expected_totals.py` | The new power limits. Its weight rule is already this one. |
| `frontend/openapi.json`, `frontend/src/api-types.ts` | Generated again after the rename |
| `docs/api-contract.md`, the data skill | 501, the rename, the weight rule and the limits |
| `docs/plans/ride-summary-plan.md` | It names Hillel as the owner of #30; correct that |

No change to the database and no new package.

## Steps

Each step ends with a short report, and waits for approval before the next.

1. **Weight and limits:** the weight rule with its tests, the best-power limits, and the same limits in the answer key.
2. **Endpoint:** the 18 metrics, the rename and the docs; compare with the answer key; measure the speed.
3. **Review and PR**, when Roii says so.

## Testing

- **Unit tests (no database):** four weigh-ins in four weeks (only the last three count); exactly four weeks before; an old
  weigh-in; a weigh-in after the ride, also on the same day; only a profile weight; no weight; an impossible weight.
- **Endpoint:** the best W/kg is on another ride than the best watts; `uses_profile_weight` true, false and `null`; a
  weigh-in on a day without a ride; watts and W/kg in one request; the questionnaire still gives 501.
- **Same W/kg everywhere:** the day, week and range answers give the same best for one ride.
- **Integration tests (made-up data, rolled back):** weigh-ins and a profile weight in the database, for two riders at once.
- **Against the answer key:** best W/kg for 5 s, 1 min, 5 min and 20 min, for the checklist's three riders and periods.
  Rider 2581 has only an old weigh-in.
- **Speed:** 30 riders, one season, 10 W/kg durations. Target: under 1 second. Reading all 3,185 weigh-ins takes 0.02 s
  (laptop). **Measured on the laptop, 2026-12-24:** 0.2 s for the 10 durations, 0.1 s for the two weight metrics by day.
- **Commands:** `pytest`, `pytest -m integration`, the frontend checks, and CI.

## Risks

| Risk | What we do |
|---|---|
| A very old weigh-in gives a wrong W/kg | Kept, as in the old app. No ride in 2026 uses one over a year old. |
| The answer key and the endpoint share a mistake | They share no code for the weight rule |
| #32, #38 or #41 work out their own W/kg | They use `ride_values.py`; the contract page says so |
| Someone already uses `profile_weight_kg` | Only the generated types have it (searched on 2026-12-24). The pull request names the change. |
