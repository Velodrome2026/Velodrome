"""GET /api/analytics/weekly-training: the team's training per week of a season.

Follows GET /api/riders: the team is the season's roster, every ride of a roster rider in the
calendar year counts, and a rider who moved team counts for the team at the end of the season.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import date, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import Connection, text

from velodrome.api.deps import get_connection
from velodrome.data.identity import team_roster_sql
from velodrome.data.rules import clean_rides_cte
from velodrome.data.seasons import SEASON_ROSTER_SQL, season_roles, season_weeks, week_start
from velodrome.teams import TeamRole

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


# --- Response models -----------------------------------------------------------------


class TrainingWeek(BaseModel):
    start: date  # Monday
    rides: int
    hours: float
    tss: int
    riders: int  # riders with at least one ride in the week


class WeeklyTraining(BaseModel):
    season: int
    team: TeamRole | None  # None: both teams
    riders: int  # riders on the roster for this selection
    data_ends: date | None  # the last day with a ride in the database; None when it has none
    # Every week of the season up to the one holding data_ends, Monday to Sunday, zeros included.
    # Later weeks are left out: no data yet is not zero training.
    weeks: list[TrainingWeek]


# --- Queries --------------------------------------------------------------------------

ROSTER_SQL = text(SEASON_ROSTER_SQL)

RIDER_DAYS_SQL = text(
    f"""
    WITH roster AS (
        SELECT DISTINCT ct.cyclist_id
        FROM ({team_roster_sql()}) AS ct
        WHERE ct.season = :season
    ),
    rides AS ({clean_rides_cte(
        "w.workout_datetime >= :start AND w.workout_datetime < :end "
        "AND w.cyclist_id IN (SELECT cyclist_id FROM roster)"
    )})
    SELECT r.cyclist_id,
           CAST(r.workout_datetime AS date) AS day,
           COUNT(*) AS rides,
           SUM(r.hours) AS hours,
           SUM(r.tss) AS tss
    FROM rides AS r
    GROUP BY r.cyclist_id, CAST(r.workout_datetime AS date)
    """
)

LAST_DATA_SQL = text("SELECT CAST(MAX(workout_datetime) AS date) FROM dbo.workouts")


# --- Shaping (pure, unit-tested) ---------------------------------------------------------


def build_weekly_training(
    season: int,
    team: TeamRole | None,
    roster_rows: Iterable[Mapping[str, Any]],
    day_rows: Iterable[Mapping[str, Any]],
    data_ends: date | None,
) -> WeeklyTraining:
    """Total each rider-day into the season's weeks, for the riders of the chosen team.

    Weeks after the one holding `data_ends` are left out, and so is every week when the database has no
    rides or its rides end before the season.
    """
    roles = season_roles(roster_rows)
    chosen = {rider_id for rider_id, role in roles.items() if team is None or role == team}

    # A week counts from its first day inside the season: the week of 30 Dec 2024 opens 2025 on 1 Jan.
    first = date(season, 1, 1)
    mondays = [m for m in season_weeks(season) if data_ends is not None and max(m, first) <= data_ends]
    rides = dict.fromkeys(mondays, 0)
    hours = dict.fromkeys(mondays, 0.0)
    tss = dict.fromkeys(mondays, 0.0)
    riders: dict[date, set[int]] = {monday: set() for monday in mondays}
    for row in day_rows:
        rider_id = int(row["cyclist_id"])
        monday = week_start(row["day"])
        if rider_id not in chosen or monday not in rides:
            continue
        rides[monday] += int(row["rides"])
        hours[monday] += float(row["hours"] or 0)
        tss[monday] += float(row["tss"] or 0)
        riders[monday].add(rider_id)

    weeks = [
        TrainingWeek(start=m, rides=rides[m], hours=round(hours[m], 1), tss=round(tss[m]), riders=len(riders[m]))
        for m in mondays
    ]
    return WeeklyTraining(season=season, team=team, riders=len(chosen), data_ends=data_ends, weeks=weeks)


# --- Endpoints ------------------------------------------------------------------------------


@router.get("/weekly-training", response_model=WeeklyTraining, summary="The team's training per week of a season")
def weekly_training(
    conn: Annotated[Connection, Depends(get_connection)],
    season: Annotated[int, Query(ge=1990, le=2100, description="Season (calendar year)")],
    team: Annotated[TeamRole | None, Query(description="Only this team's riders; leave out for both teams")] = None,
) -> WeeklyTraining:
    roster_rows = list(conn.execute(ROSTER_SQL, {"season": season}).mappings())
    if not roster_rows:
        raise HTTPException(status_code=404, detail=f"No team roster for {season}.")
    params = {"season": season, "start": datetime(season, 1, 1), "end": datetime(season + 1, 1, 1)}
    data_ends = conn.execute(LAST_DATA_SQL).scalar()  # before the rides: one connection reads one result at a time
    return build_weekly_training(season, team, roster_rows, conn.execute(RIDER_DAYS_SQL, params).mappings(), data_ends)
