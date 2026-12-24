"""/api/maps: last known positions, and the routes of one day.

Positions are the one-minute points of dbo.workout_details, which exist for rides from 2023 on.
Found in the data (2026-12-24): about 2% of the minutes have no position, and of the rides stored twice only one
copy has GPS, sometimes on another day than the copy without.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from datetime import date, datetime, timedelta
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import bindparam, text

from velodrome.api.contract import RiderId, RiderIds
from velodrome.api.deps import ReadConnection
from velodrome.data.periods import day_bounds
from velodrome.data.rules import ride_happened_sql

router = APIRouter(prefix="/api/maps", tags=["maps"])

LAST_KNOWN_DAYS = 7  # an older position is not shown, as in the old app

# --- Models


class Position(BaseModel):
    latitude: float  # degrees
    longitude: float


class RiderLocation(BaseModel):
    rider_id: RiderId
    position: Position | None  # null = no location
    recorded_at: datetime | None


class Route(BaseModel):
    ride_id: int
    rider_id: RiderId
    started_at: datetime
    points: list[Position]  # in riding order, without missing or 0,0 points; can be empty


# --- Queries


def _has_position_sql(alias: str) -> str:
    """SQL condition: this dbo.workout_details minute has a real position. A missing one fails the comparisons."""
    return f"""(
        {alias}.position_lat BETWEEN -90 AND 90 AND {alias}.position_long BETWEEN -180 AND 180
        AND NOT ({alias}.position_lat = 0 AND {alias}.position_long = 0)
    )"""


def _has_gps_sql(alias: str) -> str:
    """SQL value: 1 when this dbo.workouts row has any position, else 0."""
    return f"""CASE WHEN EXISTS (
        SELECT 1 FROM dbo.workout_details AS g WHERE g.w_id = {alias}.workout_id AND {_has_position_sql("g")}
    ) THEN 1 ELSE 0 END"""


# Per rider: the last position of the newest ride that has one.
LOCATIONS_SQL = text(
    f"""
    SELECT c.cyclist_id, p.workout_datetime, p.mil_s_offset, p.position_lat, p.position_long
    FROM dbo.cyclists AS c
    CROSS APPLY (
        SELECT TOP 1 w.workout_datetime, d.mil_s_offset, d.position_lat, d.position_long
        FROM dbo.workouts AS w
        JOIN dbo.workout_details AS d ON d.w_id = w.workout_id
        WHERE w.cyclist_id = c.cyclist_id
          AND w.workout_datetime >= :start AND w.workout_datetime < :end
          AND {_has_position_sql("d")}
        ORDER BY w.workout_datetime DESC, w.workout_id DESC, d.mil_s_offset DESC
    ) AS p
    WHERE c.cyclist_id IN :rider_ids
    """
).bindparams(bindparam("rider_ids", expanding=True))

# One row per point; a ride without GPS has one row without a position. Of a ride stored twice, on any day, the copy
# with GPS counts, then the lowest workout_id.
ROUTES_SQL = text(
    f"""
    SELECT w.workout_id, w.cyclist_id, w.workout_datetime, d.position_lat, d.position_long
    FROM dbo.workouts AS w
    LEFT JOIN dbo.workout_details AS d ON d.w_id = w.workout_id AND {_has_position_sql("d")}
    WHERE w.cyclist_id IN :rider_ids
      AND w.workout_datetime >= :start AND w.workout_datetime < :end
      AND {ride_happened_sql("w")}
      AND NOT EXISTS (
          SELECT 1 FROM dbo.workouts AS o
          WHERE o.workout_tp_id = w.workout_tp_id AND o.workout_id <> w.workout_id
            AND {ride_happened_sql("o")}
            AND ({_has_gps_sql("o")} > {_has_gps_sql("w")}
                 OR ({_has_gps_sql("o")} = {_has_gps_sql("w")} AND o.workout_id < w.workout_id))
      )
    ORDER BY w.cyclist_id, w.workout_datetime, w.workout_id, d.mil_s_offset
    """
).bindparams(bindparam("rider_ids", expanding=True))

# --- Shaping


def build_locations(rider_ids: Sequence[int], rows: Iterable[Mapping[str, Any]]) -> list[RiderLocation]:
    found = {row["cyclist_id"]: row for row in rows}
    return [_location(rider_id, found.get(rider_id)) for rider_id in rider_ids]


def _location(rider_id: int, row: Mapping[str, Any] | None) -> RiderLocation:
    if row is None:
        return RiderLocation(rider_id=rider_id, position=None, recorded_at=None)
    recorded_at = row["workout_datetime"] + timedelta(milliseconds=row["mil_s_offset"])
    return RiderLocation(rider_id=rider_id, position=_position(row), recorded_at=recorded_at)


def build_routes(rows: Iterable[Mapping[str, Any]]) -> list[Route]:
    """One route per ride. The rows of a ride are in riding order."""
    routes: dict[int, Route] = {}
    for row in rows:
        ride_id = row["workout_id"]
        if ride_id not in routes:
            routes[ride_id] = Route(
                ride_id=ride_id, rider_id=row["cyclist_id"], started_at=row["workout_datetime"], points=[]
            )
        if row["position_lat"] is not None:
            routes[ride_id].points.append(_position(row))
    return list(routes.values())


def _position(row: Mapping[str, Any]) -> Position:
    return Position(latitude=row["position_lat"], longitude=row["position_long"])


# --- Endpoints


@router.get("/locations", response_model=list[RiderLocation], summary="Last known position of each rider")
def locations(conn: ReadConnection, rider_ids: RiderIds) -> list[RiderLocation]:
    """One entry per requested rider, in the same order."""
    today = date.today()
    # Ride times are local to the rider, so a ride in Australia can already be on tomorrow's date.
    start, end = day_bounds(today - timedelta(days=LAST_KNOWN_DAYS), today + timedelta(days=1))
    rows = conn.execute(LOCATIONS_SQL, {"rider_ids": rider_ids, "start": start, "end": end}).mappings().all()
    return build_locations(rider_ids, rows)


@router.get("/routes", response_model=list[Route], summary="Rides of one day")
def routes(conn: ReadConnection, rider_ids: RiderIds, day: date) -> list[Route]:
    """One entry per ride. A rider without a ride that day has none."""
    start, end = day_bounds(day, day)
    return build_routes(conn.execute(ROUTES_SQL, {"rider_ids": rider_ids, "start": start, "end": end}).mappings().all())
