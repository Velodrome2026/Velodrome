# Ride tables (TrainingPeaks)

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
| `workout_details` | one row per minute: power, L/R power, HR, cadence, speed, GPS, altitude | key `w_id` = `workout_id`; 2023–2024 only; 13,283 rides |
| `normalized_workouts_powers` | ~11 rows per ride | unexplained grain: don't use until checked |

## Sample queries

```sql
-- A rider's season totals, cleaned
WITH rides AS (/* velodrome.data.rules.clean_rides_cte(
    "w.cyclist_id = :id AND w.workout_datetime >= :start AND w.workout_datetime < :end") */)
SELECT COUNT(*) AS rides, SUM(hours) AS hours, SUM(tss) AS tss, SUM(distance_km) AS km FROM rides;

-- Season best 20-minute power per rider
SELECT w.cyclist_id, MAX(p.power_20_minutes) AS best_20min
FROM dbo.workouts AS w JOIN dbo.workouts_powers AS p ON p.workout_id = w.workout_id
WHERE w.workout_datetime >= :start AND w.workout_datetime < :end AND p.power_20_minutes > 0
GROUP BY w.cyclist_id;
```
