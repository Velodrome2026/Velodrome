"""/api/power-benchmarks, /api/rider-classes, /api/power-filter.

All three read the same benchmark table, `data/benchmarks.py`.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import Connection, bindparam, text

from velodrome.api.contract import PowerUnit, RadarDuration, RiderId, RosterQuery, Season, TeamKey
from velodrome.api.deps import ReadConnection
from velodrome.data.benchmarks import BENCHMARKS, PERCENTILES
from velodrome.data.identity import season_roster_sql
from velodrome.data.periods import months_before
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
    months: Literal["3", "6", "12"]  # counted back from today, or from the end of a past season


class PowerFilterResult(BaseModel):
    start_date: date  # the period that was used, both days included
    end_date: date
    threshold: float  # in the requested unit
    rider_ids: list[RiderId]  # riders whose best is above the threshold; can be empty


# --- Queries

ROSTER_SQL = text(season_roster_sql()).bindparams(bindparam("team_ids", expanding=True))


def _read_roster_ids(conn: Connection, team: TeamKey, season: int) -> list[int]:
    rows = conn.execute(ROSTER_SQL, {"season": season, "team_ids": TEAM_IDS[team]}).mappings()
    return [row["cyclist_id"] for row in rows]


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
    rides_of: dict[int, list[dict[str, Any]]] = {r: [] for r in _read_roster_ids(conn, query.team, query.season)}
    if not rides_of:
        return []
    for ride in read_rides(conn, list(rides_of), query.start_date, query.end_date, CLASS_METRICS):
        rides_of[ride["cyclist_id"]].append(ride)
    classes = {rider_id: build_rider_class(rides) for rider_id, rides in sorted(rides_of.items())}
    return [RiderClass(rider_id=r, rider_class=c, strengths=strengths) for r, (c, strengths) in classes.items()]


@router.get("/power-filter", response_model=PowerFilterResult, summary="Riders who reach a benchmark level")
def power_filter(query: Annotated[PowerFilterQuery, Query()], conn: ReadConnection) -> PowerFilterResult:
    """The best power of every rider on the roster, as in the team radar, over the last months and not its dates.

    The months end today, or on 31 December of a past season.
    """
    end = min(date.today(), date(query.season, 12, 31))
    start = months_before(end, int(query.months))
    metric = f"power_{query.duration}_{'w' if query.unit == 'W' else 'wkg'}"
    threshold = BENCHMARKS[query.unit][query.duration][PERCENTILES.index(int(query.percentile))]
    rides = read_rides(conn, _read_roster_ids(conn, query.team, query.season), start, end, [metric])
    above = {r["cyclist_id"] for r in rides if r[metric] is not None and r[metric] > threshold}
    return PowerFilterResult(start_date=start, end_date=end, threshold=threshold, rider_ids=sorted(above))
