# TrainingPeaks importer on the VM

For whoever sets up, pilots or looks after the TP import on the VM. The design is in
[../data/tp-ingestion-spec.md](../data/tp-ingestion-spec.md); the code is `src/velodrome/importer/`.

**Live TP calls only on the VM.** The refresh token rotates on every refresh: one call from a laptop
breaks the VM's import. Only `.env.importer` on the VM has `TP_LIVE_CALLS=yes`.

**The token lives in exactly one database at a time** (`dbo.tp_auth`). Whichever database last
refreshed it holds the only working copy. Moving between the pilot copy and the real database is a
step below, never "both".

## What's on the VM

| Path | What |
|---|---|
| `C:\VelodromeApp\.env.importer` | Settings: `DB_*` with the `velodrome_importer` login, `TP_*` (see `.env.example`). Not in git |
| `C:\VelodromeApp\importer\run-importer.cmd` | Runs the importer from the live prod release (`prod\current\lib`) |
| `C:\VelodromeApp\importer\raw\` | Raw TP responses, gzip, `<tp_id>\<yyyy-mm>\...` (10–20 GB when the backfill is done) |
| `C:\VelodromeApp\importer\logs\` | One log file per day |
| Task Scheduler `\Velodrome\Velodrome importer daily` | 01:30, `daily` (last 3 days) |
| Task Scheduler `\Velodrome\Velodrome importer backfill` | 02:00, `backfill --until 06:30` |

## One-time setup

All in PowerShell on the VM, as Administrator.

1. **Release.** The importer ships in the normal release (tag on `main` → prod). Nothing runs until
   the tasks are enabled.
2. **Migrations** with an admin login ([../data/migrations.md](../data/migrations.md)):
   `stamp 0001_baseline` once, then `upgrade --sql` (review) and `upgrade`. If `tp_auth` already
   exists from a test run with other columns, `0002` stops with a message: save the token, drop the
   table, run again.
3. **Login for the importer** (SSMS, as admin). Generate the password on the VM; it is never shown
   or written anywhere but `.env.importer`:
   ```sql
   CREATE LOGIN velodrome_importer WITH PASSWORD = '<generated>', CHECK_EXPIRATION = OFF;
   USE NewVelodromeDatabase;
   CREATE USER velodrome_importer FOR LOGIN velodrome_importer;
   ALTER ROLE db_datareader ADD MEMBER velodrome_importer;
   ALTER ROLE db_datawriter ADD MEMBER velodrome_importer;
   ```
   Read and write only: no schema changes, not sysadmin.
4. **Settings file** `C:\VelodromeApp\.env.importer`: the `DB_*` lines with that login, and
   `TP_LIVE_CALLS=yes`, `TP_CLIENT_ID`, `TP_CLIENT_SECRET`, `TP_RAW_DIR=C:\VelodromeApp\importer\raw`,
   `TP_LOG_DIR=C:\VelodromeApp\importer\logs`.
5. **Folders and tasks:** `.\scripts\vm\register-importer-tasks.ps1` from the repo checkout in
   `C:\Velodrome`. It creates the folders and permissions and registers both tasks **disabled**.
6. **Token:** `C:\VelodromeApp\importer\run-importer.cmd set-token` asks for the refresh token (hidden
   input). If the token from the earlier test runs is still in use, take it from where those tests
   kept it and then delete it there.

## Roster check (input for the roster migration)

One live call (`/v1/coach/athletes`). It lists every athlete on the coach account against the public
2024–2026 rosters and the `cyclists` table:

```powershell
C:\VelodromeApp\importer\run-importer.cmd roster-check --csv C:\VelodromeApp\importer\roster-check.csv
```

The summary shows how many athletes are ready to import, which ones need a check (several `cyclists`
rows with that name), and which public-roster riders have **no** TP athlete (their data can't be
imported until the coaches get access). In the CSV, `suggestion` is `import`, `check` or `skip`. Review it, add the
real start and stop dates per team and season, and hand it over for the roster migration. The file holds
names and TP ids: keep it on the VM or in team storage, never in git.

## Pilot (before enabling anything)

The pilot runs one rider × one month against a **copy** of the database, because staging and prod share
the real one.

1. Restore a copy as `NewVelodromeDatabase_dev` (COPY_ONLY backup of the real database), run the
   migrations on it, and grant `velodrome_importer` the same roles there.
2. Copy `.env.importer` to `.env.importer-pilot` with `DB_NAME=NewVelodromeDatabase_dev`, and point
   `TP_RAW_DIR` at `C:\VelodromeApp\importer\pilot-raw`.
3. Move the token into the copy: `set-token` with `VELODROME_ENV_FILE` pointing to the pilot file.
4. Plan and run one chunk (after the roster migration, a 2026 month of a rider you know):
   ```powershell
   $env:VELODROME_ENV_FILE = 'C:\VelodromeApp\.env.importer-pilot'
   $env:PYTHONPATH = 'C:\VelodromeApp\prod\current\lib'
   $py = 'C:\VelodromeApp\python313\python.exe'
   & $py -m velodrome.importer backfill --dry-run
   & $py -m velodrome.importer backfill --rider <cyclist_id> --month 2026-10
   & $py -m velodrome.importer coverage
   ```
5. **Check by hand** against the TP web site: ride count, a ride's time, distance (km), TSS, IF, best
   20-minute power, and the minute data on the ride page in the app. Look for "metric types not
   mapped" in the log.
6. **Record fixtures:** copy that chunk's files from `pilot-raw`, replace names, delete GPS, and
   put them in `tests/fixtures/tp` (replacing the synthetic ones) in a PR. Fix any parser mismatch
   there, with tests.
7. **Move the token back** to the real database: read it from the copy
   (`SELECT refresh_token FROM dbo.tp_auth`), `set-token` with `.env.importer`, then
   `DELETE FROM dbo.tp_auth` in the copy.

## Switch on

After the pilot, the roster migration and a release with any parser fixes:

```powershell
.\scripts\vm\register-importer-tasks.ps1 -Enable
```

The daily job keeps the last 3 days current. The backfill works through the rider × month chunks
from the current month back to January 2024, 02:00–06:30 each night, and resumes where it stopped.

## Everyday

```powershell
C:\VelodromeApp\importer\run-importer.cmd status     # chunks per status, last runs
C:\VelodromeApp\importer\run-importer.cmd coverage   # rider x month: in TP vs in the DB
```

| Situation | What to do |
|---|---|
| A run failed | `status` shows the message; details in `logs\importer-<date>.log` and `dbo.import_errors` |
| Exit code 3 | Another run held the lock (e.g. a long daily run). It runs again the next night |
| A rider is `blocked` (TP 403) | Ask the coaches to restore the coach account's access in TP, then `backfill --retry-blocked` |
| Rerun one rider-month | `run-importer.cmd backfill --rider <id> --month 2025-03 --refetch` |
| Loader fixed, reload saved data | `run-importer.cmd reload --rider <id> --month 2025-03` (no TP calls) |
| Token refresh fails ("re-authorise") | Disable the tasks, get a new refresh token from the TP OAuth flow, `set-token`, enable again |
| `tp_token_rescue.json` appears in `raw\` | The DB write of a rotated token failed: `set-token` with the value in it, then delete the file |
| New signing | Roster migration row with the rider's `tp_id` and start date. The next nightly backfill fills their weeks |
| Rider leaves | Roster migration sets `stop_date`. Nothing after the window (+7 days) is fetched |

Exit codes: 0 ok, 1 finished with errors, 2 cannot run (settings or token), 3 another run is busy.
