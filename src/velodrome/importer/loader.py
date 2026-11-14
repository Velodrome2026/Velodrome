"""Writes TrainingPeaks data into the existing tables (docs/data/tp-ingestion-spec.md, section 7).

Every function takes an open Connection inside a transaction the caller owns: the jobs run one
transaction per ride, and the tests roll everything back.

- workouts: insert or update on workout_tp_id. There's no unique key and some TP ids are stored
  twice (old data): the row with the lowest workout_id is updated, the others are left alone.
  cyclist_id is set on insert and never changed by an update.
- workouts_powers / _hrs / _speeds / _cadences: one row per ride, replaced.
- workout_details: replaced as a whole when there is a stream; an empty stream leaves the existing
  minutes alone.
- metrics: insert or update on (athlete_id, date_time); athlete_id is our cyclist_id. Only the
  columns TP sent are updated.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import Connection, text

from velodrome.importer.mapping import MetricRow

SUMMARY_TABLES = ("workouts_powers", "workouts_hrs", "workouts_speeds", "workouts_cadences")


@dataclass(frozen=True)
class Existing:
    workout_id: int
    cyclist_id: int | None
    last_modified: datetime | None
    copies: int


def existing_workouts(conn: Connection, tp_ids: Iterable[int]) -> dict[int, Existing]:
    """workout_tp_id -> the row the importer updates (lowest workout_id), for ids already in the DB."""
    ids = sorted({int(i) for i in tp_ids})
    out: dict[int, Existing] = {}
    for start in range(0, len(ids), 500):
        part = ids[start : start + 500]
        rows = conn.execute(
            text(
                f"""
                SELECT w.workout_tp_id, w.workout_id, w.cyclist_id, w.last_modified_date, x.copies
                FROM (SELECT workout_tp_id, MIN(workout_id) AS workout_id, COUNT(*) AS copies
                      FROM dbo.workouts WHERE workout_tp_id IN ({", ".join(str(i) for i in part)})
                      GROUP BY workout_tp_id) AS x
                JOIN dbo.workouts AS w ON w.workout_id = x.workout_id
                """
            )
        ).all()
        for r in rows:
            out[int(r.workout_tp_id)] = Existing(r.workout_id, r.cyclist_id, r.last_modified_date, r.copies)
    return out


def needs_load(existing: Existing | None, tp_last_modified: datetime | None, *, refetch: bool = False) -> bool:
    """Gap check: load when the ride is new, when asked to, or when TP changed it since we loaded it.

    Old rows have no last_modified_date: they count as up to date (no re-download of 2024).
    """
    if existing is None or refetch:
        return True
    if existing.last_modified is None or tp_last_modified is None:
        return False
    return tp_last_modified > existing.last_modified


def upsert_workout(conn: Connection, row: Mapping[str, Any]) -> tuple[int, bool]:
    """(workout_id, inserted?)"""
    current = existing_workouts(conn, [row["workout_tp_id"]]).get(int(row["workout_tp_id"]))
    if current is not None:
        cols = [c for c in row if c not in ("workout_tp_id", "cyclist_id")]
        conn.execute(
            text(f"UPDATE dbo.workouts SET {', '.join(f'[{c}] = :{_p(c)}' for c in cols)} WHERE workout_id = :wid"),
            {**{_p(c): row[c] for c in cols}, "wid": current.workout_id},
        )
        return current.workout_id, False
    cols = list(row)
    workout_id = conn.execute(
        text(
            f"INSERT INTO dbo.workouts ({', '.join(f'[{c}]' for c in cols)}) OUTPUT inserted.workout_id "
            f"VALUES ({', '.join(':' + _p(c) for c in cols)})"
        ),
        {_p(c): row[c] for c in cols},
    ).scalar_one()
    return int(workout_id), True


def replace_summaries(conn: Connection, workout_id: int, rows: Mapping[str, Mapping[str, Any]]) -> None:
    for table in SUMMARY_TABLES:
        values = dict(rows.get(table) or {})
        conn.execute(text(f"DELETE FROM dbo.{table} WHERE workout_id = :wid"), {"wid": workout_id})
        cols = ["workout_id", *values]
        conn.execute(
            text(f"INSERT INTO dbo.{table} ({', '.join(f'[{c}]' for c in cols)}) VALUES ({', '.join(':' + _p(c) for c in cols)})"),
            {_p("workout_id"): workout_id, **{_p(c): v for c, v in values.items()}},
        )


def replace_details(conn: Connection, workout_id: int, minutes: list[Mapping[str, Any]]) -> int:
    if not minutes:
        return 0
    conn.execute(text("DELETE FROM dbo.workout_details WHERE w_id = :wid"), {"wid": workout_id})
    cols = list(minutes[0])
    conn.execute(
        text(f"INSERT INTO dbo.workout_details (w_id, {', '.join(f'[{c}]' for c in cols)}) VALUES (:w_id, {', '.join(':' + c for c in cols)})"),
        [{"w_id": workout_id, **m} for m in minutes],
    )
    return len(minutes)


def load_ride(
    conn: Connection,
    workout_row: Mapping[str, Any],
    summaries: Mapping[str, Mapping[str, Any]],
    minutes: list[Mapping[str, Any]],
) -> tuple[int, bool]:
    workout_id, inserted = upsert_workout(conn, workout_row)
    replace_summaries(conn, workout_id, summaries)
    replace_details(conn, workout_id, minutes)
    return workout_id, inserted


def upsert_metrics(conn: Connection, cyclist_id: int, rows: Iterable[MetricRow]) -> int:
    n = 0
    for r in rows:
        cols = list(r.values)
        if not cols:
            continue
        params = {_p(c): r.values[c] for c in cols} | {"aid": cyclist_id, "dt": r.date_time}
        updated = conn.execute(
            text(f"UPDATE dbo.metrics SET {', '.join(f'[{c}] = :{_p(c)}' for c in cols)} WHERE athlete_id = :aid AND date_time = :dt"),
            params,
        ).rowcount
        if not updated:
            conn.execute(
                text(f"INSERT INTO dbo.metrics (athlete_id, date_time, {', '.join(f'[{c}]' for c in cols)}) VALUES (:aid, :dt, {', '.join(':' + _p(c) for c in cols)})"),
                params,
            )
        n += 1
    return n


def _p(column: str) -> str:
    """Bind-parameter name for a column ('IF' is fine as a column, not as a parameter everywhere)."""
    return "p_" + column.lower()
