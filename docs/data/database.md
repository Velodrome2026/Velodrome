# Database: NewVelodromeDatabase

The only part kept from the old Velodrome. Read this before writing models, migrations or queries.
How to get a local copy: [setup/local-db.md](../setup/local-db.md).

Server: SQL Server 2019 Express on the VM (`ISE-NODEJS-W15\SQLEXPRESS`). Locally: SQL Server 2022 Express
in Docker. Server and database collation: `Hebrew_CI_AS`. Numbers below were checked on 2026-11-01.

## Where the data comes from

| Source | Tables | Covers | Status |
|---|---|---|---|
| ProCyclingStats (whole peloton) | `cyclists`, `teams`, `cyclists_teams`, `stages`, `stages_results` | All pro riders and teams, rosters since 1946, races 2015–2021 | Not updated since ~2022 |
| TrainingPeaks (our riders) | `workouts`, `workout_details`, `workouts_powers`, `workouts_hrs`, `workouts_speeds`, `workouts_cadences`, `metrics` | Rides and daily metrics | **Stops at 2024-12-31** (this is the gap to fill) |
| Google Sheet "BGU Data" (team forms) | `gs_*` (9 tables) | Rider questionnaires, illnesses, injuries, race results | Mostly ends 2024 |
| Accounts | `users`, `user_charts`, `user_views`, `user_pinned_cyclists` | Logins and saved items | See "Accounts and saved items"; passwords removed in the dev backup |
| The old website | `views`, `charts`, `pinned_cyclists` | Saved items, one JSON list per user | Kept unchanged, replaced by the `user_*` tables |
| Computed | `normalized_workouts_powers` | Power per kg per ride | Built from `workouts_powers` |

Empty (0 rows, unused): `cyclists_nrs_by_seasons`, `cyclists_stages_results`, `cyclists_stats`,
`teams_in_stages`, `teams_stages_results`, `tp_weights`, `users2cyclists`, `workout_speeds`
(empty duplicate of `workouts_speeds`), `gs_rider_responses_v2`, `sysdiagrams`.

## Riders and teams

| Table | Rows | One row = | Key columns | Notes |
|---|---|---|---|---|
| `cyclists` | 22,636 | a rider (any team) | `cyclist_id` (our key), `tp_id`, `full_name`, `cyclist_label`, `pcs_weight` | Only **80** have a `tp_id`. All other tables use `cyclist_id`, never `tp_id` |
| `teams` | 4,372 | a team (598 distinct PCS teams) | `team_id`, `team_name`, `season`, `team_class` | `season` = first season of that name |
| `cyclists_teams` | 96,897 | rider × season × team | `cyclist_id`, `season`, `team_id`, `cyclist_status` (rider/trainee), `start_date`, `stop_date` | **The roster.** Decides who gets imported |
| `coaches` | 17 | a coach | `coach_id`, `full_name` | `cyclists.coach_id` points here (no FK) |

Our organisation's team rows:

| team_id | Name | Role | Roster rows |
|---|---|---|---|
| 8001 | NSN Cycling Team | Main team 2026– | none yet (roster migration) |
| 8002 | NSN Development Team | Development team 2026– | none yet (roster migration) |
| 8003 | Israel - Premier Tech Academy | Development team 2024–2025 | none yet (roster migration) |
| 2523 | Israel - Premier Tech | Main team (2022–2025) | 2022–2024 |
| 5034 | Israel Cycling Academy | Development team | 2020–2023 |
| 2525 | Israel Start-Up Nation | Main team 2020–2021 | 2020–2021 |
| 2528 | Israel Cycling Academy | Main team 2017–2019 | 2017–2019 |
| 2530 | Cycling Academy Team | Original team | 2015–2016 |

8001–8003 are added by migration `0003_team_rows_2024_2026` with fixed ids (so every database has
the same ids). There are still **no roster rows for the dev team in 2024 or for either team in
2025–2026**: adding them is the roster migration (see [tp-ingestion-spec.md](tp-ingestion-spec.md)).

## Training data (TrainingPeaks)

| Table | Rows | One row = | Notes |
|---|---|---|---|
| `workouts` | 123,824 | a ride | Bike rides only. `workout_tp_id` = TP id; `distance` in km; IF and TSS from TP |
| `workout_details` | 2,388,898 | one minute of a ride | Average of 60 one-second samples (power, HR, cadence, speed, GPS, altitude). Only rides from 2023 on |
| `workouts_powers` | 123,761 | a ride | Avg/max/normalized power, best power for 16 durations (5 s to 3 h), time in 6 power zones |
| `workouts_hrs` | 124,390 | a ride | Same for heart rate, 5 zones. More rows than `workouts` and no FK: orphans/duplicates |
| `workouts_speeds` | 123,761 | a ride | Same for speed, 7 zones |
| `workouts_cadences` | 123,761 | a ride | Best cadence per duration, no zones |
| `metrics` | 7,870 | rider × measurement time | Daily weight, sleep, HRV, resting HR, mood… `athlete_id` = our `cyclist_id` (not the TP id) |
| `normalized_workouts_powers` | 1,334,085 | ? | About 11 rows per ride. To check before relying on it |

Rides per year: 15,313 in 2020 (peak), 8,750 in 2023, 8,391 in 2024, **0 after 2024** in the dev backup.

## Accounts and saved items

Since migration `0005_accounts_saved_items` (2026-12-24, issue #22).

| Table | One row = | Key columns | Notes |
|---|---|---|---|
| `users` | an account | `id`, `email` (unique, `varchar(254)`), `password`, `role`, `status`, `username`, `created_on` | `role`: admin / coach / guest. `status`: pending (signed up, waits for an admin) / active / inactive (deactivated by an admin, can't sign in; since `0006_inactive_accounts`) |
| `user_charts` | a chart the user made | `chart_id`, `user_id`, `name` (unique per user), `definition` (JSON) | `created_at`, `updated_at` in UTC |
| `user_views` | a saved view (tab) | `view_id`, `user_id`, `name` (unique per user), `definition` (JSON) | `created_at`, `updated_at` in UTC |
| `user_pinned_cyclists` | a pinned rider | `user_id`, `cyclist_id` (both the key) | `pinned_at` in UTC |

- **One row per item**, so saving one chart, view or pin never rewrites the others. The old tables held one
  JSON list per user, and saving over an existing row was lost (Feature Review, problem 7).
- **Passwords** are stored only as hashes. New ones are Argon2id (`velodrome.accounts.passwords`). The old
  app's hashes still verify, including werkzeug's old `sha256$` format that current werkzeug refuses. The dev backup
  holds only the marker `scrubbed-no-login`; for local test users run `python -m velodrome.accounts.seed`.
- **Old accounts need no password reset** (issue #23): the first sign-in with the old password replaces the old hash
  with an Argon2id one. On the VM this waits for the switch, see [deploy.md](../operations/deploy.md#sign-in-on-the-vm).
- **Requests for an account** (issue #50) are rows with role `guest` and status `pending`. An admin approves or deletes
  them on the Users page, or with `python -m velodrome.accounts.requests`, see [deploy.md](../operations/deploy.md#requests-for-an-account).
- **`username` is `varchar(80)`** (`Hebrew_CI_AS`, checked 2026-12-26): Hebrew and unaccented English letters only. SQL
  Server would store other letters as `?` or a similar letter, so sign-up refuses them.
- **Role and status** are compared exactly (binary collation in the checks): `Admin` is refused.
- **Carried over by the migration:** the role typo `gues` became `guest`, and the pins (rider ids that exist
  in `cyclists`). Not carried over: the old charts and views, whose JSON follows the old frontend's format.
  They stay in `charts` and `views` until the new app decides whether to convert them.
- `definition` must be valid JSON (checked). Its shape is `ViewInput` without the name, and `GraphInput.definition`, in
  `src/velodrome/api/saved_items.py`. A stored item that no longer fits makes its user's whole list fail, so removing
  or renaming a field, chart or metric needs a migration of the stored rows. Adding an optional field doesn't.
- The API reads and changes these rows only for the signed-in user (`velodrome.accounts.saved_items`).
- Downgrading `0006` turns deactivated accounts into `pending`, and upgrading again doesn't turn them back. They then
  look like requests, and rejecting one deletes the account with its saved items.
- Downgrading `0005` drops the `user_*` tables, so items saved in the new app are lost.

## How the tables connect

- `cyclists_teams` → `cyclists`, `teams`
- `workouts` → `cyclists`; `workout_details`, `workouts_powers`, `workouts_speeds`, `workouts_cadences` → `workouts`
- `metrics` → `cyclists`
- `stages_results` → `stages`
- `views`, `charts`, `pinned_cyclists` → `users`
- `user_charts`, `user_views`, `user_pinned_cyclists` → `users` (deleted with the user); `user_pinned_cyclists` → `cyclists`
- **No foreign key:** `workouts_hrs` → `workouts`, `normalized_workouts_powers`, `cyclists.coach_id` → `coaches`,
  and all `gs_*` tables (they match riders by **name text**, not by id)

## Known problems

1. No unique key on `workouts.workout_tp_id`: 62 TP workouts are stored more than once (65 extra rows).
2. `workouts_hrs` has rows without a matching workout.
3. `normalized_workouts_powers` has ~11 rows per ride.
4. Roster rows have no real leave dates for riders who left mid-season.

## Live VM database vs dev backup

The dev backup is from 2026-10-25, 17:08, before any testing. The live database on the VM has a few
rows added later by test runs: 43 rides from 2025–2026, their details and summaries, 77 metrics,
5 cyclists and 51 full-year roster rows for team 2523 (2025: 24, 2026: 27). The new import must not
duplicate those rides (insert-or-update on `workout_tp_id`), and the roster migration replaces those rows.

## Other databases on the VM server

Not used by the new project: `VelodromeDataWarehouse` (old summary tables `fact_*`), `VelodromeDB`
(older schema), `velodromeTestDB`, `VeloDB` (empty), `VelodromeDatabase` (stuck in RESTORING since 2022).
