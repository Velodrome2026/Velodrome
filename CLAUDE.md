# Velodrome – project context for Claude Code

Velodrome is an analytics web app for the NSN cycling team (formerly Israel–Premier Tech):
training data from TrainingPeaks (TP), team forms from Google Sheets, and race/roster data.
This repo is a **new project**. The old Velodrome (velodrome-master on the VM) is not in use.
**The only thing kept from the old system is the database** `NewVelodromeDatabase`
(SQL Server Express on the VM `ISE-NODEJS-W15\SQLEXPRESS`), with its existing tables and data.

Goals right now: (1) nightly job importing the last 3 days of TP data, idempotent;
(2) backfill from 2025-01-01 to today in resumable chunks (one rider × one month, newest first,
pilot month first). Details: [docs/tp-import.md](docs/tp-import.md).

## Status
1. DONE: DB connection module, local Docker DB, restore script, CI (branch `hillel/db-connection`).
2. NEXT: Alembic baseline → roster migration → cleanup migration (duplicates, unique index, new tables).
3. Then: TP client + token keeper → downloader + raw store → loader.
4. Then: staging test on the VM (one rider, one week) → nightly job → backfill pilot month → full backfill.

## Repo structure
```
src/velodrome/db/        config, engine, check; models (planned)
src/velodrome/importer/  TP client, downloader, loader, jobs (planned)
src/velodrome/api/       web backend (later)
frontend/                (later)
migrations/              Alembic (planned)
scripts/                 restore_db.ps1, make_dev_backup.ps1 (maintainer only)
tests/                   unit/ and integration/ (fixtures with recorded TP JSON in tests/fixtures)
docs/                    guides and reference, see "Read when relevant"
.github/workflows/       CI
```

## Key commands (Windows PowerShell)
```powershell
py -3.13 -m venv .venv; .\.venv\Scripts\Activate.ps1; pip install -e ".[dev]"   # setup
Copy-Item .env.example .env                                                     # then fill in passwords
docker compose up -d                                                            # local SQL Server
.\scripts\restore_db.ps1                                                        # restore from backups\ (-Force replaces an existing DB)
python -m velodrome.db.check                                                    # connection check
pytest                                                                          # unit tests
pytest -m integration                                                           # needs a configured DB
```

## Hard rules (do not change without asking)
- **No secrets and no `.bak` files in git.** `.env` is never committed; `.env.example` is. The backups
  contain sensitive rider data (team storage only).
- **Schema changes only via Alembic migrations** (baseline = today's schema). Never edit the schema by hand.
  Existing table and column names stay as in the DB; Python names in models may be cleaner.
- **Live TP calls only on the VM.** The TP refresh token rotates on every refresh; using it from a
  laptop breaks the VM's import. On laptops, test with recorded TP JSON responses (tests/fixtures).
- Riders to import come only from the DB roster joined to `cyclists.tp_id`; never by nationality, never
  "all athletes of the coach account". Import design and rider rules: [docs/tp-import.md](docs/tp-import.md).
- **Git:** one branch per task, `<name>/<task>` → PR → CI green → 1 review → merge. Never push to `main`.
- **Python 3.13** everywhere (laptops and the VM). Package `velodrome` under `src/velodrome/`.
- Commands in docs are **Windows PowerShell** (team is on Windows; Mac notes where relevant).
- Tests with pytest; integration tests skip when no DB is configured.
- Communicate with Hillel in Hebrew unless he writes in English.

## Decisions
- DB access: SQLAlchemy 2.x + pyodbc + ODBC Driver 18 (`Encrypt=yes`, `TrustServerCertificate=yes`),
  `pool_pre_ping=True`, `fast_executemany=True`. Settings only from environment variables
  loaded from `.env` (python-dotenv): DB_HOST, DB_PORT, DB_NAME, DB_AUTH (sql|windows), DB_USER,
  DB_PASSWORD, DB_DRIVER, DB_TRUST_CERT, DB_ECHO.
- Local development: every team member runs SQL Server 2022 in Docker (`MSSQL_PID=Express`),
  restored from a COPY_ONLY `.bak` of the VM database kept in team storage. Fallback without Docker:
  a dev DB on the VM over VPN.
- Deploy: GitHub → VM. VM folder `C:\Velodrome`, read-only deploy key, `.env.prod` / `.env.staging`
  (staging DB `NewVelodromeDatabase_staging`), `deploy.bat <staging|prod> <tag>`. Staging first.

## Read when relevant
- [docs/setup-local-db.md](docs/setup-local-db.md): set up the local database, everyday use, problems.
- [docs/dev-backup.md](docs/dev-backup.md): refreshing the team dev backup (maintainer only).
- [docs/database.md](docs/database.md): table counts, team ids, known problems. Read before models or migrations.
- [docs/tp-import.md](docs/tp-import.md): import design, TP endpoints and token, rider selection, roster.
  Read before touching the importer.
- [docs/legacy-review/](docs/legacy-review/): review of the old system. Background only.
