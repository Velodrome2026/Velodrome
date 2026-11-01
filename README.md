# Velodrome

Analytics app for the NSN cycling team. It brings TrainingPeaks training data, team forms and
race/roster data together on top of the existing `NewVelodromeDatabase` (SQL Server).

## Status

- Done: database connection (`velodrome.db`), local database in Docker, restore script, CI.
- In progress: TrainingPeaks import (nightly job and backfill).
- Planned: web app (API and frontend).

## Project structure

```
src/velodrome/db/   Database config, engine and sessions, connection check
scripts/            restore_db.ps1 (restore the dev backup), make_dev_backup.ps1 (maintainer only)
tests/              Unit tests, and integration tests that need a database
docs/               Setup guide, backup guide, legacy review of the old system
backups/            Your local .bak files (ignored by git, never commit them)
.github/workflows/  CI
docker-compose.yml  Local SQL Server 2022 Express
.env.example        Every setting, with comments (copy to .env)
CLAUDE.md           Project context and decisions for Claude Code
```

Planned: `src/velodrome/importer/`, `src/velodrome/api/`, `frontend/`, `migrations/` (Alembic).

## Getting started

Follow [docs/setup-local-db.md](docs/setup-local-db.md). It takes about 30 minutes and ends with
a working local copy of the database.

## How we work

- One branch per task, named `<name>/<task>` (for example `hillel/db-connection`).
- Open a pull request. Merge when CI is green and one person has reviewed it.
- Never push to `main` directly.
- Schema changes only through Alembic migrations, never by hand.

## Docs

- [Set up the local database](docs/setup-local-db.md)
- [Refreshing the team backup (maintainer only)](docs/dev-backup.md)
- [Legacy review of the old system](docs/legacy-review/)
