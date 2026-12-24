"""The last day anyone has a value, per metric: where the data of a chart ends."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date, datetime

from sqlalchemy import Connection, text

from velodrome.data.metrics import METRICS
from velodrome.data.ride_values import RIDE_COLUMNS, WATTS_OF
from velodrome.data.rules import clean_rides_cte
from velodrome.data.weight import LAST_WEIGH_IN_SQL, read_weights

_COLUMNS = sorted(RIDE_COLUMNS)
_QUESTIONS = [m.key for m in METRICS.values() if m.group == "wellness"]

# Per rider, because W/kg also needs that rider's weight.
LAST_RIDES_SQL = text(
    f"""
    WITH rides AS ({clean_rides_cte("1 = 1")})
    SELECT r.cyclist_id, MAX(r.workout_datetime) AS last_ride,
           {", ".join(f"MAX(CASE WHEN r.{c} IS NOT NULL THEN r.workout_datetime END) AS {c}" for c in _COLUMNS)}
    FROM rides AS r
    GROUP BY r.cyclist_id
    """
)

LAST_ANSWERS_SQL = text(
    f"""
    SELECT {", ".join(f"MAX(CASE WHEN g.{q} IS NOT NULL THEN g.date_ END) AS {q}" for q in _QUESTIONS)}
    FROM dbo.gs_rider_responses AS g
    """
)


def read_last_days(conn: Connection) -> dict[str, date | None]:
    """A day for every key of METRICS, None when nobody has a value."""
    riders = conn.execute(LAST_RIDES_SQL).mappings().all()
    # Looking only at a rider's last ride is enough: a weight that counts for a ride counts for every later one.
    weights = read_weights(conn, [r["cyclist_id"] for r in riders])

    def last_with_weight(column: str) -> date | None:
        return _last_day(r[column] for r in riders if r[column] and weights[r["cyclist_id"]].for_ride(r[column]))

    last = {column: _last_day(r[column] for r in riders) for column in _COLUMNS}
    last |= {metric: last_with_weight(watts) for metric, watts in WATTS_OF.items()}
    last["ride_weight_kg"] = last_with_weight("last_ride")
    last["weight_kg"] = _last_day([conn.execute(LAST_WEIGH_IN_SQL).scalar_one()])
    return last | dict(conn.execute(LAST_ANSWERS_SQL).mappings().one())


def _last_day(times: Iterable[datetime | None]) -> date | None:
    latest = max((t for t in times if t is not None), default=None)
    return latest.date() if latest else None
