"""Data inventory: python -m velodrome.db.inventory

Read-only scan of what the database holds. For each table with data: row count, date range,
riders, rows and riders per year, and per column how much is filled. Writes a Markdown report
(default docs/data/data-inventory.md) with counts and ranges only: no names or other text values.
"""

from __future__ import annotations

import argparse
import sys
import time
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path

from sqlalchemy import Connection, text
from sqlalchemy.exc import SQLAlchemyError

from velodrome.db.check import _one_line
from velodrome.db.config import ConfigError, DbConfig
from velodrome.db.engine import get_engine

DEFAULT_OUT = Path("docs/data/data-inventory.md")

# Old website tables (logins, saved screens, contact details): not part of the data to display.
SKIP_TABLES = frozenset({"users", "coaches", "charts", "views", "pinned_cyclists", "sysdiagrams"})

# Columns whose min/max would say something about a person.
PRIVATE_COLUMNS = frozenset({"date_of_birth"})

# Years before this are summed into one "earlier" column in the per-year tables.
FIRST_YEAR_SHOWN = 2015

NUMERIC_TYPES = frozenset(
    {"int", "bigint", "smallint", "tinyint", "float", "real", "decimal", "numeric", "money", "smallmoney"}
)
DATE_TYPES = frozenset({"date", "datetime", "datetime2", "smalldatetime", "datetimeoffset"})
STRING_TYPES = frozenset({"varchar", "nvarchar", "char", "nchar"})


@dataclass(frozen=True)
class TableSpec:
    """How to find each row's date (or year) and rider. Expressions use alias t for the table."""

    date: str | None = None  # SQL date expression
    year: str | None = None  # SQL year expression, when there is no date (e.g. a season column)
    rider: str | None = None  # SQL expression identifying the rider
    join: str = ""  # extra FROM clause needed to reach the date or rider
    rider_label: str = "riders"


_VIA_WORKOUT = "LEFT JOIN dbo.workouts AS w ON w.workout_id = t.workout_id"

SPECS: dict[str, TableSpec] = {
    "workouts": TableSpec(date="t.workout_datetime", rider="t.cyclist_id"),
    "workouts_powers": TableSpec(date="w.workout_datetime", rider="w.cyclist_id", join=_VIA_WORKOUT),
    "workouts_hrs": TableSpec(date="w.workout_datetime", rider="w.cyclist_id", join=_VIA_WORKOUT),
    "workouts_speeds": TableSpec(date="w.workout_datetime", rider="w.cyclist_id", join=_VIA_WORKOUT),
    "workouts_cadences": TableSpec(date="w.workout_datetime", rider="w.cyclist_id", join=_VIA_WORKOUT),
    "workout_details": TableSpec(
        date="w.workout_datetime",
        rider="w.cyclist_id",
        join="LEFT JOIN dbo.workouts AS w ON w.workout_id = t.w_id",
    ),
    "normalized_workouts_powers": TableSpec(date="t.workout_date", rider="t.cyclist_id"),
    "metrics": TableSpec(date="t.date_time", rider="t.athlete_id"),
    "gs_rider_responses": TableSpec(date="t.date_", rider="t.rider_name", rider_label="names"),
    "gs_rider_illnesses": TableSpec(date="t.date_", rider="t.rider_name", rider_label="names"),
    "gs_rider_injuries": TableSpec(date="t.date_", rider="t.rider_name", rider_label="names"),
    "gs_rider_crashes": TableSpec(date="t.date_", rider="t.rider_name", rider_label="names"),
    "gs_rider_equipments": TableSpec(date="t.date_", rider="t.rider_name", rider_label="names"),
    "gs_rider_weights": TableSpec(date="t.date_of_test", rider="t.name", rider_label="names"),
    "gs_coach_responses": TableSpec(date="t.date_", rider="t.rider", rider_label="names"),
    "gs_race_results": TableSpec(date="t.date_", rider="t.rider", rider_label="names"),
    "cyclists_teams": TableSpec(year="t.season", rider="t.cyclist_id"),
    "teams": TableSpec(year="t.season"),
    "stages": TableSpec(date="t.stage_date"),
    "stages_results": TableSpec(date="s.stage_date", join="LEFT JOIN dbo.stages AS s ON s.stage_id = t.stage_id"),
}


@dataclass
class ColumnStats:
    name: str
    type: str
    filled: int
    nonzero: int | None = None  # numeric and bit columns
    distinct: int | None = None  # text columns
    min: object = None  # numeric and date columns
    max: object = None


@dataclass
class TableStats:
    name: str
    rows: int
    columns: list[ColumnStats] = field(default_factory=list)
    first: object = None  # first date (or year)
    last: object = None
    riders: int | None = None
    rider_label: str = "riders"
    by_year: dict[int | None, tuple[int, int | None]] = field(default_factory=dict)  # year -> (rows, riders)

    @property
    def empty_columns(self) -> list[str]:
        return [c.name for c in self.columns if c.filled == 0]


def quote(name: str) -> str:
    """Bracket-quote a SQL Server identifier."""
    return "[" + name.replace("]", "]]") + "]"


def is_id(name: str) -> bool:
    lowered = name.lower()
    return lowered == "id" or lowered.endswith("_id") or lowered == "w_id"


def column_exprs(index: int, name: str, sql_type: str) -> list[tuple[str, str]]:
    """(alias, SQL expression) pairs computing the stats for one column."""
    col = f"t.{quote(name)}"
    p = f"c{index}_"
    if sql_type in STRING_TYPES:
        trimmed = f"NULLIF(LTRIM(RTRIM({col})), '')"
        return [
            (p + "filled", f"SUM(CASE WHEN {trimmed} IS NOT NULL THEN 1 ELSE 0 END)"),
            (p + "distinct", f"COUNT(DISTINCT {trimmed})"),
        ]
    exprs = [(p + "filled", f"SUM(CASE WHEN {col} IS NOT NULL THEN 1 ELSE 0 END)")]
    if sql_type == "bit":
        exprs.append((p + "nonzero", f"SUM(CASE WHEN {col} = 1 THEN 1 ELSE 0 END)"))
    elif sql_type in NUMERIC_TYPES:
        exprs.append((p + "nonzero", f"SUM(CASE WHEN {col} <> 0 THEN 1 ELSE 0 END)"))
        if not is_id(name):  # an id's min/max points at one person or ride and says nothing
            exprs += [(p + "min", f"MIN({col})"), (p + "max", f"MAX({col})")]
    elif sql_type in DATE_TYPES and name not in PRIVATE_COLUMNS:
        exprs += [(p + "min", f"MIN({col})"), (p + "max", f"MAX({col})")]
    return exprs


def column_stats_sql(table: str, columns: list[tuple[str, str]]) -> str:
    parts = ["COUNT_BIG(*) AS n"]
    for i, (name, sql_type) in enumerate(columns):
        parts += [f"{expr} AS {alias}" for alias, expr in column_exprs(i, name, sql_type)]
    return f"SELECT {', '.join(parts)} FROM dbo.{quote(table)} AS t"


def year_expr(spec: TableSpec) -> str | None:
    if spec.year:
        return spec.year
    return f"YEAR({spec.date})" if spec.date else None


def summary_sql(table: str, spec: TableSpec) -> str | None:
    """First/last date (or year) and distinct riders over the whole table."""
    when = spec.date or spec.year
    if not when and not spec.rider:
        return None
    first = f"MIN({when})" if when else "NULL"
    last = f"MAX({when})" if when else "NULL"
    riders = f"COUNT(DISTINCT {spec.rider})" if spec.rider else "NULL"
    return (
        f"SELECT {first} AS first, {last} AS last, {riders} AS riders "
        f"FROM dbo.{quote(table)} AS t {spec.join}".strip()
    )


def by_year_sql(table: str, spec: TableSpec) -> str | None:
    year = year_expr(spec)
    if not year:
        return None
    riders = f"COUNT(DISTINCT {spec.rider})" if spec.rider else "NULL"
    return (
        f"SELECT {year} AS y, COUNT_BIG(*) AS n, {riders} AS r "
        f"FROM dbo.{quote(table)} AS t {spec.join} GROUP BY {year}"
    )


TABLES_SQL = text(
    """
    SELECT t.name, SUM(p.rows) AS row_count
    FROM sys.tables AS t
    JOIN sys.schemas AS s ON s.schema_id = t.schema_id AND s.name = 'dbo'
    JOIN sys.partitions AS p ON p.object_id = t.object_id AND p.index_id IN (0, 1)
    WHERE t.is_ms_shipped = 0
    GROUP BY t.name
    """
)

COLUMNS_SQL = text(
    """
    SELECT c.name, TYPE_NAME(c.system_type_id) AS sql_type
    FROM sys.columns AS c
    WHERE c.object_id = OBJECT_ID(:table)
    ORDER BY c.column_id
    """
)


def list_tables(conn: Connection) -> dict[str, int]:
    """dbo tables and their approximate row counts (from metadata)."""
    return {name: int(count) for name, count in conn.execute(TABLES_SQL)}


def scan_table(conn: Connection, table: str) -> TableStats:
    columns = [(n, t) for n, t in conn.execute(COLUMNS_SQL, {"table": f"dbo.{quote(table)}"})]
    row = conn.execute(text(column_stats_sql(table, columns))).mappings().one()
    stats = TableStats(name=table, rows=int(row["n"]))
    for i, (name, sql_type) in enumerate(columns):
        p = f"c{i}_"
        stats.columns.append(
            ColumnStats(
                name=name,
                type=sql_type,
                filled=int(row[p + "filled"] or 0),
                nonzero=_int_or_none(row.get(p + "nonzero")),
                distinct=_int_or_none(row.get(p + "distinct")),
                min=row.get(p + "min"),
                max=row.get(p + "max"),
            )
        )

    spec = SPECS.get(table, TableSpec())
    stats.rider_label = spec.rider_label
    if sql := summary_sql(table, spec):
        s = conn.execute(text(sql)).mappings().one()
        stats.first, stats.last = s["first"], s["last"]
        stats.riders = _int_or_none(s["riders"])
    if sql := by_year_sql(table, spec):
        for y, n, r in conn.execute(text(sql)):
            stats.by_year[None if y is None else int(y)] = (int(n), _int_or_none(r))
    return stats


def _int_or_none(value: object) -> int | None:
    return None if value is None else int(value)


def collect(conn: Connection, only: list[str] | None = None, progress=None) -> tuple[list[TableStats], list[str]]:
    """Scan every non-empty table (or only the given ones). Returns (stats, names of empty tables)."""
    tables = list_tables(conn)
    names = sorted(only) if only else sorted(tables)
    empty = sorted(t for t in names if tables.get(t, 0) == 0 and t not in SKIP_TABLES)
    result = []
    for table in names:
        if table in SKIP_TABLES or tables.get(table, 0) == 0:
            continue
        started = time.monotonic()
        result.append(scan_table(conn, table))
        if progress:
            progress(f"  {table:<28} {time.monotonic() - started:5.1f}s")
    result.sort(key=lambda s: -s.rows)
    return result, empty


# --- Markdown ----------------------------------------------------------------------


def fmt_value(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, bool):
        return str(int(value))
    if isinstance(value, float):
        return f"{value:,.0f}" if abs(value) >= 1000 else f"{value:,.4g}"
    if isinstance(value, int):
        return f"{value:,}" if abs(value) >= 10000 else str(value)
    return str(value)


def pct(part: int | None, whole: int) -> str:
    if part is None:
        return ""
    if whole == 0:
        return "–"
    share = 100 * part / whole
    if part == 0:
        return "0%"
    if share < 1:
        return "<1%"
    if share > 99 and part < whole:
        return ">99%"
    return f"{share:.0f}%"


def _year_columns(tables: list[TableStats]) -> list[int]:
    years = {y for t in tables for y in t.by_year if y is not None and y >= FIRST_YEAR_SHOWN}
    return list(range(min(years), max(years) + 1)) if years else []


def _year_matrix(tables: list[TableStats], years: list[int], riders: bool) -> list[str]:
    """Rows (or riders) per year. Rows before FIRST_YEAR_SHOWN are summed; riders can't be, so
    that column is left out of the riders table."""
    pick = 1 if riders else 0
    header = ["Table", *([] if riders else [f"Before {FIRST_YEAR_SHOWN}"]), *map(str, years), "No date"]
    lines = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    for t in tables:
        if not t.by_year:
            continue
        cells = [f"`{t.name}`"]
        if not riders:
            earlier = sum(v[0] for y, v in t.by_year.items() if y is not None and y < FIRST_YEAR_SHOWN)
            cells.append(f"{earlier:,}" if earlier else "")
        for key in [*years, None]:
            value = t.by_year.get(key, (None, None))[pick]
            cells.append(f"{value:,}" if value else "")
        lines.append("| " + " | ".join(cells) + " |")
    return lines


def render(tables: list[TableStats], empty_tables: list[str], db_name: str, generated: datetime) -> str:
    out = [
        "# Data inventory",
        "",
        f"Generated by `python -m velodrome.db.inventory` on {generated:%Y-%m-%d %H:%M} from `{db_name}`.",
        "Re-run it after the data changes. Counts and ranges only: no names or text values.",
        "",
        "- **Filled**: share of rows where the column has a value (empty text counts as missing).",
        "- **Non-zero**: share of rows where a number column is not 0.",
        "- **Riders**: distinct rider ids. **Names**: distinct typed rider names in the team forms "
        "(one rider can have several spellings).",
        f"- Not scanned: the old website tables ({', '.join(f'`{t}`' for t in sorted(SKIP_TABLES))}).",
        "",
        "## Tables",
        "",
        "| Table | Rows | From | To | Riders / names | Columns | Empty columns |",
        "|---|---|---|---|---|---|---|",
    ]
    for t in tables:
        who = "" if t.riders is None else f"{t.riders:,} {t.rider_label}"
        out.append(
            f"| `{t.name}` | {t.rows:,} | {fmt_value(t.first)} | {fmt_value(t.last)} | {who} "
            f"| {len(t.columns)} | {len(t.empty_columns)} |"
        )
    if empty_tables:
        out += ["", "Empty tables (0 rows): " + ", ".join(f"`{t}`" for t in empty_tables) + "."]

    years = _year_columns(tables)
    if years:
        out += ["", "## Rows per year", ""]
        out += _year_matrix(tables, years, riders=False)
        out += ["", "## Riders (or names) per year", ""]
        out += _year_matrix([t for t in tables if t.riders is not None], years, riders=True)
        out += ["", "\"No date\" means the row has no date, or no matching ride or stage to take it from."]

    out += ["", "## Columns per table", ""]
    for t in tables:
        out += [
            "<details>",
            f"<summary><code>{t.name}</code>: {t.rows:,} rows, {len(t.columns)} columns, "
            f"{len(t.empty_columns)} empty</summary>",
            "",
            "| Column | Type | Filled | Non-zero | Distinct | Min | Max |",
            "|---|---|---|---|---|---|---|",
        ]
        for c in t.columns:
            name = f"`{c.name}`" + (" (empty)" if c.filled == 0 else "")
            out.append(
                f"| {name} | {c.type} | {pct(c.filled, t.rows)} | {pct(c.nonzero, t.rows)} "
                f"| {fmt_value(c.distinct)} | {fmt_value(c.min)} | {fmt_value(c.max)} |"
            )
        out += ["", "</details>", ""]
    return "\n".join(out).rstrip() + "\n"


# --- Command line ------------------------------------------------------------------


def run(config: DbConfig, out: Path, only: list[str] | None = None) -> None:
    engine = get_engine(config)
    print(f"Scanning {config.describe()} (read-only)...", file=sys.stderr)
    with engine.connect() as conn:
        db_name = conn.execute(text("SELECT DB_NAME()")).scalar_one()
        tables, empty = collect(conn, only, progress=lambda m: print(m, file=sys.stderr))
        conn.rollback()  # nothing was written; make that explicit
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(render(tables, empty, db_name, datetime.now()), encoding="utf-8")
    print(f"Wrote {out} ({len(tables)} tables)", file=sys.stderr)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m velodrome.db.inventory", description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help=f"report path (default {DEFAULT_OUT})")
    parser.add_argument("--tables", help="comma-separated table names (default: all non-empty tables)")
    args = parser.parse_args(argv)
    only = [t.strip() for t in args.tables.split(",") if t.strip()] if args.tables else None

    try:
        run(DbConfig.from_env(), args.out, only)
    except ConfigError as exc:
        print(f"Config error: {exc}", file=sys.stderr)
        return 1
    except SQLAlchemyError as exc:
        print(f"Database error: {_one_line(exc)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
