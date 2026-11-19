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

A database restored from the dev backup (or the VM database) already has the baseline schema, but
Alembic doesn't know that yet. Check first, then mark it once and upgrade:

```powershell
python -m velodrome.db.migrate current            # no revision listed: not marked yet
python -m velodrome.db.migrate stamp 0001_baseline
python -m velodrome.db.migrate upgrade
```

Stamp only a database that `current` shows with no revision. Stamping a migrated database back to
the baseline makes the next `upgrade` try to create tables that already exist. The integration tests
(`tests/integration/conftest.py`) stamp and upgrade an unmarked database themselves, so after
`pytest -m integration` the database is already at the newest revision. If a database was stamped
back by mistake, `stamp head` puts the marker right; it runs no SQL.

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
C:\VelodromeApp\python313\python.exe -m velodrome.db.migrate upgrade --sql   # review first
C:\VelodromeApp\python313\python.exe -m velodrome.db.migrate upgrade
```
