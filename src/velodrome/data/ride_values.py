"""The rides behind a chart: one row per real ride, with the cleaned values of the chosen metrics."""

from __future__ import annotations

from collections.abc import Collection, Sequence
from datetime import date, datetime, time, timedelta
from typing import Any

from sqlalchemy import Connection, bindparam, text

from velodrome.data.metrics import METRICS
from velodrome.data.rules import clean_rides_cte
from velodrome.data.weight import read_weights

# The metrics that belong to a ride. The others are weigh-ins (`weight_kg`) and the questionnaire (#40).
RIDE_METRICS = frozenset(m.key for m in METRICS.values() if m.group in ("training", "power")) | {"ride_weight_kg"}


def read_rides(
    conn: Connection, rider_ids: Sequence[int], start_date: date, end_date: date, metrics: Collection[str]
) -> list[dict[str, Any]]:
    """Rides by rider and time, both days included, with a key per metric; temperature also brings its low and high.

    W/kg divides by the rider's weight for that ride (data/weight.py), and is None without one. Such rides also have
    `is_profile_weight`. Take every W/kg from here, so that it is the same in the whole app.
    """
    unknown = set(metrics) - RIDE_METRICS
    if unknown:
        raise ValueError(f"not ride metrics: {', '.join(sorted(unknown))}")
    per_kg = {m: m.removesuffix("kg") for m in metrics if m.endswith("_wkg")}  # power_5s_wkg -> power_5s_w
    needs_weight = bool(per_kg) or "ride_weight_kg" in metrics
    columns = sorted((set(metrics) | set(per_kg.values())) - set(per_kg) - {"ride_weight_kg"})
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
    found = [dict(row) for row in conn.execute(query, params).mappings().all()]
    if not needs_weight:
        return found
    weights = read_weights(conn, rider_ids)
    for ride in found:
        weight = weights[ride["cyclist_id"]].for_ride(ride["workout_datetime"])
        ride["ride_weight_kg"] = weight.kg if weight else None
        ride["is_profile_weight"] = weight.is_profile if weight else False
        for metric, watts in per_kg.items():
            ride[metric] = ride[watts] / weight.kg if weight and ride[watts] is not None else None
    return found
