"""GET /api/rides/{id}: one ride's summary, best power, and its minute-by-minute data (2023–2024).

The minute rows (dbo.workout_details) are already one-minute averages; they are passed through as
stored, with dropouts as null (never 0) and impossible values removed (see velodrome.data.rules).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel
from sqlalchemy import Connection, text

from velodrome.api.deps import get_connection
from velodrome.data.rules import (
    BEST_POWER_COLUMNS,
    HEART_RATE_RANGE,
    MAX_BEST_POWER_W,
    MAX_SPEED_MS,
    clean_rides_cte,
    is_race_title,
    power_and_hr_columns,
)
from velodrome.data.identity import team_roster_sql
from velodrome.teams import ALL_TEAM_IDS, sql_id_list

router = APIRouter(prefix="/api/rides", tags=["rides"])

OUR_TEAMS = sql_id_list(ALL_TEAM_IDS)
RideId = Annotated[int, Path(ge=1, description="Ride id (dbo.workouts.workout_id)")]


class BestPower(BaseModel):
    seconds: int
    watts: float


class Point(BaseModel):
    """One minute of the ride. Null means not recorded (or an impossible value)."""

    minute: float  # minutes from the start, pauses included
    power: float | None
    heart_rate: float | None
    cadence: float | None
    speed_kmh: float | None
    altitude_m: float | None
    distance_km: float | None
    left_pct: float | None  # left leg's share of power, 0–100
    temperature_c: float | None
    lat: float | None
    lon: float | None


class RideSummary(BaseModel):
    hours: float | None
    distance_km: float | None
    elevation_m: float | None
    tss: float | None
    intensity_factor: float | None
    avg_power: float | None
    normalized_power: float | None
    avg_hr: float | None
    avg_hr_source: str | None  # "summary" or "minutes" (the ride summary had no heart rate)


class RideDetail(BaseModel):
    id: int
    rider_id: int
    rider_name: str
    start: datetime
    title: str | None
    is_race: bool
    summary: RideSummary
    best_power: list[BestPower]
    points: list[Point]  # empty when the ride has no minute data (all rides before 2023)
    route_ends_hidden: bool  # GPS removed near the start and end (privacy)


_columns, _joins = power_and_hr_columns("r")
_best = ", ".join(f"p.{col} AS best_{sec}" for col, sec in BEST_POWER_COLUMNS)

RIDE_SQL = text(
    f"""
    WITH rides AS ({clean_rides_cte("w.workout_id = :id")})
    SELECT r.workout_id, r.cyclist_id, c.full_name, r.workout_datetime, r.workout_title, r.hours, r.distance_km,
           r.elevation_m, r.tss, r.intensity_factor, {_columns}, {_best}
    FROM rides AS r
    JOIN dbo.cyclists AS c ON c.cyclist_id = r.cyclist_id {_joins}
    WHERE EXISTS (SELECT 1 FROM ({team_roster_sql()}) AS ct WHERE ct.cyclist_id = r.cyclist_id)
    """
)

LOW_HR, HIGH_HR = HEART_RATE_RANGE
POINTS_SQL = text(
    f"""
    SELECT d.mil_s_offset / 60000.0 AS minute,
           CASE WHEN d.power >= 0 AND d.power <= 2000 THEN d.power END AS power,
           CASE WHEN d.heart_rate >= 30 AND d.heart_rate <= 230 THEN d.heart_rate END AS heart_rate,
           CASE WHEN d.cadence >= 0 AND d.cadence <= 200 THEN d.cadence END AS cadence,
           CASE WHEN d.speed >= 0 AND d.speed <= {MAX_SPEED_MS} THEN d.speed * 3.6 END AS speed_kmh,
           d.elevation AS altitude_m,
           CASE WHEN d.distance >= 0 THEN d.distance / 1000.0 END AS distance_km,
           CASE WHEN d.power_left > 0 AND d.power_right > 0
                THEN 100.0 * d.power_left / (d.power_left + d.power_right) END AS left_pct,
           d.temperature AS temperature_c,
           CASE WHEN ABS(d.position_lat) <= 90 AND ABS(d.position_long) <= 180
                 AND NOT (d.position_lat = 0 AND d.position_long = 0) THEN d.position_lat END AS lat,
           CASE WHEN ABS(d.position_lat) <= 90 AND ABS(d.position_long) <= 180
                 AND NOT (d.position_lat = 0 AND d.position_long = 0) THEN d.position_long END AS lon
    FROM dbo.workout_details AS d
    WHERE d.w_id = :id
    ORDER BY d.mil_s_offset
    """
)


ROUTE_PRIVACY_KM = 1.0  # GPS hidden for the first and last km: rides often start and end at home
ROUTE_PRIVACY_MINUTES = 3  # fallback when the ride has no distance


def hide_route_ends(points: list[Point]) -> int:
    """Remove lat/lon near the start and end of the ride. Returns how many points were hidden."""
    if not points:
        return 0
    total = max((p.distance_km for p in points if p.distance_km is not None), default=None)
    last_minute = points[-1].minute
    hidden = 0
    for p in points:
        if total is not None and p.distance_km is not None:
            near_end = p.distance_km < ROUTE_PRIVACY_KM or p.distance_km > total - ROUTE_PRIVACY_KM
        else:
            near_end = p.minute < ROUTE_PRIVACY_MINUTES or p.minute > last_minute - ROUTE_PRIVACY_MINUTES
        if near_end and p.lat is not None:
            p.lat = p.lon = None
            hidden += 1
    return hidden


def _r(value: Any, digits: int) -> float | None:
    return None if value is None else round(float(value), digits)


def build_ride(row: Mapping[str, Any], points: Iterable[Mapping[str, Any]]) -> RideDetail:
    pts = [
        Point(
            minute=round(float(p["minute"]), 2),
            power=_r(p["power"], 0),
            heart_rate=_r(p["heart_rate"], 0),
            cadence=_r(p["cadence"], 0),
            speed_kmh=_r(p["speed_kmh"], 1),
            altitude_m=_r(p["altitude_m"], 0),
            distance_km=_r(p["distance_km"], 2),
            left_pct=_r(p["left_pct"], 1),
            temperature_c=_r(p["temperature_c"], 0),
            lat=_r(p["lat"], 4),
            lon=_r(p["lon"], 4),
        )
        for p in points
    ]

    route_hidden = hide_route_ends(pts)

    avg_hr, source = row["avg_hr"], "summary" if row["avg_hr"] is not None else None
    if avg_hr is None:
        rates = [p.heart_rate for p in pts if p.heart_rate is not None and LOW_HR <= p.heart_rate <= HIGH_HR]
        if rates:
            avg_hr, source = sum(rates) / len(rates), "minutes"

    best = []
    for _, seconds in BEST_POWER_COLUMNS:
        watts = row[f"best_{seconds}"]
        if watts is not None and 0 < watts <= MAX_BEST_POWER_W:
            best.append(BestPower(seconds=seconds, watts=round(float(watts))))

    return RideDetail(
        id=int(row["workout_id"]),
        rider_id=int(row["cyclist_id"]),
        rider_name=" ".join(str(row["full_name"] or "Unknown rider").split()),
        start=row["workout_datetime"],
        title=" ".join(row["workout_title"].split()) if row["workout_title"] else None,
        is_race=is_race_title(row["workout_title"]),
        summary=RideSummary(
            hours=_r(row["hours"], 3),
            distance_km=_r(row["distance_km"], 1),
            elevation_m=_r(row["elevation_m"], 0),
            tss=_r(row["tss"], 0),
            intensity_factor=_r(row["intensity_factor"], 2),
            avg_power=_r(row["avg_power"], 0),
            normalized_power=_r(row["normalized_power"], 0),
            avg_hr=_r(avg_hr, 0),
            avg_hr_source=source,
        ),
        best_power=best,
        points=pts,
        route_ends_hidden=route_hidden > 0,
    )


@router.get("/{ride_id}", response_model=RideDetail, summary="One ride: summary, best power and minute data")
def ride_detail(conn: Annotated[Connection, Depends(get_connection)], ride_id: RideId) -> RideDetail:
    row = conn.execute(RIDE_SQL, {"id": ride_id}).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="No ride with this id for a team rider.")
    points = conn.execute(POINTS_SQL, {"id": ride_id}).mappings()
    return build_ride(row, points)
