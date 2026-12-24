"""The rides behind a chart: one row per real ride, with the cleaned values of the chosen metrics."""

from __future__ import annotations

from collections.abc import Collection, Sequence
from datetime import date, datetime, time, timedelta

from sqlalchemy import Connection, RowMapping, bindparam, text

from velodrome.data.metrics import METRICS
from velodrome.data.rules import clean_rides_cte

# The metrics stored with the ride itself. W/kg and weight need the rider's weight (#30), wellness the
# questionnaire (#40).
RIDE_METRICS = frozenset(
    m.key for m in METRICS.values() if m.group in ("training", "power") and not m.key.endswith("_wkg")
)


def read_rides(
    conn: Connection, rider_ids: Sequence[int], start_date: date, end_date: date, metrics: Collection[str]
) -> Sequence[RowMapping]:
    """Rides by rider and time, both days included. A column per metric; temperature also brings its low and high."""
    unknown = set(metrics) - RIDE_METRICS
    if unknown:
        raise ValueError(f"not ride metrics: {', '.join(sorted(unknown))}")
    columns = sorted(set(metrics))
    if "temperature_c" in columns:
        columns += ["temperature_low_c", "temperature_high_c"]
    rides = clean_rides_cte("w.cyclist_id IN :rider_ids AND w.workout_datetime >= :start AND w.workout_datetime < :end")
    # Only names from RIDE_METRICS get into the SQL text.
    query = text(
        f"""
        WITH rides AS ({rides})
        SELECT {", ".join(f"r.{c}" for c in ("workout_id", "cyclist_id", "workout_datetime", *columns))}
        FROM rides AS r
        ORDER BY r.cyclist_id, r.workout_datetime, r.workout_id
        """
    ).bindparams(bindparam("rider_ids", expanding=True))
    last_day = min(end_date, date.max - timedelta(days=1))  # the day after date.max doesn't exist
    params = {
        "rider_ids": list(rider_ids),
        "start": datetime.combine(start_date, time.min),
        "end": datetime.combine(last_day + timedelta(days=1), time.min),
    }
    return conn.execute(query, params).mappings().all()
