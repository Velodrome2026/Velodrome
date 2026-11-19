"""GET /api/seasons and GET /api/riders: the team's riders per season, with their ride volume and
how much of their data exists.

"The team in a season" is the roster (dbo.cyclists_teams for our team ids), not "whoever has rides":
TrainingPeaks also holds riders' rides from before they joined (about 43% of all rides).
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
from velodrome.data.rules import HEART_RATE_RANGE, NATION_FIXES, clean_rides_cte, stream_hr_apply
from velodrome.data.seasons import spell_order
from velodrome.teams import (
    ALL_TEAM_IDS,
    DEVELOPMENT_TEAM_IDS,
    MAIN_TEAM_IDS,
    TeamRole,
    sql_id_list,
    team_name_sql,
    team_role,
)

router = APIRouter(prefix="/api", tags=["riders"])

OUR_TEAMS = sql_id_list(ALL_TEAM_IDS)
MAIN_TEAMS = sql_id_list(MAIN_TEAM_IDS)
DEVELOPMENT_TEAMS = sql_id_list(DEVELOPMENT_TEAM_IDS)


# --- Response models -----------------------------------------------------------------


class Season(BaseModel):
    season: int
    riders: int
    development_riders: int
    main_team_name: str | None


class TeamSpell(BaseModel):
    """One roster row: a rider on one of our teams for part (or all) of a season."""

    role: TeamRole
    team_name: str
    start_date: date | None
    stop_date: date | None


class Coverage(BaseModel):
    """How much of a rider's season data exists."""

    power_curve: float | None  # share of rides with best-power values (0–1); None without rides
    heart_rate: float | None  # share of rides with heart rate (0–1)
    wellness_days: int  # days with any wellness value (HRV, sleep, resting HR, weight)


class Rider(BaseModel):
    id: int
    name: str
    nation: str | None
    age: int | None  # age reached in the season (season minus birth year)
    status: str  # "rider" or "trainee"
    role: TeamRole  # team at the end of the season
    team_name: str
    teams: list[TeamSpell]  # more than one when the rider moved team during the season
    rides: int
    hours: float | None
    tss: float | None
    last_ride: datetime | None
    coverage: Coverage


class SeasonSummary(BaseModel):
    riders: int
    riders_with_rides: int
    rides: int
    hours: float
    power_curve: float | None  # share of the team's rides with best-power values
    last_ride: datetime | None


class RidersResponse(BaseModel):
    season: int
    summary: SeasonSummary
    riders: list[Rider]


# --- Queries --------------------------------------------------------------------------

SEASONS_SQL = text(
    f"""
    SELECT ct.season,
           COUNT(DISTINCT ct.cyclist_id) AS riders,
           COUNT(DISTINCT CASE WHEN ct.team_id IN ({DEVELOPMENT_TEAMS}) THEN ct.cyclist_id END) AS development_riders,
           MAX(CASE WHEN ct.team_id IN ({MAIN_TEAMS}) THEN {team_name_sql("t")} END) AS main_team_name
    FROM ({team_roster_sql()}) AS ct
    JOIN dbo.teams AS t ON t.team_id = ct.team_id
    GROUP BY ct.season
    ORDER BY ct.season DESC
    """
)

RIDERS_SQL = text(
    f"""
    WITH roster AS (
        SELECT ct.cyclist_id, ct.team_id, ct.cyclist_status, ct.start_date, ct.stop_date
        FROM ({team_roster_sql()}) AS ct
        WHERE ct.season = :season
    ),
    rides AS ({clean_rides_cte(
        "w.workout_datetime >= :start AND w.workout_datetime < :end "
        "AND w.cyclist_id IN (SELECT cyclist_id FROM roster)"
    )}),
    ride_stats AS (
        SELECT r.cyclist_id,
               COUNT(*) AS rides,
               SUM(r.hours) AS hours,
               SUM(r.tss) AS tss,
               MAX(r.workout_datetime) AS last_ride,
               SUM(CASE WHEN p.power_20_minutes > 0 THEN 1 ELSE 0 END) AS with_power_curve,
               SUM(CASE WHEN h.hr_average BETWEEN {HEART_RATE_RANGE[0]} AND {HEART_RATE_RANGE[1]}
                         OR s.hr IS NOT NULL THEN 1 ELSE 0 END) AS with_heart_rate
        FROM rides AS r
        LEFT JOIN dbo.workouts_powers AS p ON p.workout_id = r.workout_id
        LEFT JOIN dbo.workouts_hrs AS h ON h.workout_id = r.workout_id
        {stream_hr_apply("r", "s")}
        GROUP BY r.cyclist_id
    ),
    wellness AS (
        SELECT m.athlete_id AS cyclist_id, COUNT(DISTINCT CAST(m.date_time AS date)) AS days
        FROM dbo.metrics AS m
        WHERE m.date_time >= :start AND m.date_time < :end
          AND m.athlete_id IN (SELECT cyclist_id FROM roster)
          AND (m.HRV > 0 OR m.sleep_hours > 0 OR m.pulse > 0 OR m.weight_in_kilograms > 0)
        GROUP BY m.athlete_id
    )
    SELECT ro.cyclist_id, c.full_name, c.nation, c.date_of_birth,
           ro.team_id, {team_name_sql("t")} AS team_name, ro.cyclist_status, ro.start_date, ro.stop_date,
           ISNULL(rs.rides, 0) AS rides, rs.hours, rs.tss, rs.last_ride,
           ISNULL(rs.with_power_curve, 0) AS with_power_curve,
           ISNULL(rs.with_heart_rate, 0) AS with_heart_rate,
           ISNULL(wl.days, 0) AS wellness_days
    FROM roster AS ro
    JOIN dbo.cyclists AS c ON c.cyclist_id = ro.cyclist_id
    JOIN dbo.teams AS t ON t.team_id = ro.team_id
    LEFT JOIN ride_stats AS rs ON rs.cyclist_id = ro.cyclist_id
    LEFT JOIN wellness AS wl ON wl.cyclist_id = ro.cyclist_id
    """
)


# --- Shaping (pure, unit-tested) ---------------------------------------------------------


def _share(part: int, whole: int) -> float | None:
    return round(part / whole, 4) if whole else None


def _clean_name(value: Any) -> str:
    return " ".join(str(value).split()) if value else "Unknown rider"


def _clean_nation(value: Any) -> str | None:
    nation = " ".join(str(value or "").split())
    return NATION_FIXES.get(nation, nation) or None


def build_riders(season: int, rows: Iterable[Mapping[str, Any]]) -> RidersResponse:
    """Group roster rows (one per rider and team) into riders, and total the season.

    A rider who moved team during the season has one row per team; ride figures repeat on each
    row (they are per rider), so they are taken once.
    """
    by_rider: dict[int, list[Mapping[str, Any]]] = {}
    for row in rows:
        by_rider.setdefault(int(row["cyclist_id"]), []).append(row)

    riders: list[Rider] = []
    for rider_id, spells in by_rider.items():
        spells.sort(key=spell_order)
        latest = spells[-1]
        first = spells[0]
        birth = first["date_of_birth"]
        rides = int(first["rides"])
        riders.append(
            Rider(
                id=rider_id,
                name=_clean_name(first["full_name"]),
                nation=_clean_nation(first["nation"]),
                age=season - birth.year if birth else None,
                status=(latest["cyclist_status"] or "rider").strip(),
                role=team_role(int(latest["team_id"])),
                team_name=latest["team_name"],
                teams=[
                    TeamSpell(
                        role=team_role(int(s["team_id"])),
                        team_name=s["team_name"],
                        start_date=s["start_date"],
                        stop_date=s["stop_date"],
                    )
                    for s in spells
                ],
                rides=rides,
                hours=round(float(first["hours"]), 2) if first["hours"] is not None else None,
                tss=round(float(first["tss"])) if first["tss"] is not None else None,
                last_ride=first["last_ride"],
                coverage=Coverage(
                    power_curve=_share(int(first["with_power_curve"]), rides),
                    heart_rate=_share(int(first["with_heart_rate"]), rides),
                    wellness_days=int(first["wellness_days"]),
                ),
            )
        )

    riders.sort(key=lambda r: r.name)
    total_rides = sum(r.rides for r in riders)
    with_power = sum(round((r.coverage.power_curve or 0) * r.rides) for r in riders)
    last_rides = [r.last_ride for r in riders if r.last_ride]
    summary = SeasonSummary(
        riders=len(riders),
        riders_with_rides=sum(1 for r in riders if r.rides),
        rides=total_rides,
        hours=round(sum(r.hours or 0 for r in riders), 1),
        power_curve=_share(with_power, total_rides),
        last_ride=max(last_rides) if last_rides else None,
    )
    return RidersResponse(season=season, summary=summary, riders=riders)


# --- Endpoints ------------------------------------------------------------------------------


@router.get("/seasons", response_model=list[Season], summary="Seasons with a team roster, newest first")
def seasons(conn: Annotated[Connection, Depends(get_connection)]) -> list[Season]:
    return [Season(**row) for row in conn.execute(SEASONS_SQL).mappings()]


@router.get("/riders", response_model=RidersResponse, summary="The team's riders in a season")
def riders(
    conn: Annotated[Connection, Depends(get_connection)],
    season: Annotated[int, Query(ge=1990, le=2100, description="Season (calendar year)")],
) -> RidersResponse:
    params = {"season": season, "start": datetime(season, 1, 1), "end": datetime(season + 1, 1, 1)}
    rows = list(conn.execute(RIDERS_SQL, params).mappings())
    if not rows:
        raise HTTPException(status_code=404, detail=f"No team roster for {season}.")
    return build_riders(season, rows)
