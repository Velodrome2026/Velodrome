"""Schema migrations: python -m velodrome.db.migrate <command>

    current              which revision the database is at
    history              all revisions, newest first
    upgrade [rev]        apply migrations up to rev (default: head)
    downgrade <rev>      undo migrations down to rev
    stamp <rev>          mark the database as being at rev without running anything
                         (once per existing database: stamp 0001_baseline)
    revision -m "..."    create a new, empty migration file (developers only)
    upgrade --sql        print the T-SQL instead of running it (no connection needed)

Uses the DB_* settings (.env, or the file named in VELODROME_ENV_FILE). Migrations change the
schema, so they need a login allowed to (on the VM: an admin login, not velodrome_app or
velodrome_importer).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from alembic import command
from alembic.config import Config

MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"


def alembic_config(output_buffer=None) -> Config:
    config = Config(output_buffer=output_buffer)
    config.set_main_option("path_separator", "os")
    config.set_main_option("script_location", str(MIGRATIONS_DIR))
    config.set_main_option("version_locations", str(MIGRATIONS_DIR / "versions"))
    # Revision files are named <id>_<slug>.py, e.g. 0002_importer_tables.py
    config.set_main_option("file_template", "%%(rev)s_%%(slug)s")
    return config


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m velodrome.db.migrate", description="Schema migrations (Alembic).")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("current")
    sub.add_parser("history")
    up = sub.add_parser("upgrade")
    up.add_argument("rev", nargs="?", default="head")
    up.add_argument("--sql", action="store_true", help="print the SQL, don't run it")
    down = sub.add_parser("downgrade")
    down.add_argument("rev")
    down.add_argument("--sql", action="store_true")
    stamp = sub.add_parser("stamp")
    stamp.add_argument("rev")
    rev = sub.add_parser("revision")
    rev.add_argument("-m", "--message", required=True)
    rev.add_argument("--rev-id", help="e.g. 0003 (default: next number)")
    args = parser.parse_args(argv)

    config = alembic_config()
    if args.cmd == "current":
        command.current(config, verbose=True)
    elif args.cmd == "history":
        command.history(config)
    elif args.cmd == "upgrade":
        command.upgrade(config, args.rev, sql=args.sql)
    elif args.cmd == "downgrade":
        command.downgrade(config, args.rev, sql=args.sql)
    elif args.cmd == "stamp":
        command.stamp(config, args.rev)
    elif args.cmd == "revision":
        command.revision(config, message=args.message, rev_id=args.rev_id or _next_rev_id())
    return 0


def _next_rev_id() -> str:
    numbers = [int(p.name[:4]) for p in (MIGRATIONS_DIR / "versions").glob("[0-9][0-9][0-9][0-9]_*.py")]
    return f"{max(numbers, default=0) + 1:04d}"


if __name__ == "__main__":
    sys.exit(main())
