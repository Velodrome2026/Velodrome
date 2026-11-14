"""Connection check: python -m velodrome.db.check

Prints the server version, database name, collations and approximate row counts
of the main tables. Exits 1 with a one-line message when the connection fails.
"""

from __future__ import annotations

import argparse
import sys
import traceback

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, SQLAlchemyError

from velodrome.db.config import ConfigError, DbConfig
from velodrome.db.engine import get_engine

MAIN_TABLES = (
    "cyclists",
    "teams",
    "cyclists_teams",
    "workouts",
    "workout_details",
    "workouts_powers",
    "workouts_hrs",
    "workouts_speeds",
    "workouts_cadences",
    "metrics",
)

SERVER_INFO = text(
    """
    SELECT @@VERSION AS version,
           DB_NAME() AS db_name,
           CAST(SERVERPROPERTY('Edition') AS nvarchar(128)) AS edition,
           CAST(SERVERPROPERTY('Collation') AS nvarchar(128)) AS server_collation,
           CAST(DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS nvarchar(128)) AS db_collation
    """
)

# Row counts from partition metadata: instant even for workout_details, but approximate.
# sys.partitions only needs metadata visibility (sys.dm_db_partition_stats needs VIEW DATABASE STATE).
TABLE_ROWS = text(
    """
    SELECT t.name, SUM(p.rows) AS row_count
    FROM sys.tables AS t
    JOIN sys.partitions AS p ON p.object_id = t.object_id AND p.index_id IN (0, 1)
    WHERE t.is_ms_shipped = 0
    GROUP BY t.name
    """
)


def run(config: DbConfig) -> None:
    engine = get_engine(config)
    with engine.connect() as conn:
        info = conn.execute(SERVER_INFO).mappings().one()
        rows = {name.lower(): count for name, count in conn.execute(TABLE_ROWS)}

    print(f"Connected:        {config.describe()}")
    print(f"Server:           {info['version'].splitlines()[0].strip()}")
    print(f"Edition:          {info['edition']}")
    print(f"Database:         {info['db_name']}")
    print(f"Server collation: {info['server_collation']}")
    print(f"DB collation:     {info['db_collation']}")
    print(f"Tables:           {len(rows)}")
    print()
    print("Main tables (approximate row counts):")
    width = max(len(t) for t in MAIN_TABLES)
    for table in MAIN_TABLES:
        count = rows.get(table)
        shown = "missing" if count is None else f"{count:,}"
        print(f"  {table:<{width}}  {shown:>12}")


def _one_line(exc: BaseException) -> str:
    if isinstance(exc, DBAPIError) and exc.orig is not None:
        exc = exc.orig
    message = str(exc).strip().splitlines()
    return f"{type(exc).__name__}: {message[0] if message else ''}"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m velodrome.db.check", description=__doc__.splitlines()[0])
    parser.add_argument("--verbose", action="store_true", help="show the full traceback on errors")
    args = parser.parse_args(argv)

    try:
        config = DbConfig.from_env()
        run(config)
    except ConfigError as exc:
        print(f"Config error: {exc}", file=sys.stderr)
        return 1
    except ImportError as exc:
        # pyodbc missing, or its native library (unixODBC on Mac/Linux) not installed.
        print(f"Driver error: {_one_line(exc)}", file=sys.stderr)
        if args.verbose:
            traceback.print_exc()
        return 1
    except SQLAlchemyError as exc:
        print(f"Database error: {_one_line(exc)}", file=sys.stderr)
        if args.verbose:
            traceback.print_exc()
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
