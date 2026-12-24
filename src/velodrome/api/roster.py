"""/api/teams, /api/riders: teams, their seasons and rosters. Real code: #27."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from velodrome.api.contract import RiderId, RosterQuery, TeamKey, sample_data

router = APIRouter(prefix="/api", tags=["roster"], dependencies=[Depends(sample_data)])

# --- Models


class TeamSeason(BaseModel):
    season: int
    name: str  # the team's name that season


class Team(BaseModel):
    team: TeamKey  # stays the same when the team changes its name or its team_id
    seasons: list[TeamSeason]  # newest first; only seasons with a roster


class Rider(BaseModel):
    rider_id: RiderId
    name: str
    short_name: str  # for legends, "Alexey.L"
    has_rides: bool  # any ride in the date range; false = shown greyed out


# --- Endpoints

SAMPLE_RIDERS = [
    Rider(rider_id=1, name="Anna Sample", short_name="Anna.S", has_rides=True),
    Rider(rider_id=2, name="Ben Example", short_name="Ben.E", has_rides=True),
    Rider(rider_id=3, name="Carl Demo", short_name="Carl.D", has_rides=True),
    Rider(rider_id=4, name="Dana Placeholder", short_name="Dana.P", has_rides=False),
]


@router.get("/teams", response_model=list[Team], summary="Teams and their seasons")
def teams() -> list[Team]:
    seasons = [TeamSeason(season=2026, name="NSN Cycling Team"), TeamSeason(season=2025, name="Israel - Premier Tech")]
    development = [TeamSeason(season=2026, name="NSN Development Team")]
    return [Team(team="main", seasons=seasons), Team(team="development", seasons=development)]


@router.get("/riders", response_model=list[Rider], summary="The roster of a team and season, by name")
def riders(query: Annotated[RosterQuery, Query()]) -> list[Rider]:
    """An empty list when there is no roster."""
    return SAMPLE_RIDERS
