# Metrics

All ride metrics use the cleaned rides from `velodrome.data.rules.clean_rides_cte` (see SKILL.md).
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

### Fitness, fatigue, form (training load) — planned, Step 10
- **Fitness (CTL)**: 42-day exponentially weighted average of daily TSS.
- **Fatigue (ATL)**: 7-day exponentially weighted average of daily TSS.
- **Form (TSB)**: yesterday's fitness − yesterday's fatigue.
- Daily TSS = sum of cleaned TSS per rider per calendar day (0 on days without rides).

### Power curve (season bests)
- Per ride, keep a best-power value only if it is under the duration's ceiling
  (`velodrome.data.power.MAX_BEST_W`, ~25% above the team's 99.9th percentile) and not more than 2%
  above the last kept shorter duration (`clean_curve`): 7% of rides break the mean-max rule.
- Season best per duration = the highest kept value across the season's rides, with its ride and date.
- Team band: each roster rider's season best W/kg per duration, then p25/p50/p75 across riders
  (at least 5 riders).

### W/kg
- Power ÷ the weight measured nearest that ride (`metrics.weight_in_kilograms`, 45–100 kg, within
  60 days, same-day readings averaged), else `cyclists.pcs_weight`. Say which one was used
  (`Weights.at`). Every team rider since 2019 has at least a profile weight; measured weights start
  in 2021.
