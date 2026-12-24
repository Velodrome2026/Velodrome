# Velodrome – project context for Claude Code

## Background
Velodrome is an analytics web app for the NSN cycling team (formerly Israel–Premier Tech). It brings
together training data from TrainingPeaks (TP), team forms from Google Sheets, and race/roster data.

This repo is a **new project**. The old Velodrome (velodrome-master on the VM) has served the public site again
since 2026-12-06, as a temporary step back until the new app is ready.
**The only thing kept from the old system is the database** `NewVelodromeDatabase`
(SQL Server Express on the VM `ISE-NODEJS-W15\SQLEXPRESS`), with its existing tables and data.

**The new app is being rebuilt from zero.** The first version (FastAPI API + React frontend) was removed on
2026-12-24 and is tagged `archive/app-v1-2026-12-24`. What remains: the TrainingPeaks importer (the data
connector), the DB layer and migrations, and the CI/CD pipeline. The new app starts as an empty API and web page.

The team works on Windows laptops. One Windows VM hosts the production database and is the only place
that talks to TrainingPeaks.

## Tech stack
- Python 3.13 everywhere (laptops and the VM). Package `velodrome` under `src/velodrome/`.
- SQL Server: 2019 Express on the VM, 2022 Express in Docker locally.
- DB access: SQLAlchemy 2.x + pyodbc + ODBC Driver 18 (`Encrypt=yes`, `TrustServerCertificate=yes`),
  `pool_pre_ping=True`, `fast_executemany=True`.
- Schema changes: Alembic. Tests: pytest. CI: GitHub Actions.

## Repo layout
```
src/velodrome/      the Python package (accounts/, api/, db/, data/, importer/, migrations/)
frontend/           React + TypeScript web app (Vite); /api proxied to 127.0.0.1:8000
scripts/            PowerShell helper scripts
tests/              unit/ and integration/
docs/               guides and reference, see "Read when relevant"
backups/            local .bak files (git-ignored, never commit)
.github/workflows/  CI
docker-compose.yml  local SQL Server 2022 Express
pyproject.toml      package and pytest config
.env.example        every setting, with comments (copy to .env)
```

Alembic migrations live in the package, `src/velodrome/migrations/` (releases ship only the wheel),
see [docs/data/migrations.md](docs/data/migrations.md).
The TrainingPeaks importer is `src/velodrome/importer/` (`python -m velodrome.importer`); its test
responses are in `tests/fixtures/tp/` (synthetic until the pilot records real ones).

## Configuration
Settings come only from environment variables, loaded from `.env` with python-dotenv. `.env.example`
lists every variable with comments. `.env` is never committed; `.env.example` is. On the VM the files are
`.env.prod` and `.env.staging`.

## Rules (do not change without asking)
- **No secrets and no `.bak` files in git.** Backups contain sensitive rider data and live in team storage only.
- **Schema changes only via Alembic migrations** (baseline = today's schema). Never edit the schema by hand.
- **Existing table and column names stay as in the DB.** Python names in models may be cleaner.
- **Live TP calls only on the VM.** The TP refresh token rotates on every refresh; using it from a
  laptop breaks the VM's import. On laptops, test with recorded TP JSON responses (`tests/fixtures`).
- **Git:** one branch per task, `<name>/<task>` → PR → CI green → 1 review → merge. Never push to `main`.
- **Python 3.13** everywhere.

## Gotchas
- **The data has traps.** Examples:
  - `distance` mixes metres and km;
  - some rides are stored twice (count by `workout_tp_id`);
  - `metrics.athlete_id` is the `cyclist_id`;
  - `gs_*` tables link to riders by typed name only.

  Before any SQL or code that reads the data, read the [velodrome-data skill](.claude/skills/velodrome-data/SKILL.md),
  apply its ride-cleaning rules (listed there as text), and use its helpers (`name_map()`, `team_roster_sql()`).
- **The VM database is ahead of the dev backup.** Test runs added 2025-2026 rides and roster rows, so imports
  must insert-or-update on `workout_tp_id` ([docs/data/database.md](docs/data/database.md)).
- **`C:\VelodromeApp` (the live app) changes only through [deploy.md](docs/operations/deploy.md)**: a release
  tag, a `deploy.bat` rollback, or its documented fixes. `C:\Velodrome` is a free work area.
- **The old system's daily import is disabled** (task `updateworkouts`, `C:\Velodrome Project`, checked 2026-12-08);
  leave it. The new importer fills the TrainingPeaks tables; nothing fills the `gs_*` tables. Never enable or start
  the disabled `ApacheHTTPServer` service, because it fights `Apache2.4` for ports 80/443.
- **`docs/legacy-review/` is background only.** Where it conflicts with `docs/data/` or the skill, those win.
  For example, it dates the switch of `distance` to km at Apr 2023, while the skill says mixed in 2023.

## Don'ts
- No emojis in code, comments, logs or commit messages.
- Never commit, merge or push unless the user asks. Never use `--no-verify` or `--admin`.
- Never change data or schema in the VM's database without the user's explicit request for that exact
  change. Read-only queries are fine. Never run `DELETE`, `DROP` or `TRUNCATE` there yourself.
- Never kill an unknown process on a port conflict. Find out what owns the port and report it.
- Never change `C:\VelodromeApp`, Apache, services or scheduled tasks on the VM outside `docs/operations/`.
- Plans go in `docs/plans/<slug>-plan.md` or `.html`, each with a Testing section, and are committed only
  when the user names them.

## Claims
- Cite the source of each factual claim about the data, the VM or the code: a file, a doc section, or the
  query you ran.
- Say whether you verified it this session, read it in a doc, or assumed it. Numbers in docs are snapshots.
- Don't call work done until its check passed. Show the command and result, or say it wasn't run.
- When sources conflict, report both with their sources. Don't pick one silently.

## Conventions
- Commands in docs and scripts are Windows PowerShell (Mac notes where relevant).
- Tests with pytest. Integration tests skip when no database is configured.
- Keep this file short and general. Put feature detail in `docs/`.
- Communicate with Hillel in Hebrew unless he writes in English.

## Environments
- **Local development:** every team member runs SQL Server 2022 in Docker (`MSSQL_PID=Express`), restored
  from a COPY_ONLY `.bak` of the VM database kept in team storage. Fallback without Docker: a dev DB on
  the VM over VPN.
- **Deploy:** a version tag (`v0.1.0`) → CI → staging → prod (prod only for tags on `main`), run by a
  self-hosted GitHub runner on the VM. VM folder `C:\VelodromeApp`, `.env.prod` / `.env.staging`, services on
  127.0.0.1:8000 (prod, behind Apache) and :8001 (staging, VM only). Rollback: `deploy.bat <staging|prod> <tag>`.
  See [docs/operations/deploy.md](docs/operations/deploy.md). **Until issue #53, push only `-rc`
  tags (staging):** a plain tag on `main` goes to prod, and the VM's importer runs from the prod release.

## Common commands (Windows PowerShell)
```powershell
pip install -e ".[dev]"               # after creating and activating .venv (py -3.13 -m venv .venv)
pytest                                # unit tests
pytest -m integration                 # needs a configured database
python -m velodrome.db.check          # connection check
python -m velodrome.db.inventory      # read-only data report -> docs/data/data-inventory.md
python -m velodrome.db.migrate upgrade # apply schema migrations (first time: stamp 0001_baseline)
python -m velodrome.accounts.seed     # local test users, one per role (local Docker DB only)
python -m velodrome.importer backfill --dry-run   # TP import plan (live TP calls only on the VM)
python -m velodrome.data.match_names  # suggest rider ids for team-form names (then review, docs/data/rider-names.md)
python -m velodrome.api               # API on http://localhost:8000 (endpoints at /docs)
cd frontend; npm install; npm run dev # web app on http://localhost:5173 (npm run check = types + lint, npm test)
```

## Read when relevant
- [docs/README.md](docs/README.md): index of all docs by task and folder (setup, data, operations, legacy-review).
- [docs/ENGINEERING_STANDARTS.md](docs/ENGINEERING_STANDARTS.md): Velodrome-specific conventions for the Python code. Read before writing or reviewing code.
- [docs/api-contract.md](docs/api-contract.md): the agreed API: endpoints, rules, how to change it. Read before writing or calling an endpoint.
- [docs/setup/local-db.md](docs/setup/local-db.md): set up the local database, everyday use, problems.
- [docs/operations/dev-backup.md](docs/operations/dev-backup.md): refreshing the team dev backup (maintainer only).
- [docs/operations/deploy.md](docs/operations/deploy.md): releases, rollback, the VM layout and services.
- [docs/operations/importer.md](docs/operations/importer.md): the TP importer on the VM: setup, pilot, switching on, everyday runbook.
- [docs/operations/vm-overview.md](docs/operations/vm-overview.md): what's on the VM and why (`C:\Velodrome` work area vs `C:\VelodromeApp` deployed app), services, accounts, ports.
- [docs/operations/public-site.md](docs/operations/public-site.md): Apache in front of prod, the admin login, the HTTPS certificate.
- [docs/operations/vm-ssh.md](docs/operations/vm-ssh.md): connect to the VM over SSH (needs VPN; key login only, one key per person).
- [docs/data/database.md](docs/data/database.md): tables, team ids, known problems. Read before models or migrations.
- [docs/data/tp-import.md](docs/data/tp-import.md): import goals and design, TP endpoints and token, rider selection
  rules, roster. Read before touching the importer.
- [docs/data/tp-ingestion-spec.md](docs/data/tp-ingestion-spec.md): full ingestion spec (2024–2026 both teams,
  roster migration, backfill from today backwards, nightly job, rollout).
- [docs/data/data-inventory.md](docs/data/data-inventory.md): what data exists per table, year and column. Generated; re-run after data changes.
- [docs/data/rider-names.md](docs/data/rider-names.md): how team-form names and duplicate rider ids are matched and reviewed.
- [.claude/skills/velodrome-data/](.claude/skills/velodrome-data/SKILL.md): what the data means, who counts as a team rider, cleaning rules, T-SQL gotchas. Read before writing SQL or code that reads the data.
- [docs/legacy-review/](docs/legacy-review): review of the old system. Background only.
