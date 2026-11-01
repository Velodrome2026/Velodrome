# Database facts (checked 2026-11-01)

`NewVelodromeDatabase`, the only part kept from the old system. Read this before writing models,
migrations or queries. For how to get a local copy see [setup-local-db.md](setup-local-db.md).

- 36 tables. Most riders/teams come from ProCyclingStats for the whole peloton:
  `cyclists` 22,641 (only 80 with `tp_id`), `teams` 4,372 rows, `cyclists_teams` 96,948
  (rider × season × team, columns cyclist_id, season, team_id, cyclist_status, start_date, stop_date).
- Our team ids: 2523 Israel - Premier Tech (main team; links 2022–2026, 2025: 24, 2026: 27, all
  full-year dates that need correcting), 5034 Israel Cycling Academy (development team, 2020–2023 only),
  older: 2525, 2528, 2530. No team rows with NSN names yet.
- TP data: `workouts` 123,867 (Bike only, 64 riders, stops end of 2024; 2025: 36, 2026: 7),
  `workout_details` (one row per 60 samples, 2023+), `workouts_powers/_hrs/_speeds/_cadences`
  (one row per ride), `metrics` (daily, `athlete_id` = internal cyclist_id).
- Known problems: no UNIQUE on `workouts.workout_tp_id` (62 TP workouts duplicated, 65 extra rows);
  `workouts_hrs` has more rows than `workouts` and no FK; `normalized_workouts_powers` has ~11 rows
  per ride (to check).
