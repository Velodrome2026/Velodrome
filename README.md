# Velodrome

Analytics for the **NSN Cycling Team** (formerly Israel–Premier Tech). Velodrome brings the team's training data
from TrainingPeaks, the team forms (wellness questionnaire, health reports, coach ratings) and race and roster data
together, so coaches can follow each rider's training, health and results in one place.

A BGU final project, built on top of the existing `NewVelodromeDatabase` (SQL Server), the only part kept from
the old Velodrome (2021–2025).

## Status: rebuilding the app from zero

The first version of the new app (a FastAPI API and a React web app) was removed on 2026-12-24 to start again. It
is kept in git as the tag `archive/app-v1-2026-12-24`. What this repo holds now:

| Part | Where | What it does |
|---|---|---|
| **TrainingPeaks importer** (the data connector) | `src/velodrome/importer/` | Pulls rides, 1-minute details, best values, time in zones and daily wellness from TrainingPeaks into the database; nightly job and backfill on the VM |
| **Database layer** | `src/velodrome/db/` | Connection, checks, data inventory report, migration runner |
| **Schema migrations** | `src/velodrome/migrations/` | Alembic; baseline = the existing schema, plus the importer's tables and the 2024–2026 roster |
| **Team and rider identity** | `src/velodrome/teams.py`, `src/velodrome/data/` | Team ids per season, duplicate rider ids, team-form name matching (used by the importer) |
| **CI/CD** | `.github/workflows/`, `scripts/` | Tests on every pull request; tagged releases to the VM (paused until the new app has an API, see [deploy.md](docs/operations/deploy.md)) |

## Getting started

You need Python 3.13, Docker Desktop and the team's dev backup (in team storage).

1. **Set up the local database** (about 30 minutes, once): follow [docs/setup/local-db.md](docs/setup/local-db.md)
   on Windows or [docs/setup/local-db-mac.md](docs/setup/local-db-mac.md) on a Mac.
2. **Install the Python package** (Windows PowerShell; on a Mac use `python3.13` and `source .venv/bin/activate`):
   ```powershell
   py -3.13 -m venv .venv
   .venv\Scripts\Activate.ps1
   pip install -e ".[dev]"
   copy .env.example .env      # then fill in the database settings
   python -m velodrome.db.check
   ```
3. **See what the importer would do** (no TrainingPeaks calls; live calls run only on the VM):
   ```powershell
   python -m velodrome.importer backfill --dry-run
   ```

## Tests

```powershell
pytest                       # unit tests
pytest -m integration        # integration tests, need a configured database (skipped otherwise)
```

CI runs both on every pull request: unit tests on Windows, and integration tests against a temporary
SQL Server 2022.

## Releasing

Releases are tagged versions on `main` (`git tag v0.1.0; git push origin v0.1.0`): GitHub runs the tests, builds
the package, deploys it to **staging** on the VM, checks it, then deploys it to **prod**.

**Paused until the new app has an API again.** The deploy's checks need the app, so a release now would fail and
roll back. The VM keeps running the last release, and the importer runs from it. Details:
[docs/operations/deploy.md](docs/operations/deploy.md).

## Project structure

```
src/velodrome/       Python package: importer/ (TrainingPeaks), db/ (connection, checks, inventory, migrate),
                     migrations/ (Alembic), data/ (rider identity and names), teams.py
tests/               unit/ and integration/ (TrainingPeaks responses in tests/fixtures/tp/)
scripts/             Deploy (deploy.ps1, deploy.bat, vm/), local database (restore_db.ps1, make_dev_backup.ps1)
docs/                Guides and reference; start at docs/README.md
.github/workflows/   CI (ci.yml) and releases (release.yml)
docker-compose.yml   Local SQL Server 2022 Express
.env.example         Every setting, with comments (copy to .env)
CLAUDE.md            Project context and rules for Claude Code
```

## Documentation

[docs/README.md](docs/README.md) lists every guide by task. The most used:

- [Local setup](docs/setup/local-db.md) and [Mac setup](docs/setup/local-db-mac.md)
- [Database](docs/data/database.md), [data inventory](docs/data/data-inventory.md), [rider names](docs/data/rider-names.md)
- [TrainingPeaks import](docs/data/tp-import.md) and [the importer on the VM](docs/operations/importer.md)
- [Deploying](docs/operations/deploy.md) and [SSH to the VM](docs/operations/vm-ssh.md)

## How we work

- One branch per task, named `<name>/<task>` (for example `hillel/db-connection`).
- Open a pull request; merge when CI is green and one person has reviewed it. Never push to `main` directly.
- Schema changes only through Alembic migrations, never by hand.
- No secrets and no `.bak` files in git. Backups contain sensitive rider data and live in team storage only.
- Live TrainingPeaks calls only from the VM: its refresh token rotates on every use.

## Team

Roii, Hillel, Yuval, Tomer - Ben-Gurion University of the Negev, with the NSN Cycling Team.
