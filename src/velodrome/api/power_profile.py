"""/api/power-benchmarks, /api/rider-classes, /api/power-filter. Real code: #38, #32, #41.

All three read the same benchmark table.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from velodrome.api.contract import PowerUnit, RadarDuration, RiderId, RosterQuery, Season, TeamKey, sample_data

router = APIRouter(prefix="/api", tags=["power profile"], dependencies=[Depends(sample_data)])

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
    rider_class: RiderClassKey | None  # null = no power data in the date range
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
        Benchmark(duration=duration, unit=unit, p10=10 * f, p25=11 * f, p50=12 * f, p75=13 * f, p90=14 * f)
        for unit, scale in (("W", 70), ("W/kg", 1))
        for f, duration in zip((scale * (1 - i / 14) for i in range(10)), RadarDuration)
    ]


@router.get("/rider-classes", response_model=list[RiderClass], summary="Each rider's class in the date range")
def rider_classes(query: Annotated[RosterQuery, Query()]) -> list[RiderClass]:
    return [
        RiderClass(rider_id=1, rider_class="all_rounder", strengths=["puncher", "climber"]),
        RiderClass(rider_id=2, rider_class="sprinter", strengths=["sprinter"]),
        RiderClass(rider_id=3, rider_class="domestique", strengths=[]),
        RiderClass(rider_id=4, rider_class=None, strengths=[]),
    ]


@router.get("/power-filter", response_model=PowerFilterResult, summary="Riders who reach a benchmark level")
def power_filter(query: Annotated[PowerFilterQuery, Query()]) -> PowerFilterResult:
    return PowerFilterResult(
        start_date=date(2026, 9, 24), end_date=date(2026, 12, 24), threshold=420.0, rider_ids=[1, 2]
    )
