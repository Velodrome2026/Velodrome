# TrainingPeaks import

Read this before touching `src/velodrome/importer/`, the roster migration or anything that talks to
TrainingPeaks (TP). Table details are in [database.md](database.md). The full design is in
[tp-ingestion-spec.md](tp-ingestion-spec.md).

## Goals right now
1. Nightly job: import each day's TP data (rolling last 3 days, idempotent).
2. Backfill: import the missing data for both teams from 2024-01-01 to today, in resumable chunks
   (one rider × one calendar month), from today backwards (2026 → 2025 → 2024), pilot month first.

## Hard rule: live TP calls only on the VM
The TP refresh token rotates on every refresh; using it from a laptop breaks the VM's import.
On laptops, test with recorded TP JSON responses (`tests/fixtures`).

## Import design
- download → raw store (every response as a gzip file under `TP_RAW_DIR`, logged in `tp_raw`) → loader
  (insert-or-update on `workout_tp_id`, one transaction per ride) → run log
  (`import_runs`, `import_chunks`, `import_errors`).
- Token keeper saves the rotated refresh token in `tp_auth`, with a lock so daily job and backfill
  never refresh at the same time.
- ~1 request/s, back off on 429/503, check every HTTP status.

## Rider selection
From the DB roster (`cyclists_teams` with real start/stop dates for both teams: main team and
development team) joined to `cyclists.tp_id`. Never by nationality, never "all athletes of the coach
account" (it holds 137 athletes, many unrelated). Riders returning 403 are marked blocked, not fatal.
Only days on the roster are imported (roster spells ± 7 days), never data from before a rider joined.

## TP endpoints and token
- `/v1/coach/athletes` (200; `/v2/coach/athletes` is 404), `/v2/workouts/{a}/{from}/{to}`,
  `/v2/workouts/{a}/id/{w}/details|meanmaxes|timeinzones`, `/v2/metrics/{a}/{from}/{to}`.
- Token lives 3600 s. Scopes: metrics:read workouts:read coach:athletes workouts:details.

## Roster to import first (52 riders)
- Main team 2025–2026: 33 riders with known tp_id (15 not yet in `cyclists`).
- Development team 2025–2026: 19 riders with known tp_id (none in `cyclists` yet).
- The full mapping (names, tp_id, dates) is in the project notes; ask Hillel for it before
  writing the roster migration. Not imported: staff, 13 "Example Client" test accounts, 63 athletes
  not on any roster (pending team confirmation), 2027 signings until 2027-01-01.
