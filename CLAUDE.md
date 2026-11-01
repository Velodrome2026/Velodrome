# Velodrome – project context for Claude Code

Velodrome is an analytics web app for the NSN cycling team (formerly Israel–Premier Tech):
training data from TrainingPeaks (TP), team forms from Google Sheets, and race/roster data.
This repo is a **new project**. The old Velodrome (velodrome-master on the VM) is not in use.
**The only thing kept from the old system is the database** `NewVelodromeDatabase`
(SQL Server Express on the VM `ISE-NODEJS-W15\SQLEXPRESS`), with its existing tables and data.

## Goals right now
1. Nightly job: import each day's TP data (rolling last 3 days, idempotent).
2. Backfill: import the missing data from 2025-01-01 to today, in resumable chunks
   (one rider × one calendar month), newest month first, pilot month first.

## Decisions (do not change without asking)
- Python 3.13 everywhere (laptops and the VM). Package `velodrome` under `src/velodrome/`.
- Layout: `src/velodrome/db/` (config, engine, models, check), `src/velodrome/importer/` (TP client,
  downloader, loader, jobs), `src/velodrome/api/` (web backend, later), `frontend/` (later),
  `migrations/` (Alembic), `scripts/`, `tests/`, `.github/workflows/`.
- DB access: SQLAlchemy 2.x + pyodbc + ODBC Driver 18 (`Encrypt=yes`, `TrustServerCertificate=yes`),
  `pool_pre_ping=True`, `fast_executemany=True`. Settings only from environment variables
  loaded from `.env` (python-dotenv): DB_HOST, DB_PORT, DB_NAME, DB_AUTH (sql|windows), DB_USER,
  DB_PASSWORD, DB_DRIVER, DB_TRUST_CERT, DB_ECHO. `.env` is never committed; `.env.example` is.
- Local development: every team member runs SQL Server 2022 in Docker (`MSSQL_PID=Express`),
  restored from a COPY_ONLY `.bak` of the VM database kept in team storage (never in git:
  it contains sensitive rider data). Fallback without Docker: a dev DB on the VM over VPN.
- Schema changes only via Alembic migrations (baseline = today's schema). Never edit the schema by hand.
- Existing table and column names stay as in the DB; Python names in models may be cleaner.
- **Live TP calls only on the VM.** The TP refresh token rotates on every refresh; using it from a
  laptop breaks the VM's import. On laptops, test with recorded TP JSON responses (tests/fixtures).
- Import design: download → raw store (`tp_raw` + compressed `/details` files) → loader
  (insert-or-update on `workout_tp_id`, one transaction per ride) → run log
  (`import_runs`, `import_chunks`, `import_errors`). Token keeper saves the rotated refresh token
  in `tp_auth`, with a lock so daily job and backfill never refresh at the same time.
  ~1 request/s, back off on 429/503, check every HTTP status.
- Rider selection: from the DB roster (`cyclists_teams` with real start/stop dates for both teams:
  main team and development team) joined to `cyclists.tp_id`. Never by nationality, never "all
  athletes of the coach account" (it holds 137 athletes, many unrelated). Riders returning 403 are
  marked blocked, not fatal.
- Deploy: GitHub → VM. VM folder `C:\Velodrome`, read-only deploy key, `.env.prod` / `.env.staging`
  (staging DB `NewVelodromeDatabase_staging`), `deploy.bat <staging|prod> <tag>`. Staging first.
- Git: feature branch → PR → CI green → 1 review → merge. No direct pushes to main.

## Database facts (checked 2026-11-01)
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
- TP endpoints: `/v1/coach/athletes` (200; `/v2/coach/athletes` is 404), `/v2/workouts/{a}/{from}/{to}`,
  `/v2/workouts/{a}/id/{w}/details|meanmaxes|timeinzones`, `/v2/metrics/{a}/{from}/{to}`.
  Token lives 3600 s. Scopes: metrics:read workouts:read coach:athletes workouts:details.

## Roster to import first (52 riders)
- Main team 2025–2026: 33 riders with known tp_id (15 not yet in `cyclists`).
- Development team 2025–2026: 19 riders with known tp_id (none in `cyclists` yet).
- The full mapping (names, tp_id, dates) is in the project notes; ask Hillel for it before
  writing the roster migration. Not imported: staff, 13 "Example Client" test accounts, 63 athletes
  not on any roster (pending team confirmation), 2027 signings until 2027-01-01.

## Working order
1. DB connection module + local Docker DB + restore script + CI (branch `hillel/db-connection`).
2. Alembic baseline → roster migration → cleanup migration (duplicates, unique index, new tables).
3. TP client + token keeper → downloader + raw store → loader.
4. Staging test on the VM (one rider, one week) → nightly job → backfill pilot month → full backfill.

## Conventions
- Windows PowerShell commands in docs (team is on Windows; Mac notes where relevant).
- Tests with pytest; integration tests skip when no DB is configured.
- Communicate with Hillel in Hebrew unless he writes in English.
