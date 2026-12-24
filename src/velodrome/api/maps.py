"""/api/maps: last known positions, and the routes of one day. Real code: #47."""

from __future__ import annotations

from datetime import date, datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from velodrome.api.contract import RiderId, RiderIds, sample_data

router = APIRouter(prefix="/api/maps", tags=["maps"], dependencies=[Depends(sample_data)])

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


# --- Endpoints


@router.get("/locations", response_model=list[RiderLocation], summary="Last known position of each rider")
def locations(rider_ids: RiderIds) -> list[RiderLocation]:
    """One entry per requested rider, in the same order."""
    here = Position(latitude=31.262, longitude=34.801)
    return [
        RiderLocation(rider_id=r, position=here, recorded_at=datetime(2026, 12, 23, 9))
        if r % 2
        else RiderLocation(rider_id=r, position=None, recorded_at=None)
        for r in rider_ids
    ]


@router.get("/routes", response_model=list[Route], summary="Rides of one day")
def routes(rider_ids: RiderIds, day: date) -> list[Route]:
    """One entry per ride. A rider without a ride that day has none."""
    points = [Position(latitude=31.262 + i / 100, longitude=34.801 + i / 80) for i in range(5)]
    started_at = datetime(day.year, day.month, day.day, 9)
    return [Route(ride_id=r, rider_id=r, started_at=started_at, points=points) for r in rider_ids]
