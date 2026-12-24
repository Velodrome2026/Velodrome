# Ride tables (TrainingPeaks)

> Code names below (`velodrome.data.*` functions, `src/velodrome/api/*`, `/api/...` addresses) point to the
> first version of the app, removed on 2026-12-24 and kept in the git tag `archive/app-v1-2026-12-24`.
> The definitions and rules still hold. `velodrome.data.names` and `velodrome.data.identity` still exist, and
> `velodrome.data.rules.clean_rides_cte()` is back, with a column per ride metric (`duration_h`, `distance_km`, `tss`).

## dbo.workouts
- **Grain**: one row per ride (bike only). **Business key**: `workout_tp_id` (not unique: 52 stored
  twice). **Id**: `workout_id`.
- **Rows**: 123,824, 2005-01-25 to 2024-12-31, 55 riders.
- **Key columns**: `cyclist_id`, `workout_datetime`, `workout_title`, `total_time` (hours),
  `distance` (metres or km, see rules), `elevation_gain` (m), `tss_actual`, `[IF]`, `energy` (kJ,
  missing from 2023), `temp_avg`, `tss_calculation_method`, `stage_id` (<1%, race link).
- **Always empty**: `workout_strava_id`, `workout_city_start`, `cyclist_mass`, altitude bands
  (`_1000_to_1500_m` …), `intensity`, `training_load`, `relative_effort`, `hidden`, `locked`.

## Per-ride detail tables (join on `workout_id`)
| Table | Holds | Notes |
|---|---|---|
| `workouts_powers` | avg, max, normalized power; best power 5 s – 3 h; time in 6 zones | best-power 77–84% filled from 2022, 0–26% in 2019–2021; impossible max/avg values exist |
| `workouts_hrs` | avg, max HR; best HR per duration; 5 zones | no HR at all in 2023–2024; 629 orphan rows |
| `workouts_speeds` | avg, max speed; best speed; 7 zones | |
| `workouts_cadences` | best cadence per duration | |
| `workout_details` | one row per minute: power, L/R power, HR, cadence, speed, GPS, altitude | key `w_id` = `workout_id` (clustered index `w_id, mil_s_offset`); 2023–2024 only; 13,283 rides. See below |
| `normalized_workouts_powers` | ~11 rows per ride | unexplained grain: don't use until checked |

## workout_details in detail

- One row per minute of **elapsed** time: `mil_s_offset` in ms (steps of 60,000; 61–64 s gaps are
  pauses), so the last offset exceeds `total_time` when the rider stopped.
- `distance` cumulative metres; `speed` m/s (×3.6 for km/h); `elevation` metres (−411 m is real:
  the Dead Sea); `temperature` °C.
- Zeros: 0 W and 0 rpm minutes are real (coasting); 0 bpm is a dropout. GPS has no 0,0 points.
- `power_balance` is the right leg's share; use `power_left / (power_left + power_right)` for left.
- **Heart rate**: present in the minute rows for ~75% of 2023–2024 rides although `workouts_hrs` has
  none. Use `rules.stream_hr_apply()` (per-ride OUTER APPLY: a team season in ~0.4 s; a grouped CTE
  joined back took 7 s).
- Privacy: routes are shown in full, start and end included (`docs/acceptance-checklist.md`, line 9.2, decided
  2026-12-24). The first version removed GPS within 1 km of both. Rides often start at home: treat GPS as sensitive.

## Sample queries

```sql
-- A rider's season totals, cleaned
WITH rides AS (/* velodrome.data.rules.clean_rides_cte(
    "w.cyclist_id = :id AND w.workout_datetime >= :start AND w.workout_datetime < :end") */)
SELECT COUNT(*) AS rides, SUM(duration_h) AS hours, SUM(tss) AS tss, SUM(distance_km) AS km FROM rides;

-- Season best 20-minute power per rider
SELECT w.cyclist_id, MAX(p.power_20_minutes) AS best_20min
FROM dbo.workouts AS w JOIN dbo.workouts_powers AS p ON p.workout_id = w.workout_id
WHERE w.workout_datetime >= :start AND w.workout_datetime < :end AND p.power_20_minutes > 0
GROUP BY w.cyclist_id;
```

## Rides uploaded twice (`src/velodrome/api/data_quality.py`)

- Besides copies with the same `workout_tp_id` (55, dropped), the same ride can be stored under two
  TrainingPeaks ids: same rider, starts at most 15 minutes apart, ride times within 10%. 1,224 such
  pairs (most in 2013–2014), 1,001 of them exact (same start, time and distance). **The app counts
  both**; whether to drop exact copies is an open team decision (Data quality page).
- 6,137 rows are plans never ridden (no time, power or minute data); 5,950 rows have `total_time`
  NULL, so write `(total_time IS NULL OR total_time <= 0)`, never `NOT (total_time > 0)`.
