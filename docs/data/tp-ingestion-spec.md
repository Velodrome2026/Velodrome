# TrainingPeaks ingestion: spec

For whoever builds the importer (`src/velodrome/importer/`), the roster migration or the nightly job.
Read [tp-import.md](tp-import.md) (quick reference) and [database.md](database.md) first. This page is
the full design: what gets loaded, in what order, how it's kept safe, and how it's rolled out.

Status (issue #12): built in `src/velodrome/importer/`, tested on synthetic responses. Not running yet:
waiting for the roster migration and the pilot on the VM (section 10).

## 1. Goal

All relevant TrainingPeaks (TP) data for **both our teams (main and development), seasons 2024, 2025
and 2026**, is in `NewVelodromeDatabase`, and stays current every night.

For every rostered rider and every roster day from 2024-01-01 to today, the DB holds:
- bike workouts (`workouts`),
- per-ride summaries: best power, heart rate, speed and cadence from 5 s to 3 h, and time in zones
  (`workouts_powers`, `workouts_hrs`, `workouts_speeds`, `workouts_cadences`),
- the 1-minute stream (`workout_details`),
- daily wellness (`metrics`).

**Done when**
- The coverage report (rider × month: rides in TP vs rides in the DB, see section 11) shows no gaps,
  except riders TP blocks (HTTP 403) and months where TP has no data.
- The nightly job has run green 7 nights in a row.

## 2. Scope

| In | Out |
|---|---|
| TP workouts, details, mean-maxes, time in zones, metrics | Google Sheets team forms (`gs_*`) |
| Main team and development team | Staff, the 13 "Example Client" accounts, the 63 coach-account athletes on no roster |
| Only days the rider is on our roster (± 7 days) | Data from before a rider joined, or after they left |
| 2024-01-01 to today, then nightly | 2027 signings before 2027-01-01 |
| Bike workouts into `workouts*`; every workout type kept in the raw store | Writing anything back to TP; PCS race data |

Planned workouts that were never ridden (no time, power or stream) are kept in the raw store but not
loaded into `workouts` (they are ~8% of old rows and every query has to filter them out today).

## 3. What's missing today

| Season | Main team | Development team |
|---|---|---|
| 2024 | In the DB (rides to 2024-12-31, roster on team 2523) | **Missing.** Roster rows for the dev team stop at 2023, so Academy riders were likely never imported |
| 2025 | **Missing** | **Missing** |
| 2026 to today | **Missing** (43 test rides on the VM only) | **Missing** |

The importer fills these by the backfill job (section 8), newest month first.

## 4. Prerequisite: the roster migration

The importer only imports riders on the roster, so the roster comes first. It's an Alembic migration
(schema and reference data are never edited by hand).

**Source of truth:** Hillel's 52-rider mapping (name, `tp_id`, team, start and stop dates). Main team
2025–2026: 33 riders with a known `tp_id` (15 not yet in `cyclists`). Development team 2025–2026: 19
riders (none in `cyclists` yet). The public rosters below are a **cross-check only**.

Team rows (done: migration `0003_team_rows_2024_2026`, fixed ids, in `src/velodrome/teams.py`):

| team_id | Name | Role | Seasons |
|---|---|---|---|
| 2523 (existing) | Israel - Premier Tech | main | 2022–2025 |
| 8001 | NSN Cycling Team | main | 2026– |
| 8003 | Israel - Premier Tech Academy | development | 2024–2025 |
| 8002 | NSN Development Team | development | 2026– |

The mapping for seasons Hillel's notes don't cover (dev 2024) comes from `roster-check` on the VM: the
coach account's athletes matched to the public rosters below and to `cyclists`, reviewed by hand
([../operations/importer.md](../operations/importer.md#roster-check-input-for-the-roster-migration)).

**Done so far: migration `0004_roster_dev_2024_2026`**, only the rows that are certain: riders on a public
roster *and* on the TP coach account (roster check of 2026-11-14). Dev 2024 and 2025 on 8003, dev 2026 on
8002 (Tene and Kretschy until their moves up), Williams' missing main-team 2026 row; 11 new riders
added to `cyclists` with their `tp_id`. Whole seasons, except the documented 2026 moves. The main
team's existing 2025–2026 rows on 2523 (every rider with a `tp_id`) are kept: they are real, not test
data.

Still open, each a later migration once the team confirms: which "Peretz" athlete(s), Gilmore on the
dev team in 2024, the rest of the dev 2026 squad, real dates for other mid-season moves, and whether the
2026 main-team rows should move from 2523 to 8001. A rider on both teams in one season gets one row per
team; the importer works per rider, so their data is fetched once.

### Public rosters (cross-check, names only)

| Team and season | Riders |
|---|---|
| Main 2024, Israel – Premier Tech (30) | Ackermann, Bennett, Boivin, Clarke, Einhorn, Frigo, Froome, Fuglsang, Gee-West, Hofstetter, Hollyman, Houle, Kogut, Neilands, Pickrell, Raisberg, Riccitello, Sagiv, Schultz, Schwarzmann, Sheehan, Stewart, Strong, Teuns, Van Asbroeck, Vernon, Williams, Woods, Würtz Schmidt, Zabel |
| Main 2025, Israel – Premier Tech (30, Jan 2025 list) | Ackermann, Bennett, Blackmore, Boivin, Clarke, Côté, Einhorn, Frigo, Froome, Fuglsang, Gee, Hirt, Hofstetter, Houle, Kogut, Louvel, Lutsenko, Neilands, Pickrell, Raisberg, Riccitello, Schultz, Schwarzmann, Sheehan, Stewart, Strong, Van Asbroeck, Vernon, Williams, Woods. Gilmore won races for the team in 2025 but isn't on that list: confirm |
| Main 2026, NSN Cycling Team (list of 2026-06-23) | Askey, Bennett, Blackmore, Boivin, Clarke (retired 2026-02-02), Côté, Einhorn, Frigo, Gilmore, Girmay, Hirt, Hofstetter, Kogut, Kretschy (from dev, 2026-05-08), Louvel, Lutsenko, Martí, Mullen, Neilands, Pinarello, Raisberg, Schultz, Sheehan, D. Smith, Stewart, Strong, Tene (from dev, 2026-02-02), Van Asbroeck, Van Tricht, Vernon, Williams |
| Dev 2024, Israel – Premier Tech Academy (20) | Bental, Bibic, Blackmore, Côté, D'Hollander, Faingezicht, García, Kretschy, Kurits, Lima, Maris, Martí, Mattern, Moore, Peretz, Tahar, Tene, Valenti, Van Tricht, Watts. PCS also lists Gilmore: confirm |
| Dev 2025, Israel – Premier Tech Academy (20, list of 2025-07-01) | Bibic, Casey, Coleman, Edinger, Faingezicht, García, Gilmore, Kretschy, Kurits, Lima, Martí, Moore, Peretz, Tarling, Tene, Valenti, Van Tricht, Verbrugghe, Watts, Woodliffe |
| Dev 2026, NSN Development Team (20) | Public lists are incomplete. Known: retained Kretschy, Tene, Peretz; new Amey, Goold, Morin, Lewandowski, Marriage. **The rest from Hillel's mapping** |

Sources: Wikipedia (NSN Cycling Team; 2025 Israel–Premier Tech season; NSN Development Team),
cyclingnews 2024 team page, israelpremiertech.com 2024 Academy roster, Velora (2026 dev squad).

## 5. Which riders, which dates

- **Import window per rider** = the union of their roster spells on our team ids
  (`velodrome.teams.ALL_TEAM_IDS`), clipped to [2024-01-01, today], widened by **7 days** on each
  side (rides on the day of signing, travel days).
- Never pick riders by nationality or as "all athletes on the coach account".
- A rostered rider with no `tp_id` is logged and skipped.
- HTTP 403 for a rider: the rider is marked `blocked` and the job goes on. Blocked riders are listed in
  the run summary for the coaches to fix in TP.

## 6. TrainingPeaks API

**Hard rule: live TP calls only on the VM.** The refresh token rotates on every refresh; one call from
a laptop breaks the VM's import.

| Call | When |
|---|---|
| `GET /v1/coach/athletes` | Once per run: confirm the account sees each rider (`/v2/` is 404) |
| `GET /v2/workouts/{athlete}/{from}/{to}` | Once per rider-month: the workout list |
| `GET /v2/workouts/{athlete}/id/{workout}/details` | Per missing bike workout: the 1-second stream |
| `GET /v2/workouts/{athlete}/id/{workout}/meanmaxes` | Per missing bike workout |
| `GET /v2/workouts/{athlete}/id/{workout}/timeinzones` | Per missing bike workout |
| `GET /v2/metrics/{athlete}/{from}/{to}` | Once per rider-month |

Scopes: `metrics:read workouts:read coach:athletes workouts:details`.

**Token keeper**
- The access token lives 3600 s. It's refreshed early, at 55 minutes.
- The rotated refresh token is written to `tp_auth` **in the same transaction** as the refresh, before
  the new access token is used.
- A DB lock (`sp_getapplock` on `tp_token`) means the nightly job and the backfill never refresh at the
  same time.
- If the refresh token is lost or rejected, the job stops and a person re-authorises (section 12).

**Being polite to TP**
- About 1 request per second, never in parallel.
- 429 or 503: wait (`Retry-After` if given, else exponential backoff 2, 4, 8, 16, 32 s), up to 5
  retries, then the chunk fails.
- 401: one token refresh and retry, then stop the run.
- Every status code is checked; a 200 with an unexpected body is an error, not an empty month.

## 7. Pipeline

```
TP API ─► raw store ─► loader ─► DB tables
              │            │
              └── run log (import_runs, import_chunks, import_errors)
```

**Raw store first.** Every response is saved before it's loaded:
- **Bodies on disk**, all of them, as gzip files under `TP_RAW_DIR` (VM:
  `C:\VelodromeApp\importer\raw`): `<tp_id>\<yyyy-mm>\workouts_<from>_<to>.json.gz`,
  `metrics_<from>_<to>.json.gz` and `<workout_tp_id>.<details|meanmaxes|timeinzones>.json.gz`.
  Not in the database: SQL Server Express caps a database at 10 GB, and the 1-second streams alone
  would take a large share (estimate 10–20 GB on disk; measure it in the pilot). Never in git.
- **`tp_raw`** is the log: one row per response with endpoint, athlete `tp_id`, workout `tp_id`, date
  range, fetched at, HTTP status, size, SHA-256 and the file path.
- If the loader has a bug, we fix it and **re-load from the raw store** without calling TP again
  (`python -m velodrome.importer reload ...`).

**Loader: one transaction per ride.**
- `workouts`: insert or update on `workout_tp_id`. There is no unique key today and 62 TP ids are
  stored twice: the loader updates the row with the lowest `workout_id` and reports the others. A
  unique index comes later, in its own migration, once the duplicates are cleaned.
- `workouts_powers`, `workouts_hrs`, `workouts_speeds`, `workouts_cadences`: insert or update on
  `workout_id`.
- `workout_details`: delete the ride's rows, then insert (a ride's stream is replaced as a whole).
- `metrics`: insert or update on (`athlete_id`, `date_time`). `athlete_id` is our `cyclist_id`,
  **not** the TP id.

Because every write is insert-or-update, running a chunk twice gives the same result. This also keeps
the 43 test rides already on the VM from being duplicated.

### Field mapping

Exact TP field names are filled in from the first recorded responses (the pilot, section 9). The
rules that are already fixed:

| Target | Rule |
|---|---|
| `workouts.distance` | Always **km** (the old data mixes metres and km) |
| `workouts.total_time` | Hours |
| `workouts.workout_datetime` | Start time as TP gives it (rider's local time); the rule is written in the code |
| `workouts.tss_actual`, `[IF]`, `elevation_gain` (m), `energy` (kJ), `workout_title`, `tss_calculation_method` | From TP, unchanged |
| Best efforts `_5S` … `_3H` | From `/meanmaxes` |
| W/kg | Not stored: `workouts_powers` has no W/kg columns (the `_KG` columns are in `normalized_workouts_powers`, which isn't maintained). The app computes W/kg from `metrics` weight when it needs it |
| Time in zones | From `/timeinzones`: 6 power, 5 heart-rate, 7 speed zones |
| `workout_details` | 1-minute buckets of **elapsed** time (`mil_s_offset` in steps of 60,000 ms), averaged from the 1-second stream over **present samples only**. HR 0 = missing; GPS missing is NULL, never 0,0. (The old importer counted missing as 0, which pulled routes to 0,0 and averages down) |
| `workouts_hrs` | If `/meanmaxes` has no heart rate but the stream does, compute it from the stream (2023–2024 rides have no HR summaries today) |

Missing is NULL, never 0.

### New tables (Alembic migration, after the baseline)

| Table | One row = |
|---|---|
| `tp_auth` | The current refresh token and when it was rotated (one row) |
| `tp_raw` | One TP response |
| `import_runs` | One run of the nightly job or the backfill: start, end, kind, result, counts |
| `import_chunks` | One rider × one calendar month: status `pending` / `running` / `done` / `blocked` / `failed`, counts in TP and loaded, last error |
| `import_errors` | One error, with run, chunk, TP id and message |

## 8. The backfill job (loading the missing seasons)

```powershell
python -m velodrome.importer backfill [--from 2024-01-01] [--rider <cyclist_id>] [--month 2025-03]
    [--until 06:30] [--refetch] [--retry-blocked] [--dry-run]
```

**Step 1: plan the work.** From the roster, work out each rider's window (section 5) and cut it into
chunks of **one rider × one calendar month**, each a row in `import_chunks` (status `pending`). That's
about 52 riders × up to 35 months, roughly 1,500 chunks.

**Order: from today backwards, month by month.** The first chunk is the current month up to today
(for every rider), then the month before, and so on back to 2024-01. Each season fills in completely before the job moves to the one
before it: **2026 → 2025 → 2024**. The most recent data, the most useful to coaches, arrives first.

**Step 2: one chunk.**
1. Get a valid access token (token keeper, with the lock).
2. List the month's workouts.
3. **Gap check:** compare the TP workout ids with the `workout_tp_id`s in the DB. Keep only the missing
   ones, plus ones TP changed since we loaded them (by TP's last-modified time, if TP gives one). For
   2024 main-team months this is close to nothing, so nothing is downloaded twice.
4. For each missing bike workout: `/details`, `/meanmaxes`, `/timeinzones`.
5. The month's metrics.
6. Save every response to the raw store.
7. Load, one transaction per ride (section 7).
8. Mark the chunk `done` with counts, or `failed` with the error. A 403 marks it `blocked`.

**Step 3: safe to stop and rerun.**
- **Resumable:** the next run picks up `pending` and `failed` chunks. A crash, a reboot or stopping in
  the morning loses nothing.
- **Idempotent:** a rerun updates rows, never duplicates them.
- `--dry-run` shows the plan (riders, chunks per year, riders without a `tp_id`, chunks already done):
  no TP calls and no writes, so it also works on a laptop.
- `--until 06:30` stops taking new chunks at that time (the night window); `--refetch` loads rides
  again even if they're in the DB; `--retry-blocked` tries riders TP refused before.
- Only one importer run at a time (DB lock `velodrome_importer_job`); a second one exits with code 3.

**Step 4: how long it takes.** About 25 rides per rider-month and 3 calls per ride: roughly 100–150k
calls, **30–40 hours** at 1 call per second. It runs in night windows (e.g. 22:00–06:00), so about
**1–2 weeks**, while the nightly job keeps the last 3 days current.

## 9. The nightly job

```powershell
python -m velodrome.importer daily
```

- Every rider on the roster today: the **last 3 days** of workouts and metrics (catches late uploads
  and edits). Same chunk flow as the backfill.
- Runs from Windows Task Scheduler on the VM at 01:30, before the backfill (02:00–06:30). If the two
  ever overlap, the second exits (one run at a time) and runs the next night.
- Writes an `import_runs` row and exits non-zero on failure.

## 10. Rollout: when the jobs start

Merging a PR deploys nothing. Only a version tag deploys ([deploy.md](../operations/deploy.md)), and
the scheduled tasks start **disabled** until we switch them on.

| Step | What | Starts any job? |
|---|---|---|
| PR (#12) | This spec, Alembic set-up, importer tables, team rows, importer code and tests, VM scripts | No |
| Roster PR | Roster migration from the team's rider mapping | No |
| Pilot | `-rc` tag → staging. Run by hand: 1 rider × 1 month, against a **VM dev copy** of the DB (`NewVelodromeDatabase_dev`, restored from the COPY_ONLY backup). Check against the TP web site. Record the responses as test fixtures | Pilot only |
| Release | Version tag on `main` → prod. Migrations run with an admin login | No |
| Switch on | `scripts\vm\register-importer-tasks.ps1 -Enable` (the tasks are created disabled) | **Yes** |

Step by step, with commands: [operations/importer.md](../operations/importer.md).

Why a dev copy for the pilot: staging and prod use the same database today, so a staging run would
write to the real data.

**Database login for the importer.** The app's `velodrome_app` login is read-only. The importer gets
its own login, `velodrome_importer`: read and write on `NewVelodromeDatabase`, no schema changes. Its
settings live in `C:\VelodromeApp\.env.importer` (not in git), readable by the job's account only.

## 11. Testing and checks

- **Unit tests** on recorded TP responses in `tests/fixtures/tp/` (recorded on the VM in the pilot;
  names replaced, GPS removed). Cover: field mapping, units, 1-minute averaging with gaps, the gap
  check, chunk planning and order, the import window, retries on 429/503, 403 → blocked.
- **Integration tests** (`pytest -m integration`) load fixtures into the Docker DB and check row
  counts, idempotency (load twice, same rows) and the duplicate `workout_tp_id` rule.
- **No TP calls in CI or on laptops**, ever.
- **Coverage report** (`python -m velodrome.importer coverage`): rider × month, rides in TP vs rides in
  the DB, chunk status. This is how we know we're done.

## 12. Operations

The runbook is [operations/importer.md](../operations/importer.md). In short:

- **Logs:** `C:\VelodromeApp\importer\logs\` plus `import_runs` / `import_errors`;
  `python -m velodrome.importer status` shows both.
- **Rerun one chunk:** `backfill --rider <id> --month <yyyy-mm> --refetch`.
- **Reload after a loader fix:** `reload --rider <id> --month <yyyy-mm>` (from the raw store, no TP).
- **Refresh token lost:** stop the scheduled tasks, re-authorise on the VM, store the new token with
  `python -m velodrome.importer set-token` (hidden prompt), start the tasks again. Never from a laptop.
- **New signing:** a roster migration row with the rider's `tp_id` and start date. The next nightly run
  picks them up; a backfill run fills their earlier weeks on the team.
- **Rider leaves:** set `stop_date` in a migration. Their data after the window plus 7 days is not
  fetched.

## 13. Open questions

1. ~~Dev team ids per season~~: decided, a row per real name (8003 for 2024–2025, 8002 from 2026).
   Easy to change before the roster migration is written.
2. Exact start and stop dates for mid-season moves (Tene, Kretschy, Clarke and others).
3. Gilmore: dev or main in 2024 and 2025? Van Tricht in 2026: PCS and Wikipedia differ.
4. Load non-bike workouts (running, gym) later? They're kept in the raw store, so this can be decided
   after the backfill.
5. Clean the 62 duplicate `workout_tp_id`s and add the unique index: after the backfill.
