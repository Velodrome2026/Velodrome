# Schema migrations (Alembic)

For anyone who changes the database schema or sets up a database. The rule (CLAUDE.md): **schema
changes only through migrations**, never by hand.

## Where they are

`src/velodrome/migrations/versions/`, one file per change, numbered: `0001_baseline.py`,
`0002_importer_tables.py`, … They live inside the package so that every release carries the
migrations that match its code (a release ships only the `velodrome` wheel).

`0001_baseline` is the schema kept from the old system. It changes nothing.

## Commands (Windows PowerShell)

```powershell
python -m velodrome.db.migrate current            # which revision the database is at
python -m velodrome.db.migrate history            # all revisions
python -m velodrome.db.migrate upgrade            # apply everything up to the newest
python -m velodrome.db.migrate upgrade --sql      # print the T-SQL only (no connection)
python -m velodrome.db.migrate revision -m "add x to y"   # new empty migration file
```

They use the same `DB_*` settings as everything else (`.env`, or the file in `VELODROME_ENV_FILE`).

## Once per existing database

Dev backups from 2026-12-24 on, and the VM database, already record their revision (`migrate current`
shows it): just run `upgrade`. Never `stamp` them, or migrations that already ran would run again.

A database restored from an older dev backup (2026-11-14 or before) has the baseline schema, but Alembic
doesn't know that yet. Mark it once, then upgrade:

```powershell
python -m velodrome.db.migrate stamp 0001_baseline
python -m velodrome.db.migrate upgrade
```

## Writing a migration

- Write the DDL explicitly with `op.execute(...)` or `op.create_table(...)`. There are no models to
  autogenerate from.
- Existing table and column names stay as they are in the database.
- Make it safe to run on the VM database and on a restored dev backup: they can differ slightly
  (see [database.md](database.md), "Live VM database vs dev backup").
- Give it a `downgrade()` when that's possible without losing data.
- `pytest tests/unit/test_migrations.py` checks there's one chain and the T-SQL renders.

## On the VM

The app's `velodrome_app` login can only read and the importer's login can't change the schema, so
migrations run with an admin login, by hand, before the release that needs them is switched on:

```powershell
$env:VELODROME_ENV_FILE = "C:\VelodromeApp\.env.migrate"   # admin login, not in git
$env:PYTHONPATH = "C:\VelodromeApp\prod\current\lib"
C:\VelodromeApp\python313\python.exe -m velodrome.db.migrate upgrade --sql   # review first, don't run it
C:\VelodromeApp\python313\python.exe -m velodrome.db.migrate upgrade
```

Run migrations with `migrate upgrade`, not by pasting the `--sql` script into SSMS or sqlcmd. The script
splits into batches (`GO`), and a guard's `THROW` stops only its own batch there, so the rest would still
run and mark the database as migrated. `migrate upgrade` runs it all in one transaction.
