"""/api/power-benchmarks, /api/rider-classes, /api/power-filter. Still sample data: the filter (#41).

All three read the same benchmark table, `data/benchmarks.py`.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import bindparam, text

from velodrome.api.contract import PowerUnit, RadarDuration, RiderId, RosterQuery, Season, TeamKey, sample_data
from velodrome.api.deps import ReadConnection
from velodrome.data.benchmarks import BENCHMARKS, PERCENTILES
from velodrome.data.identity import season_roster_sql
from velodrome.data.ride_values import read_rides
from velodrome.data.rider_class import CLASS_METRICS, RiderClassKey, build_rider_class
from velodrome.teams import TEAM_IDS

router = APIRouter(prefix="/api", tags=["power profile"])

Percentile = Literal["10", "25", "50", "75", "90"]

# --- Models


class Benchmark(BaseModel):
    duration: RadarDuration
    unit: PowerUnit
    p10: float
    p25: float
    p50: float
    p75: float
    p90: float


class RiderClass(BaseModel):
    rider_id: RiderId
    rider_class: RiderClassKey | None  # null = no rides in the date range
    strengths: list[RiderClassKey]  # the limits the rider passes; two or more make an all-rounder


class PowerFilterQuery(BaseModel):
    team: TeamKey
    season: Season
    duration: RadarDuration
    unit: PowerUnit
    percentile: Percentile
    months: Literal["3", "6", "12"]  # counted back from today, as in the old app


class PowerFilterResult(BaseModel):
    start_date: date  # the period that was used, both days included
    end_date: date
    threshold: float  # in the requested unit
    rider_ids: list[RiderId]  # riders whose best is above the threshold; can be empty


# --- Queries

ROSTER_SQL = text(season_roster_sql()).bindparams(bindparam("team_ids", expanding=True))

# --- Endpoints


@router.get("/power-benchmarks", response_model=list[Benchmark], summary="Benchmark levels per duration, W and W/kg")
def benchmarks() -> list[Benchmark]:
    return [
        Benchmark(duration=duration, unit=unit, **{f"p{p}": level for p, level in zip(PERCENTILES, levels)})
        for unit, durations in BENCHMARKS.items()
        for duration, levels in durations.items()
    ]


@router.get("/rider-classes", response_model=list[RiderClass], summary="Each rider's class in the date range")
def rider_classes(conn: ReadConnection, query: Annotated[RosterQuery, Query()]) -> list[RiderClass]:
    """Every rider of the roster, by id. An empty list when there is no roster."""
    params = {"season": query.season, "team_ids": TEAM_IDS[query.team]}
    rides_of: dict[int, list[dict[str, Any]]] = {
        row["cyclist_id"]: []
        for row in conn.execute(ROSTER_SQL, params).mappings()
    }
    if not rides_of:
        return []
    for ride in read_rides(conn, list(rides_of), query.start_date, query.end_date, CLASS_METRICS):
        rides_of[ride["cyclist_id"]].append(ride)
    classes = {rider_id: build_rider_class(rides) for rider_id, rides in sorted(rides_of.items())}
    return [RiderClass(rider_id=r, rider_class=c, strengths=strengths) for r, (c, strengths) in classes.items()]


@router.get(
    "/power-filter",
    response_model=PowerFilterResult,
    summary="Riders who reach a benchmark level",
    dependencies=[Depends(sample_data)],
)
def power_filter(query: Annotated[PowerFilterQuery, Query()]) -> PowerFilterResult:
    return PowerFilterResult(
        start_date=date(2026, 9, 24), end_date=date(2026, 12, 24), threshold=420.0, rider_ids=[1, 2]
    )
