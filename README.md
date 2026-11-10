# Velodrome

Analytics app for the NSN cycling team. It brings TrainingPeaks training data, team forms and
race/roster data together on top of the existing `NewVelodromeDatabase` (SQL Server).

## Status

- Done: database connection (`velodrome.db`), local database in Docker, restore script, CI.
- In progress: TrainingPeaks import (nightly job and backfill).
- In progress: version 1 web app (read-only API in `velodrome.api`, React frontend in `frontend/`).

## Project structure

```
src/velodrome/db/   Database config, engine and sessions, connection check, data inventory
src/velodrome/api/  Web API (FastAPI), read-only
frontend/           Web app (React + TypeScript, Vite)
scripts/            restore_db.ps1 (restore the dev backup), make_dev_backup.ps1 (maintainer only)
tests/              Unit tests, and integration tests that need a database
docs/               Setup guide, backup guide, legacy review of the old system
backups/            Your local .bak files (ignored by git, never commit them)
.github/workflows/  CI
docker-compose.yml  Local SQL Server 2022 Express
.env.example        Every setting, with comments (copy to .env)
CLAUDE.md           Project context and decisions for Claude Code
```

Planned: `src/velodrome/importer/`, `migrations/` (Alembic).

## Getting started

Follow [docs/setup-local-db.md](docs/setup-local-db.md). It takes about 30 minutes and ends with
a working local copy of the database.

## Run the app

Needs the local database running, the virtual environment active, and Node.js 22.12 or newer
(https://nodejs.org). Use two terminals:

```powershell
# Terminal 1: the API on http://localhost:8000 (http://localhost:8000/docs lists every endpoint)
python -m velodrome.api

# Terminal 2: the web app on http://localhost:5173
cd frontend
npm install      # first time, and after package.json changes
npm run dev
```

## Where the app's data comes from

The app reads `NewVelodromeDatabase` live on every page: nothing is copied or computed in advance.
Data added to the existing tables (by the TrainingPeaks importer, a re-pull of old seasons, or a
recovered backup) shows up on the next page load, with the same cleaning rules
(`src/velodrome/data/`). Two things to remember:

- New team names (e.g. NSN Cycling Team from 2025) need their `team_id` added to
  `src/velodrome/teams.py`, or their seasons won't appear.
- On a laptop the app shows the local copy: refresh it from a new team backup to see new data.

## How we work

- One branch per task, named `<name>/<task>` (for example `hillel/db-connection`).
- Open a pull request. Merge when CI is green and one person has reviewed it.
- Never push to `main` directly.
- Schema changes only through Alembic migrations, never by hand.

## Docs

- [Set up the local database](docs/setup-local-db.md)
- [Refreshing the team backup (maintainer only)](docs/dev-backup.md)
- [Legacy review of the old system](docs/legacy-review/)
