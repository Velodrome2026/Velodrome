"""GET /api/riders/{id} and GET /api/riders/{id}/rides: one rider's seasons and rides.

Only our riders (anyone on one of our rosters, in any season) are served. A rider's rides include
seasons before they joined and after they left (TrainingPeaks keeps their history); each season
says which it is.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import date, datetime, timedelta
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel
from sqlalchemy import Connection, text

from velodrome.api.deps import get_connection
from velodrome.data.identity import canonical, team_roster_sql
from velodrome.data.rules import NATION_FIXES, clean_rides_cte, is_race_title, power_and_hr_columns
from velodrome.teams import ALL_TEAM_IDS, TeamRole, sql_id_list, team_role

router = APIRouter(prefix="/api/riders", tags=["riders"])

OUR_TEAMS = sql_id_list(ALL_TEAM_IDS)

Relation = Literal["with_team", "before_joining", "after_leaving", "gap"]

RiderId = Annotated[int, Path(ge=1, description="Rider id (dbo.cyclists.cyclist_id)")]


# --- Response models -----------------------------------------------------------------


class RiderSeason(BaseModel):
    season: int
    relation: Relation  # with the team that season, or rides from before joining / after leaving
    role: TeamRole | None  # team that season (end of season), when with the team
    team_name: str | None
    status: str | None
    rides: int
    hours: float | None


class RiderProfile(BaseModel):
    id: int
    name: str
    nation: str | None
    age: int | None  # age reached in the latest season with the team
    first_team_season: int
    last_team_season: int
    seasons: list[RiderSeason]  # newest first: every season with the team or with rides


class Ride(BaseModel):
    id: int
    start: datetime
    title: str | None
    is_race: bool
    hours: float | None
    distance_km: float | None
    elevation_m: float | None
    tss: float | None
    intensity_factor: float | None
    avg_power: float | None
    normalized_power: float | None
    avg_hr: float | None
    has_power_curve: bool
    hr_from_minutes: bool  # average heart rate taken from the minute data (no summary value)


class Week(BaseModel):
    start: date  # Monday
    rides: int
    hours: float
    distance_km: float
    tss: float


class RidesSummary(BaseModel):
    rides: int
    races: int
    hours: float
    distance_km: float
    elevation_m: float
    tss: float
    power_curve: float | None  # share of rides with best-power values
    heart_rate: float | None  # share of rides with heart rate
    first_ride: datetime | None
    last_ride: datetime | None


class RiderRides(BaseModel):
    season: int
    relation: Relation
    summary: RidesSummary
    weeks: list[Week]  # every week of the season, Monday to Sunday, zeros included
    rides: list[Ride]  # newest first


# --- Queries --------------------------------------------------------------------------------

RIDER_SQL = text("SELECT cyclist_id, full_name, nation, date_of_birth FROM dbo.cyclists WHERE cyclist_id = :id")

SPELLS_SQL = text(
    f"""
    SELECT ct.season, ct.team_id, t.team_name, ct.cyclist_status, ct.start_date, ct.stop_date
    FROM ({team_roster_sql()}) AS ct
    JOIN dbo.teams AS t ON t.team_id = ct.team_id
    WHERE ct.cyclist_id = :id
    """
)

RIDE_SEASONS_SQL = text(
    f"""
    WITH rides AS ({clean_rides_cte("w.cyclist_id = :id")})
    SELECT YEAR(workout_datetime) AS season, COUNT(*) AS rides, SUM(hours) AS hours
    FROM rides
    GROUP BY YEAR(workout_datetime)
    """
)

_columns, _joins = power_and_hr_columns("r", stream_alias="stream_hr")
RIDES_SQL = text(
    f"""
    WITH rides AS ({clean_rides_cte(
        "w.cyclist_id = :id AND w.workout_datetime >= :start AND w.workout_datetime < :end"
    )})
    SELECT r.workout_id, r.workout_datetime, r.workout_title, r.hours, r.distance_km, r.elevation_m, r.tss,
           r.intensity_factor, {_columns}
    FROM rides AS r {_joins}
    ORDER BY r.workout_datetime DESC
    """
)


# --- Shaping (pure, unit-tested) ---------------------------------------------------------


def relation_for(season: int, team_seasons: set[int]) -> Relation:
    if season in team_seasons:
        return "with_team"
    if season < min(team_seasons):
        return "before_joining"
    if season > max(team_seasons):
        return "after_leaving"
    return "gap"


def build_profile(
    rider: Mapping[str, Any], spells: Iterable[Mapping[str, Any]], ride_seasons: Iterable[Mapping[str, Any]]
) -> RiderProfile:
    by_season: dict[int, list[Mapping[str, Any]]] = {}
    for s in spells:
        by_season.setdefault(int(s["season"]), []).append(s)
    team_seasons = set(by_season)
    rides = {int(r["season"]): r for r in ride_seasons}

    seasons: list[RiderSeason] = []
    for season in sorted(team_seasons | set(rides), reverse=True):
        spell = None
        if season in by_season:
            spell = max(by_season[season], key=lambda r: (r["stop_date"] or date.max, r["start_date"] or date.min))
        ride = rides.get(season)
        seasons.append(
            RiderSeason(
                season=season,
                relation=relation_for(season, team_seasons),
                role=team_role(int(spell["team_id"])) if spell else None,
                team_name=spell["team_name"] if spell else None,
                status=(spell["cyclist_status"] or "rider").strip() if spell else None,
                rides=int(ride["rides"]) if ride else 0,
                hours=round(float(ride["hours"]), 1) if ride and ride["hours"] is not None else None,
            )
        )

    birth = rider["date_of_birth"]
    last_team = max(team_seasons)
    nation = " ".join(str(rider["nation"] or "").split())
    return RiderProfile(
        id=int(rider["cyclist_id"]),
        name=" ".join(str(rider["full_name"] or "Unknown rider").split()),
        nation=NATION_FIXES.get(nation, nation) or None,
        age=last_team - birth.year if birth else None,
        first_team_season=min(team_seasons),
        last_team_season=last_team,
        seasons=seasons,
    )


def _f(value: Any, digits: int = 1) -> float | None:
    return None if value is None else round(float(value), digits)


def season_weeks(season: int) -> list[date]:
    """Mondays of every week that touches the season (Jan 1 to Dec 31)."""
    first = date(season, 1, 1)
    monday = first - timedelta(days=first.weekday())
    weeks = []
    while monday <= date(season, 12, 31):
        weeks.append(monday)
        monday += timedelta(days=7)
    return weeks


def build_rides(season: int, relation: Relation, rows: Iterable[Mapping[str, Any]]) -> RiderRides:
    rides = [
        Ride(
            id=int(r["workout_id"]),
            start=r["workout_datetime"],
            title=" ".join(r["workout_title"].split()) if r["workout_title"] else None,
            is_race=is_race_title(r["workout_title"]),
            hours=_f(r["hours"], 3),
            distance_km=_f(r["distance_km"]),
            elevation_m=_f(r["elevation_m"], 0),
            tss=_f(r["tss"], 0),
            intensity_factor=_f(r["intensity_factor"], 2),
            avg_power=_f(r["avg_power"], 0),
            normalized_power=_f(r["normalized_power"], 0),
            avg_hr=_f(r["avg_hr"], 0),
            has_power_curve=bool(r["has_power_curve"]),
            hr_from_minutes=bool(r["hr_from_minutes"]),
        )
        for r in rows
    ]
    rides.sort(key=lambda r: r.start, reverse=True)

    weeks = {monday: Week(start=monday, rides=0, hours=0, distance_km=0, tss=0) for monday in season_weeks(season)}
    for ride in rides:
        day = ride.start.date()
        week = weeks.get(day - timedelta(days=day.weekday()))
        if week is None:  # outside the season (shouldn't happen: the query filters by season)
            continue
        week.rides += 1
        week.hours += ride.hours or 0
        week.distance_km += ride.distance_km or 0
        week.tss += ride.tss or 0
    for week in weeks.values():
        week.hours, week.distance_km, week.tss = round(week.hours, 2), round(week.distance_km, 1), round(week.tss)

    count = len(rides)
    summary = RidesSummary(
        rides=count,
        races=sum(r.is_race for r in rides),
        hours=round(sum(r.hours or 0 for r in rides), 1),
        distance_km=round(sum(r.distance_km or 0 for r in rides)),
        elevation_m=round(sum(r.elevation_m or 0 for r in rides)),
        tss=round(sum(r.tss or 0 for r in rides)),
        power_curve=round(sum(r.has_power_curve for r in rides) / count, 4) if count else None,
        heart_rate=round(sum(r.avg_hr is not None for r in rides) / count, 4) if count else None,
        first_ride=rides[-1].start if rides else None,
        last_ride=rides[0].start if rides else None,
    )
    return RiderRides(season=season, relation=relation, summary=summary, weeks=list(weeks.values()), rides=rides)


# --- Endpoints ------------------------------------------------------------------------------


def _load_rider(conn: Connection, rider_id: int) -> tuple[Mapping[str, Any], list[Mapping[str, Any]]]:
    """The rider and their roster spells with our teams; 404 when not one of our riders."""
    rider = conn.execute(RIDER_SQL, {"id": rider_id}).mappings().first()
    spells = list(conn.execute(SPELLS_SQL, {"id": rider_id}).mappings()) if rider else []
    if not rider or not spells:
        raise HTTPException(status_code=404, detail="No team rider with this id.")
    return rider, spells


@router.get("/{rider_id}", response_model=RiderProfile, summary="A rider and their seasons")
def rider_profile(conn: Annotated[Connection, Depends(get_connection)], rider_id: RiderId) -> RiderProfile:
    rider_id = canonical(rider_id)  # an extra id for the same rider answers with the main one
    rider, spells = _load_rider(conn, rider_id)
    ride_seasons = conn.execute(RIDE_SEASONS_SQL, {"id": rider_id}).mappings()
    return build_profile(rider, spells, ride_seasons)


@router.get("/{rider_id}/rides", response_model=RiderRides, summary="A rider's rides and weekly totals in a season")
def rider_rides(
    conn: Annotated[Connection, Depends(get_connection)],
    rider_id: RiderId,
    season: Annotated[int, Query(ge=1990, le=2100, description="Season (calendar year)")],
) -> RiderRides:
    rider_id = canonical(rider_id)
    _, spells = _load_rider(conn, rider_id)
    relation = relation_for(season, {int(s["season"]) for s in spells})
    params = {"id": rider_id, "start": datetime(season, 1, 1), "end": datetime(season + 1, 1, 1)}
    rows = conn.execute(RIDES_SQL, params).mappings()
    return build_rides(season, relation, rows)
