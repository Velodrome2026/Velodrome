# Metrics

> Code names below (`velodrome.data.*` functions, `src/velodrome/api/*`, `/api/...` addresses) point to the
> first version of the app, removed on 2026-12-24 and kept in the git tag `archive/app-v1-2026-12-24`.
> The definitions and rules still hold. `velodrome.data.names` and `velodrome.data.identity` still exist, and
> `velodrome.data.rules`, `ride_values`, `weight`, `summary` and `benchmarks` are the new app's.

All ride metrics use the cleaned rides (the rules in SKILL.md).
A season is the calendar year.

### Rides
- **Definition**: number of distinct rides.
- **Formula**: `COUNT(*)` over cleaned rides (one per `workout_tp_id`).
- **Check**: equals `COUNT(DISTINCT workout_tp_id)` from `workouts` for the same riders and dates
  (reconciled for 2020, 2022, 2024: exact match).

### Hours
- **Formula**: `SUM(hours)`, where hours = `total_time` if `> 0 AND <= 12`, else NULL.
- **Typical**: about 700–900 hours per rider per season (2024: 22,136 h for 30 riders).

### TSS (training stress)
- **Formula**: `SUM(tss)`, where tss = `tss_actual` if `> 0 AND <= 1000`, else NULL.
- **Caveat**: about 10% of rides have no TSS; sums undercount slightly. `tss_calculation_method`
  shows whether TSS came from power, heart rate or was estimated.

### Distance (km)
- **Formula**: `distance / 1000.0` when `distance > 1000`, else `distance`.

### Coverage (how much data exists)
- **Power curve share**: rides with `workouts_powers.power_20_minutes > 0` ÷ rides.
- **Heart rate share**: rides with `workouts_hrs.hr_average > 0` ÷ rides.
- **Wellness days**: distinct days in `metrics` with any of `HRV`, `sleep_hours`, `pulse`,
  `weight_in_kilograms` > 0.
- Shown as good ≥ 70%, partial 30–70%, low < 30% (for showing gaps, not judging riders).

### Fitness, fatigue, form (training load)
- Code: `velodrome.data.load.daily_load`, API `/api/riders/{id}/training-load`.
- **Fitness (CTL)** and **Fatigue (ATL)**: `value_today = value_yesterday + (TSS_today − value_yesterday) / 42` (7 for fatigue).
- **Form (TSB)**: yesterday's fitness − yesterday's fatigue.
- Daily TSS = sum of the day's cleaned rides; days without rides are 0. Computed from 120 days before
  the season so January doesn't start at zero (if the rider has no rides then, it does: say so).
- Missing TSS: rides with a time get `hours × the rider's median TSS per hour` in the period, marked
  estimated. (IF can't help: rides missing TSS have no IF either.)
- Form zones (TrainingPeaks' bands): very tired < −30 ≤ building < −10 ≤ neutral < 5 ≤ fresh < 25 ≤ losing fitness.
- Real pro values: season peaks around 150–175 (e.g. a grand tour or a winter block).

### Power curve (season bests)
- Per ride, keep a best-power value only if it is under the duration's ceiling
  (`BEST_POWERS` in `velodrome.data.rules`, ~25% above the team's 99.9th percentile). The first app also
  dropped a value more than 2% above the last kept shorter duration (7% of rides); the new app doesn't.
- Season best per duration = the highest kept value across the season's rides, with its ride and date.
- Team band: each roster rider's season best W/kg per duration, then p25/p50/p75 across riders
  (at least 5 riders).

### W/kg
- Power ÷ the rider's weight for that ride (`RiderWeights.for_ride()` in `data/weight.py`; the old app's rule): the
  mean of the last three TrainingPeaks weigh-ins (`metrics.weight_in_kilograms`, 45–100 kg) in the four weeks before
  the ride, else the latest one before it, of any age.
- Else the profile weight, `cyclists.pcs_weight` (ProCyclingStats, copied once, often a few kg off). Say so when it was
  used. A rider without any weight has no W/kg: 10% of the 2026 rides with power on the VM (2026-12-24).
- Take W/kg from `velodrome.data.ride_values.read_rides()`; don't divide yourself.
- Not used: the body-composition sheet (`gs_rider_weights`). Surname-only names and filled-down test
  dates mean a test can't be tied to a rider reliably.

### Percentile (benchmark levels)
- A percentile (10, 25, 50, 75, 90) is a fixed level of best power per duration, in W and W/kg:
  `BENCHMARKS` in `velodrome.data.benchmarks`, copied from the old app. It is not worked out from the team's
  data, so don't describe it as a rider's place on the team.
- A rider reaches a level when the best power is above it, not equal to it.
