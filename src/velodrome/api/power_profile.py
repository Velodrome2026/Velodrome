"""/api/power-benchmarks, /api/rider-classes, /api/power-filter. Real code: done, #32, done.

All three read the same benchmark table, `data/benchmarks.py`.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from velodrome.api.contract import PowerUnit, RadarDuration, RiderId, RosterQuery, Season, TeamKey, sample_data
from velodrome.api.deps import ReadConnection
from velodrome.data.benchmarks import BENCHMARKS, PERCENTILES
from velodrome.data.identity import read_roster_ids
from velodrome.data.periods import months_before
from velodrome.data.ride_values import read_rides
from velodrome.teams import TEAM_IDS

router = APIRouter(prefix="/api", tags=["power profile"])

Percentile = Literal["10", "25", "50", "75", "90"]
RiderClassKey = Literal["sprinter", "puncher", "climber", "time_trialist", "all_rounder", "domestique"]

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


# --- Endpoints


@router.get("/power-benchmarks", response_model=list[Benchmark], summary="Benchmark levels per duration, W and W/kg")
def benchmarks() -> list[Benchmark]:
    return [
        Benchmark(duration=duration, unit=unit, **{f"p{p}": level for p, level in zip(PERCENTILES, levels)})
        for unit, durations in BENCHMARKS.items()
        for duration, levels in durations.items()
    ]


@router.get(
    "/rider-classes",
    response_model=list[RiderClass],
    summary="Each rider's class in the date range",
    dependencies=[Depends(sample_data)],
)
def rider_classes(query: Annotated[RosterQuery, Query()]) -> list[RiderClass]:
    return [
        RiderClass(rider_id=1, rider_class="all_rounder", strengths=["puncher", "climber"]),
        RiderClass(rider_id=2, rider_class="sprinter", strengths=["sprinter"]),
        RiderClass(rider_id=3, rider_class="domestique", strengths=[]),
        RiderClass(rider_id=4, rider_class=None, strengths=[]),
    ]


@router.get("/power-filter", response_model=PowerFilterResult, summary="Riders who reach a benchmark level")
def power_filter(query: Annotated[PowerFilterQuery, Query()], conn: ReadConnection) -> PowerFilterResult:
    """The best power of every rider on the roster, as in the team radar, over the last months and not its dates."""
    end = date.today()
    start = months_before(end, int(query.months))
    metric = f"power_{query.duration}_{'w' if query.unit == 'W' else 'wkg'}"
    threshold = BENCHMARKS[query.unit][query.duration][PERCENTILES.index(int(query.percentile))]
    rider_ids = read_roster_ids(conn, TEAM_IDS[query.team], query.season)
    rides = read_rides(conn, rider_ids, start, end, [metric])
    above = {r["cyclist_id"] for r in rides if r[metric] is not None and r[metric] > threshold}
    return PowerFilterResult(start_date=start, end_date=end, threshold=threshold, rider_ids=sorted(above))
