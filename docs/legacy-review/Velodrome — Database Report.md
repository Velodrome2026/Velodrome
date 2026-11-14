# Velodrome — Database Report

Oct 24, 2026 · @Hillel

## Summary

The database is online and reachable, but it has received no new training data since 31 Dec 2024. The SQL Server Express instance on the VM has run without interruption since 4 Oct 2026, and NewVelodromeDatabase answers queries normally. The only write in 2026 was a new admin user on 22 Oct 2026.

Freshness by source:

- **TrainingPeaks workouts and body metrics:** last row 2024-12-31.
- **Team Google Sheet:** last rows between Aug 2024 (rider questionnaires) and Feb 2025 (race results).
- **ProCyclingStats races:** last stage 2021-10-09.

Two things need attention before the database can be relied on again. There has been no backup since 2024-08-31, and the transaction log is 3.4 GB and still growing because the database is in FULL recovery mode with no log backups.

All figures come from read-only queries run in SSMS on the VM on 24 Oct 2026.

## Server and databases

One SQL Server instance hosts six Velodrome databases, and only NewVelodromeDatabase is in use. The instance is `ISE-NODEJS-W15\SQLEXPRESS`, SQL Server 2019 Express 64-bit, version 15.0.2000.5 (RTM, no cumulative updates). It runs with server collation Hebrew_CI_AS and two logins that matter: `velodrome` (SQL login used by the app) and `sa`. SQL Server Agent is stopped and disabled, so nothing on the server runs on a schedule.

| Database | State | Recovery | Data MB | Log MB | Last backup | Role |
|---|---|---|---|---|---|---|
| NewVelodromeDatabase | ONLINE | FULL | 1,416 | 3,464 | 2024-08-31 | Live app database |
| VelodromeDatabase | RESTORING | FULL | 456 | 1,288 | 2024-07-13 | Older copy, stuck mid-restore since Jul 2024 |
| VelodromeDataWarehouse | ONLINE | FULL | 8 | 72 | 2024-02-19 | 3 small fact tables (21–325 rows), last changed 2022 |
| VelodromeDB | ONLINE | FULL | 72 | 136 | never | 2021 prototype: 32K workouts, 32 riders |
| velodromeTestDB | ONLINE | FULL | 8 | 136 | never | 2021 test copy of the fact tables |
| VeloDB | ONLINE | SIMPLE | 8 | 8 | never | Empty |

NewVelodromeDatabase is 1.4 GB of data, well under Express's 10 GB per-database cap. Its log is 98% full (3,410 of 3,464 MB) and waits on `LOG_BACKUP`. Its files are named `NewVelodromeDatabase.mdf` but its logical file names are still `VelodromeDatabase`, a sign it was restored from that older database in July 2024. VelodromeDB and velodromeTestDB use SQL_Latin1_General_CP1_CI_AS while everything else is Hebrew_CI_AS, which breaks cross-database queries unless you add `COLLATE DATABASE_DEFAULT`.

## How to check the database is still active

A database is "active" only if all five checks pass: the service runs, the database is online, the app can log in, new data arrives, and backups are current. Run each query in SSMS on the VM (New Query, then F5). All are read-only.

1. **The service is running.** Expect `Running` for SQL Server (SQLEXPRESS). Today: Running, started 2026-10-04.

   ```sql
   SELECT servicename, status_desc, startup_type_desc, last_startup_time
   FROM sys.dm_server_services;
   ```

2. **The database is online and has room.** Expect `ONLINE`, data well under 10,240 MB (the Express cap), and a log that is not full. Today: ONLINE, 1,416 MB data, log 98% full.

   ```sql
   SELECT name, state_desc, recovery_model_desc, log_reuse_wait_desc
   FROM sys.databases WHERE name = 'NewVelodromeDatabase';
   USE NewVelodromeDatabase;
   SELECT name, size*8/1024 AS size_mb, FILEPROPERTY(name,'SpaceUsed')*8/1024 AS used_mb
   FROM sys.database_files;
   ```

3. **The app can reach it.** On the VM, run this from the `velodrome-master` folder; it uses the app's own `.env` and prints a row count, never the password. Expect a number, not an error. Then log in at velodrome.cs.bgu.ac.il.

   ```
   venv313\Scripts\python.exe -c "import os,sqlalchemy as sa;from dotenv import load_dotenv;load_dotenv('.env');e=sa.create_engine(os.environ['SQLALCHEMY_DATABASE_URI']);print(e.connect().execute(sa.text('SELECT COUNT(*) FROM workouts')).scalar())"
   ```

4. **New data is arriving.** This is the check that fails today. Expect the newest date in each source to be within the last day or two (workouts, metrics) or the last week (sheet tabs).

   ```sql
   USE NewVelodromeDatabase;
   SELECT 'workouts' AS source, MAX(workout_datetime) AS newest FROM workouts
   UNION ALL SELECT 'metrics', MAX(date_time) FROM metrics
   UNION ALL SELECT 'rider questionnaires', MAX(date_) FROM gs_rider_responses
   UNION ALL SELECT 'coach ratings', MAX(date_) FROM gs_coach_responses
   UNION ALL SELECT 'race results', MAX(date_) FROM gs_race_results;
   ```

5. **Someone is using it and backups exist.** `last_user_update` shows the last write since the service started; the backup query shows the last full backup. Today: last write 2026-10-22 (a user account), last backup 2024-08-31.

   ```sql
   SELECT DB_NAME(database_id) AS db, MAX(last_user_seek) AS last_read,
          MAX(last_user_update) AS last_write
   FROM sys.dm_db_index_usage_stats
   WHERE database_id = DB_ID('NewVelodromeDatabase') GROUP BY database_id;
   SELECT database_name, MAX(backup_finish_date) AS last_backup
   FROM msdb.dbo.backupset GROUP BY database_name;
   ```

To make checks 4 and 5 pass again, the nightly import has to be fixed, and the database needs a full backup followed by either regular log backups or a switch to SIMPLE recovery. Express has no SQL Agent, so a backup schedule would have to run from Windows Task Scheduler.

## Data model

**Everything hangs off cyclists and workouts; sheet data joins only by name**
*Main tables in NewVelodromeDatabase. Arrows run parent to child; dashed means no foreign key.*

```mermaid
flowchart TD
    cyclists["<b>cyclists</b><br/>22,636 rows; 55 ride"]
    cyclists_teams["<b>cyclists_teams</b><br/>96,897 roster rows"]
    teams["<b>teams</b><br/>4,372 team-seasons"]
    metrics["<b>metrics</b><br/>7,870 daily rows"]
    workouts["<b>workouts</b><br/>123,824 rides"]
    norm["<b>normalized powers</b><br/>1.33M rows, derived"]
    users["<b>users</b><br/>21 accounts"]
    layouts["<b>saved layouts</b><br/>charts, views, pinned"]
    details["<b>workout_details</b><br/>2.39M samples"]
    powers["<b>workouts_powers</b><br/>1 row per ride"]
    hrs["<b>workouts_hrs</b><br/>1 row per ride"]
    cad["<b>cadences, speeds</b><br/>1 row per ride each"]

    subgraph GS["Team Google Sheet tables (gs_) — no foreign keys: joined to cyclists by rider name, and only 62 of 90 questionnaire names match"]
        rider_responses
        coach_responses
        race_results
        rider_weights
        rider_illnesses
        rider_injuries
        rider_crashes
        rider_equipments
    end

    cyclists -- athlete_id --> metrics
    cyclists --> cyclists_teams
    teams --> cyclists_teams
    cyclists -- cyclist_id --> workouts
    workouts -.-> norm
    users --> layouts
    workouts -- workout_id --> details
    workouts -- workout_id --> powers
    workouts -- workout_id --> hrs
    workouts -- workout_id --> cad
    GS -.-> cyclists
```

*data model · foreign keys read from sys.foreign_keys, 24 Oct 2026*

Every TrainingPeaks table reaches a rider through `workouts.cyclist_id` or `metrics.athlete_id`. The eight sheet tables and `normalized_workouts_powers` have no foreign keys, and neither does `workouts_hrs` (it links to `workouts` by `workout_id` only by convention), so the database cannot enforce those links. The ProCyclingStats race tables (`stages`, `stages_results`) have no foreign key to `workouts`.

## Subjects to analyse and compare

The data supports nine subjects, and the strongest are training load and power, with 124K rides across 55 riders from 2008 to 2024. Every subject can be compared three ways: rider vs rider, rider vs his own past (season vs season, block vs block), and rider vs the team's reference power profile (p10–p90).

| Subject | Tables | Key measures | Coverage | Comparisons it supports |
|---|---|---|---|---|
| Training volume and load | `workouts` | distance, total_time, elevation_gain, tss_actual, IF, energy, calories | 2008–2024, 55 riders | Weekly and seasonal load per rider; load before a race vs result; build vs taper blocks |
| Power profile | `workouts_powers`, `normalized_workouts_powers` | best power 5 s → 3 h, in W and W/kg; NP, average power, VI; time in 6 power zones | 2008–2024 (none for 2019) | Rider type (sprinter vs climber) from the curve shape; season-on-season progression; vs percentile table |
| Heart rate | `workouts_hrs` | average, max, best 5 s → 3 h, time in 5 HR zones | ~53% of rides | Power-to-HR ratio as a fitness signal; HR drift on long rides |
| Cadence and speed | `workouts_cadences`, `workouts_speeds` | best cadence and speed per duration, speed zones | 2008–2024 | Pedalling style per rider; speed vs power on flat vs climbing rides |
| Ride detail | `workout_details` | per-sample power, HR, cadence, speed, GPS, temperature, L/R balance | 2023-02 → 2024-12, 39 riders | Intervals inside a ride; pacing; routes and climbs on a map |
| Environment and terrain | `workouts`, `stages` | temp_avg/min/max, elevation, time at 1,000–3,500 m altitude | 2008–2024 | Heat and altitude effect on power; altitude camps vs sea level |
| Wellness and recovery | `metrics`, `gs_rider_responses` | weight, HRV, sleep hours and quality, fatigue, mood, stress, travel hours | metrics 2021–2024 (40 riders); questionnaires 2021-12 → 2024-08 (90 names) | Sleep and fatigue vs next-day power; travel vs performance; weight trend |
| Health and incidents | `gs_rider_illnesses`, `gs_rider_injuries`, `gs_rider_crashes`, `gs_rider_equipments` | type of item, severity score, whether training was disrupted | 2021-12 → 2024-10, ~100 riders | Days lost per rider and season; load before an illness; most common injuries |
| Racing and coach view | `gs_race_results`, `gs_coach_responses`, `gs_rider_weights` | rank, UCI points, GC; race power and TSS; rider and DS ratings; weekly coach condition score; skinfolds, fat mass | races 2022-01 → 2025-02 (1,731 results, 372 races); coach 2022-09 → 2025-01; body tests 2019–2023 | Training before a race vs result; race power vs training power; coach rating vs measured form; body composition trend |

The `gs_` tables link to riders by **name**, not by ID (`rider_name` / `rider` = `cyclists.full_name`); only 62 of the 90 questionnaire names match a rider record exactly. Any analysis that joins sheet data to workouts needs a name-mapping table first.

Race results come in 11 UCI classes, led by 2.UWT (709 results, 133 races) and 2.Pro (215). The most frequent illnesses are allergies, sore throat and heavy fatigue; the most frequent injuries are left wrist, lower back and saddle sores.

## Coverage over time

**Workouts peaked in 2020 and fell by almost half as tracked riders dropped**
*Rides per year in workouts, with riders who logged at least one ride; 2005–2009 (357 rides) left out.*

The original chart labels ride counts only for 2010 (542), 2020 (15,313, the peak) and 2024 (8,391). Other years are shown as bars without values; 2019 is annotated "rides recorded but no power data".

| Year | 2010 | 2011 | 2012 | 2013 | 2014 | 2015 | 2016 | 2017 | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Rides | 542 | | | | | | | | | | **15,313** | | | | **8,391** |
| Riders | 7 | 12 | 13 | 16 | 24 | 27 | 33 | 36 | 37 | 37 | 45 | 45 | 44 | 29 | 30 |

*workouts table, NewVelodromeDatabase · 2010–2024 · queried 24 Oct 2026*

The best-covered years are 2017–2022, with more than 10,000 rides and 36–45 riders each. Self-reported wellness covers 2022–2023 best (about 11,800 questionnaire answers a year), and device metrics such as HRV and sleep are densest in 2024 (about 2,500 rows).

## Data quality

The biggest trap is that `workouts.distance` changed units in April 2023: it is in **metres** up to March 2023 (average ~92,000 per ride) and in **kilometres** from April 2023 (average ~92). Any distance total across that date is wrong by a factor of 1,000 unless it is normalised first.

| Issue | Size | What to do |
|---|---|---|
| Distance unit change, Apr 2023 | All 14,611 rides from 2023-04 on | Divide pre-April-2023 values by 1,000, or fix the column once |
| No average power | 22,850 rides (18%) | Exclude from power analysis; usually rides without a power meter |
| No 20-minute best power | 61,678 rides (50%) | Normal for rides shorter than 20 min; filter by duration |
| No heart-rate data | 58,010 rides (47%) | Use HR metrics only where present |
| No power data at all in 2019 | Every 2019 ride | A whole season missing from the power tables; check the import for that year |
| Outlier power | Best 20-min of 1,085 W in 2022 (typical max ~450 W) | Cap or flag values outside a plausible range |
| Duplicate TrainingPeaks IDs | 52 IDs on more than one ride | De-duplicate on `workout_tp_id` before counting |
| Sheet riders not matched | 28 of 90 questionnaire names | Build a name → `cyclist_id` mapping table |
| Inconsistent labels | e.g. "Sore Throat" and "soreThroat", "Heavy Fatigue" and "heavyFatigue" | Normalise case and spacing before grouping |
| Rider class mostly empty | 30 of 22,636 riders (GC, RLR, SPR) | The UI's class filter has almost nothing behind it |
| Thin November 2024 | 77 rides vs ~750 in a normal month | Likely a gap in the import, not low training |
| Roster stops at 2024 | No Israel – Premier Tech roster rows for 2025 or 2026 | Riders for new seasons must be added before new data can be imported |

`cyclists` holds 22,636 riders, but only 65 have a TrainingPeaks ID and 55 have any workouts; the rest are the ProCyclingStats peloton. For team analysis, filter to riders with a `tp_id` or with workouts.

## Table reference

NewVelodromeDatabase has 36 tables, 1 view (`workouts_report`) and 1 stored procedure (`FillNormalizedWorkoutPowers`, which builds `normalized_workouts_powers` from workouts, powers and weights). Ten tables are empty. Row counts are from 24 Oct 2026.

| Table | Rows | MB | Primary key | Holds |
|---|---|---|---|---|
| workout_details | 2,388,898 | 277 | w_id, mil_s_offset | Per-sample ride data, 14 columns |
| normalized_workouts_powers | 1,334,085 | 869 | none | Power per ride in W and W/kg with weight, 83 columns; no index |
| workouts_hrs | 124,390 | 25 | workout_id | HR summary, bests and zones, 38 columns |
| workouts | 123,824 | 71 | workout_id | Ride summary, 54 columns |
| workouts_powers | 123,761 | 43 | workout_id | Power summary, bests and zones, 41 columns |
| workouts_speeds | 123,761 | 47 | workout_id | Speed summary, bests and zones, 45 columns |
| workouts_cadences | 123,761 | 11 | workout_id | Cadence bests, 19 columns |
| cyclists_teams | 96,897 | 7 | cyclist_id, season, team_id, cyclist_status | Roster rows with start and stop dates |
| gs_rider_responses | 32,305 | 6 | rider_name, date_ | Daily wellness questionnaire |
| cyclists | 22,636 | 4 | cyclist_id | Riders, with tp_id, pcs_id, weight, height |
| stages | 8,935 | 3 | stage_id | Race stages with profile and terrain, 41 columns |
| metrics | 7,870 | 3 | athlete_id, date_time | TrainingPeaks daily metrics, 45 columns (WHOOP, Garmin, HRV4Training) |
| gs_rider_illnesses | 4,898 | 0.5 | date_, rider_name, item | Illness reports |
| gs_rider_injuries | 4,743 | 0.6 | date_, rider_name, item | Injury reports |
| teams | 4,372 | 1 | team_id | Team per season, with PCS links |
| gs_coach_responses | 4,118 | 0.6 | date_, coach, rider | Weekly coach condition rating |
| stages_results | 1,896 | 0.1 | stage_id | Stage finish times |
| gs_race_results | 1,731 | 2 | date_, race, rider | Race results with power and ratings, 80 columns |
| gs_rider_equipments | 517 | 0.1 | date_, rider_name, item | Equipment problems |
| gs_rider_weights | 383 | 0.2 | name, date_of_test, body_mass | Skinfold and body-composition tests, 33 columns |
| gs_rider_crashes | 341 | 0.1 | date_, rider_name | Crash reports |
| users | 21 | 0.1 | id | App users: 3 admin, 13 coach, 5 guest |
| coaches | 17 | 0.1 | coach_id | Coach contacts |
| charts, views, pinned_cyclists | 5, 2, 4 | 0.5 | id | Saved user layouts as JSON text |

Empty: `users2cyclists`, `workout_speeds` (a duplicate of `workouts_speeds`), `gs_rider_responses_v2`, `teams_in_stages`, `teams_stages_results`, `cyclists_nrs_by_seasons`, `cyclists_stages_results`, `cyclists_stats`, `tp_weights`, `sysdiagrams`.
