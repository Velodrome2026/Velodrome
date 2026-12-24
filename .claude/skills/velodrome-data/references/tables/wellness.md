# Wellness (dbo.metrics)

> Code names below (`velodrome.data.*` functions, `src/velodrome/api/*`, `/api/...` addresses) point to the
> first version of the app, removed on 2026-12-24 and kept in the git tag `archive/app-v1-2026-12-24`.
> The definitions and rules still hold. `velodrome.data.names` and `velodrome.data.identity` still exist.

- **Grain**: one row per rider × measurement time (`athlete_id` = `cyclist_id`, `date_time`).
  Several rows per day happen (795 rider-days): aggregate to one value per rider-day.
- **Rows**: 7,870, 2021-01-07 to 2024-12-31, 40 riders (21–30 per year).
- **Useful columns** (share filled): `HRV` (51%), `sleep_hours` (53%), `pulse` = resting HR (64%),
  `weight_in_kilograms` (40%), `time_in_deep/light/rem_sleep` and `total_time_awake` (44%),
  `number_times_woken` (37%), `SPO2` (8%), `BMI`, `percen_fat`, `muscle_mass` (6%).
- **Rules** (`velodrome.data.wellness`): one value per rider-day (several readings are averaged);
  resting HR 30–90, sleep 2–14 h, weight 45–100 kg, SpO2 80–100; sleep_hours = deep + light + REM.
- **HRV scales differ by app**: HRV4Training ~10 (log scale), WHOOP ~140, others in ms; some riders
  mix apps. Per rider-season keep the majority scale (`keep_main_hrv_scale`); never compare HRV
  between riders.
- **Text scales** (`Fatigue`, `mood`, `motivation`, `sleep_quality`, `soreness`, `stress`, …): under 5%
  filled, varied wording. The daily questionnaire (`gs_rider_responses`) is the better source.
- **Always empty**: `blood_glucose`, `BMR`, `diastolic`, `systolic`, `steps`, `hydration_level`,
  `insulin_*`, `menstruation`, `restwise_score`, `RMR`, `urine_color`, `water_consumption`.

```sql
-- One row per rider-day: average the numbers measured that day
SELECT athlete_id AS cyclist_id, CAST(date_time AS date) AS day,
       AVG(NULLIF(HRV, 0)) AS hrv, AVG(NULLIF(sleep_hours, 0)) AS sleep_hours,
       AVG(NULLIF(CAST(pulse AS float), 0)) AS resting_hr, AVG(NULLIF(weight_in_kilograms, 0)) AS weight_kg
FROM dbo.metrics
WHERE athlete_id = :id AND date_time >= :start AND date_time < :end
GROUP BY athlete_id, CAST(date_time AS date);
```
