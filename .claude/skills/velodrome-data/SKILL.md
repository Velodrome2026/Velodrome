---
name: velodrome-data
description: "Velodrome data context for NewVelodromeDatabase (SQL Server / T-SQL): who counts as a team rider, how riders link across tables, cleaning rules for rides, metric definitions, and query patterns. Use before writing any SQL, API endpoint or analysis over this database: (1) rosters and riders per season, (2) rides, power, heart rate and training load, (3) wellness and team-form (gs_*) data, or any question about what the data means or how complete it is."
---

# Velodrome data

Read-only analytics over `NewVelodromeDatabase`, a copy of the old system's SQL Server database
(locally: Docker, see `docs/setup/local-db.md`). Data runs to 31 Dec 2024; the importer adds newer
rides later. Rules for changing anything: `CLAUDE.md` (schema only via Alembic; never write without
asking).

Full table list and row counts: `docs/data/database.md`. What is filled, per table, year and column:
`docs/data/data-inventory.md` (regenerate with `python -m velodrome.db.inventory`).

## SQL dialect: SQL Server (T-SQL)

- `TOP n`, not `LIMIT`; `DATEFROMPARTS(y, m, d)`; `CAST(x AS date)` to drop the time.
- **No aggregate over a subquery or EXISTS**: `SUM(CASE WHEN EXISTS (...) ...)` and
  `COUNT(DISTINCT CASE WHEN x IN (SELECT ...) ...)` fail (error 130). Join a CTE instead.
- `PERCENTILE_CONT` is a window function only (`... WITHIN GROUP (ORDER BY x) OVER (PARTITION BY ...)`).
- Collation is `Hebrew_CI_AS` (case-insensitive). Use `COLLATE Latin1_General_CS_AS` to compare case.
- Quote odd column names: `[IF]`, `[rank]`, `[time]`, `_5S`.
- Filter dates as ranges (`>= :start AND < :end`), not `YEAR(col) = :y`, so indexes can be used.
- From Python: `velodrome.db.get_engine()`, parameters as `:name` with `sqlalchemy.text`.

## Entity disambiguation

**"Rider"** means a row in `dbo.cyclists` (`cyclist_id`). It links to:
- rides: `workouts.cyclist_id`
- wellness: `metrics.athlete_id` (**this is `cyclist_id`, not the TrainingPeaks id**)
- roster: `cyclists_teams.cyclist_id`
- TrainingPeaks: `cyclists.tp_id` (only for the import; other tables never use it)
- team forms (`gs_*`): **by typed name only** (`rider_name` / `rider` / `name`), 253 spellings for
  about 55 riders. Never join gs_* to riders by name directly: use `velodrome.data.names.name_map()`
  (the reviewed `rider_names.csv`, docs/data/rider-names.md).
- some riders have two `cyclist_id`s: read the roster through `velodrome.data.identity.team_roster_sql()`.

**"The team" / "team riders in a season"** means the **roster**: `cyclists_teams` rows for our team
ids in that season. **Not** "riders with rides": TrainingPeaks also holds rides from before a rider
joined (52,679 rides, about 43% of all). Team ids by role: `src/velodrome/teams.py`.

**"Ride" / "workout"**: one row in `workouts`, but count by `workout_tp_id` (52 rides are stored twice).

Details: [references/entities.md](references/entities.md).

## Standard rules (apply unless told otherwise)

Apply all of these to rides. For ride and power values, use `velodrome.data.ride_values.read_rides()`, or
`velodrome.data.rules.clean_rides_cte(where)` inside your own SQL: they apply the rules for copies, planned workouts,
units and impossible values. Heart rate, race titles and the `nation` fix are not back in the code yet; their first
version (`power_and_hr_columns()`, `is_race_title`) is in the git tag `archive/app-v1-2026-12-24`.

| Rule | Why |
|---|---|
| One row per `workout_tp_id` (keep the copy with a ride time, then with power, then the lowest `workout_id`; copies can be on different days) | 55 duplicate rows |
| A ride needs a time, power or minute data | ~8% of rows are planned workouts never ridden (2,285 in 2022–2024) |
| `total_time` (hours) only if `> 0 AND <= 12` | a few impossible values |
| `tss_actual` only if `> 0 AND <= 1000` | values up to 6,790 |
| `distance > 1000` is metres, else km | metres to 2022, mixed in 2023, km in 2024 |
| Join `workouts_hrs` from `workouts` | `workouts_hrs` has 629 orphan rows |
| One wellness value per rider-day | 795 rider-days have several `metrics` rows |
| `nation` "Great Britian" → "Great Britain" | typo in `cyclists` (2 riders) |
| Climbing `elevation_gain` only if `>= 0 AND <= 8000` | 130 rides above 10,000 m (old years) |
| `[IF]` only if `> 0 AND <= 1.6` | 41 rides above 1.6 |
| Avg power `> 0 AND <= 600`, NP `> 0 AND <= 700`, avg HR `60–210` | a few impossible values |
| Best power only up to the limit of its duration (`BEST_POWERS` in `data/rules.py`: 5 s 2,100 W, 20 min 560 W, 3 h 430 W) | sensor errors, such as 997 W for 3 hours; 11 rides since 2020 |
| `temp_avg`, `temp_min`, `temp_max` only if `-20 to 50` | a highest temperature of up to 100, also in 2025 and 2026 |
| `calories` and `energy` only if `> 0 AND <= 12,000` | energy up to 117 million kJ |
| A ride is a race only if its title says so (`is_race_title`) | no race flag: tags stop in 2022, 6 rides link to a stage; "pre race activation" is training |

Missing is not zero: return `NULL`/`None` and show "–" or "No data", never 0.
Race counts from titles are incomplete (about 40% of riders title their race days): mark races,
don't count them. Real race days: `gs_race_results` after name matching.

## Key facts about coverage

| Data | Coverage |
|---|---|
| Rides | 2005–2024; team rosters 2015–2024 (30 riders in 2023 and 2024) |
| TSS | about 90% of rides, every year |
| Power curve (best 5 s – 3 h) | 77–84% of rides from 2022; 0% in 2019, 15% in 2020 |
| Heart rate | ride summaries: **0% in 2023–2024**, 41–68% before; but the minute data has heart rate for ~75% of 2023–2024 rides (`stream_hr_apply`) |
| 1-minute streams (`workout_details`) | 2023–2024 only, about 30 riders |
| Wellness (`metrics`) | 2021–2024, 21–30 riders, each field 15–80% filled |
| Team forms (`gs_*`) | Dec 2021 – 2024 (race results to Feb 2025) |

## Knowledge base

| Topic | File |
|---|---|
| Riders, teams, roster, ids | [references/entities.md](references/entities.md) |
| Metrics: rides, hours, TSS, coverage, fitness/fatigue/form | [references/metrics.md](references/metrics.md) |
| Roster tables | [references/tables/roster.md](references/tables/roster.md) |
| Ride tables | [references/tables/rides.md](references/tables/rides.md) |
| Wellness | [references/tables/wellness.md](references/tables/wellness.md) |
| Team forms (gs_*) | [references/tables/team-forms.md](references/tables/team-forms.md) |
