# Velodrome

Analytics web app for the **NSN Cycling Team** (formerly Israel–Premier Tech). Velodrome brings the team's
training data from TrainingPeaks, the team forms (wellness questionnaire, health reports, coach ratings) and
race and roster data together, so coaches can follow each rider's training, health and results in one place.

A BGU final project. It's a new codebase on top of the existing `NewVelodromeDatabase` (SQL Server), the only
part kept from the old Velodrome (2021–2025).

## Features (version 1, read-only)

| Page | What it shows |
|---|---|
| **Analytics** | The landing page: the season at a glance for the whole team or one team, with team training per week, each rider's training volume, race results by month and the DS's verdicts |
| **Riders** | The roster per season (main and development team), with rides, hours, TSS, power, heart rate and wellness |
| **Rider** | A rider's season: weekly training, power curve, training load, wellness questionnaire, coach ratings, health reports (illness, injury, crash, equipment) and races |
| **Ride** | One workout in detail: power, heart rate, cadence and speed |
| **Races** | Race results per season, and a page per race |
| **Compare** | Riders side by side, with power ranked against the team |
| **Data quality** | What data exists per season, known gaps, and who can fix each |

Version 1 only reads the database. The TrainingPeaks importer, migrations and logins come next; see the
[framework](docs/design/velodrome-2.0-framework.md).

## Architecture

```
Browser ── React + TypeScript web app (Vite, ECharts)
              │  /api
              ▼
           FastAPI (Python 3.13) ── SQLAlchemy 2 + pyodbc ──► SQL Server (NewVelodromeDatabase)
```

- **Backend:** `src/velodrome/`: FastAPI API (`api/`), database access (`db/`), data cleaning and rider
  matching rules (`data/`).
- **Frontend:** `frontend/`: React 19, TypeScript, React Router, ECharts, its own small design system.
- **Database:** SQL Server 2019 Express on the university VM; SQL Server 2022 Express in Docker on laptops.
- **Hosting:** the university VM runs staging and prod. GitHub Actions tests every change and deploys tagged
  versions through a self-hosted runner on the VM.

## Getting started

You need Python 3.13, Node.js 22.12 or newer, Docker Desktop and the team's dev backup (in team storage).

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
3. **Run the app** in two terminals:
   ```powershell
   python -m velodrome.api                  # API on http://localhost:8000 (endpoints at /docs)
   cd frontend; npm install; npm run dev    # web app on http://localhost:5173
   ```

## Tests

```powershell
pytest                       # unit tests
pytest -m integration        # integration tests, need a configured database (skipped otherwise)
cd frontend; npm run check   # types + lint
cd frontend; npm test        # frontend tests
```

CI runs all of these on every pull request: unit tests on Windows, the frontend, and integration tests against
a temporary SQL Server 2022.

## Releasing

Releases are automatic once a version is tagged on `main`:

```powershell
git switch main; git pull
git tag v0.1.0
git push origin v0.1.0
```

GitHub then runs the tests, builds the release package, deploys it to **staging** on the VM, checks it, and
deploys the same package to **prod**. A failed check rolls back by itself. Details, rollback and the VM layout
are in [docs/operations/deploy.md](docs/operations/deploy.md).

## Where the data comes from

The app reads `NewVelodromeDatabase` live on every page; nothing is copied or computed in advance. Data added
to the existing tables (by the TrainingPeaks importer, a re-pull of old seasons or a recovered backup) shows up
on the next page load, with the same cleaning rules (`src/velodrome/data/`). Two things to remember:

- New team names (e.g. NSN Cycling Team from 2025) need their `team_id` added to `src/velodrome/teams.py`, or
  their seasons won't appear.
- On a laptop the app shows your local copy. Restore a newer team backup to see newer data.

## Project structure

```
src/velodrome/       Python package: api/ (FastAPI), db/ (connection, checks, inventory), data/ (cleaning, names)
frontend/            Web app (React + TypeScript, Vite)
tests/               unit/ and integration/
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
- [System design](docs/design/velodrome-2.0-framework.md) and [UI design system](docs/design/design-system.md)
- [Database](docs/data/database.md), [data inventory](docs/data/data-inventory.md), [rider names](docs/data/rider-names.md)
- [Deploying](docs/operations/deploy.md) and [SSH to the VM](docs/operations/vm-ssh.md)

## How we work

- One branch per task, named `<type>/issue-<number>-<slug>`: the type is `feat` or `fix`, the number is the
  GitHub issue (for example `feat/issue-15-analytics-page`, `fix/issue-20-...`).
- Open a pull request; merge when CI is green and one person has reviewed it. Never push to `main` directly.
- Schema changes only through Alembic migrations, never by hand.
- No secrets and no `.bak` files in git. Backups contain sensitive rider data and live in team storage only.
- Live TrainingPeaks calls only from the VM: its refresh token rotates on every use.

## Team

Roii Agassi and Hillel, Ben-Gurion University of the Negev, with the NSN Cycling Team.
