# Velodrome documentation

Start with the task you have. Each guide says at the top who it's for and when to read it.

## I want to…

| Task | Read |
|---|---|
| Set up my laptop (local database) | [setup/local-db.md](setup/local-db.md) (Windows) or [setup/local-db-mac.md](setup/local-db-mac.md) (Mac) |
| Write or review code: principles (YAGNI, SOLID), Python conventions, tests | [ENGINEERING_STANDARTS.md](ENGINEERING_STANDARTS.md) |
| Add a page or a component to the web app | [design/design-system.md](design/design-system.md) |
| Write SQL, a model, a migration or code that reads the data | [data/database.md](data/database.md), then the [velodrome-data skill](../.claude/skills/velodrome-data/SKILL.md) |
| Build or call an API endpoint | [api-contract.md](api-contract.md) |
| Check that the new app does everything the old one did | [acceptance-checklist.md](acceptance-checklist.md) |
| Know what data exists per table, year and column | [data/data-inventory.md](data/data-inventory.md) (generated) |
| Change the database schema, or set up migrations on a database | [data/migrations.md](data/migrations.md) |
| Link team-form names (`gs_*` tables) to riders | [data/rider-names.md](data/rider-names.md) |
| Work on the TrainingPeaks import | [data/tp-import.md](data/tp-import.md) (quick reference), then [data/tp-ingestion-spec.md](data/tp-ingestion-spec.md) (full design: roster, backfill, nightly job, rollout) |
| Set up, pilot or look after the TP importer on the VM | [operations/importer.md](operations/importer.md) |
| Release a version to prod, roll back, or check the VM services | [operations/deploy.md](operations/deploy.md) |
| Approve or reject a request for an account | [operations/deploy.md](operations/deploy.md#requests-for-an-account) |
| Understand what's on the VM and why (e.g. `C:\Velodrome` vs `C:\VelodromeApp`) | [operations/vm-overview.md](operations/vm-overview.md) |
| Manage the public site: login, HTTPS certificate, Apache | [operations/public-site.md](operations/public-site.md) |
| Connect to the VM from my laptop | [operations/vm-ssh.md](operations/vm-ssh.md) |
| Refresh the team's dev backup (maintainer only) | [operations/dev-backup.md](operations/dev-backup.md) |
| Learn how the old system worked | [legacy-review/](legacy-review/) |

## Folders

| Folder | What's in it |
|---|---|
| [setup/](setup/) | Getting a working development environment: local SQL Server in Docker, restoring the team backup. |
| [design/](design/) | How the web app looks: rules, tokens and shared components. |
| [data/](data/) | The database and the data in it: tables and known problems, what exists per year, rider name matching, the TrainingPeaks import. |
| [operations/](operations/) | Running Velodrome on the university VM: what's on it, releases and rollback, the public site (Apache, login, certificate), SSH access, the dev backup. |
| [legacy-review/](legacy-review/) | Review of the old Velodrome (2021–2025). Background only; nothing here describes the new system. |

## Writing docs

- Put a new guide in the folder that matches its purpose, and add a row to the tables above.
- Open with one or two lines on who it's for and when to read it.
- Commands are Windows PowerShell, with Mac notes where they differ.
- Never put secrets, passwords or rider personal data in docs.
- `data/data-inventory.md` is generated: change `python -m velodrome.db.inventory`, not the file.
