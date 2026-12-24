"""/api/teams, /api/riders: teams, their seasons and rosters.

"The team in a season" is the roster (dbo.cyclists_teams), not "whoever has rides". A rider who moved between
our teams during the season is on both rosters.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from datetime import date, datetime, time, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import Connection, bindparam, text

from velodrome.api.contract import RiderId, RosterQuery, TeamKey
from velodrome.api.deps import get_connection
from velodrome.data.identity import team_roster_sql
from velodrome.data.rules import ride_happened_sql
from velodrome.teams import ALL_TEAM_IDS, DEVELOPMENT_TEAM_IDS, MAIN_TEAM_IDS, sql_id_list

router = APIRouter(prefix="/api", tags=["roster"])

FIRST_SEASON = 2015  # the team's first season
TEAM_IDS: dict[TeamKey, tuple[int, ...]] = {"main": MAIN_TEAM_IDS, "development": DEVELOPMENT_TEAM_IDS}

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


# --- Queries

NAMES_SQL = text(
    f"""
    SELECT t.team_id, t.team_name, t.season AS first_season
    FROM dbo.teams AS t
    WHERE t.team_id IN ({sql_id_list(ALL_TEAM_IDS)})
    """
)

SEASONS_SQL = text(
    f"""
    SELECT DISTINCT ct.team_id, ct.season
    FROM ({team_roster_sql()}) AS ct
    WHERE ct.season >= :first_season AND ct.season <= :current_year
    """
)

# DISTINCT: a rider can have two roster rows on one team in a season (trainee, then rider).
RIDERS_SQL = text(
    f"""
    SELECT ro.cyclist_id, c.full_name,
           CASE WHEN EXISTS (
               SELECT 1 FROM dbo.workouts AS w
               WHERE w.cyclist_id = ro.cyclist_id
                 AND w.workout_datetime >= :start AND w.workout_datetime < :end
                 AND {ride_happened_sql("w")}
           ) THEN 1 ELSE 0 END AS has_rides
    FROM (
        SELECT DISTINCT ct.cyclist_id
        FROM ({team_roster_sql()}) AS ct
        WHERE ct.season = :season AND ct.team_id IN :team_ids
    ) AS ro
    JOIN dbo.cyclists AS c ON c.cyclist_id = ro.cyclist_id
    """
).bindparams(bindparam("team_ids", expanding=True))

# --- Shaping


def build_teams(names: Sequence[Mapping[str, Any]], rosters: Sequence[Mapping[str, Any]]) -> list[Team]:
    teams = []
    for team, ids in TEAM_IDS.items():
        team_names = sorted((n["first_season"], n["team_name"]) for n in names if n["team_id"] in ids)
        seasons = sorted({r["season"] for r in rosters if r["team_id"] in ids}, reverse=True)
        teams.append(Team(team=team, seasons=[TeamSeason(season=s, name=_name_in(s, team_names)) for s in seasons]))
    return teams


def _name_in(season: int, names: list[tuple[int, str]]) -> str:
    """The newest name that had started by that season. `names` are (first season, name), oldest first.

    Not the name of the roster row's own team_id: the main team's 2026 rows are still on 2523, the old name.
    """
    started = [name for first_season, name in names if first_season <= season]
    return started[-1] if started else names[0][1]


def build_riders(rows: Iterable[Mapping[str, Any]]) -> list[Rider]:
    """Riders by name."""
    named = [(" ".join((row["full_name"] or "").split()) or "Unknown rider", row) for row in rows]
    named.sort(key=lambda pair: pair[0].casefold())
    short_names = build_short_names([name for name, _ in named])
    return [
        Rider(rider_id=row["cyclist_id"], name=name, short_name=short_name, has_rides=bool(row["has_rides"]))
        for (name, row), short_name in zip(named, short_names, strict=True)
    ]


def build_short_names(names: list[str]) -> list[str]:
    """ "Alexey.L", with more letters only when two riders would share it (2024: Hugo.Hou and Hugo.Hof)."""

    def shorten(name: str, letters: int) -> str:
        first, _, surname = name.partition(" ")
        return f"{first}.{surname[:letters].rstrip()}" if surname else first

    short_names = []
    for i, name in enumerate(names):
        others = names[:i] + names[i + 1 :]
        letters = 1
        while letters < len(name) and shorten(name, letters) in {shorten(other, letters) for other in others}:
            letters += 1
        short_names.append(shorten(name, letters))
    return short_names


# --- Endpoints


@router.get("/teams", response_model=list[Team], summary="Teams and their seasons")
def teams(conn: Annotated[Connection, Depends(get_connection)]) -> list[Team]:
    names = conn.execute(NAMES_SQL).mappings().all()
    params = {"first_season": FIRST_SEASON, "current_year": date.today().year}
    return build_teams(names, conn.execute(SEASONS_SQL, params).mappings().all())


@router.get("/riders", response_model=list[Rider], summary="The roster of a team and season, by name")
def riders(
    conn: Annotated[Connection, Depends(get_connection)], query: Annotated[RosterQuery, Query()]
) -> list[Rider]:
    """An empty list when there is no roster."""
    last_day = min(query.end_date, date.max - timedelta(days=1))  # the day after date.max doesn't exist
    params = {
        "season": query.season,
        "team_ids": TEAM_IDS[query.team],
        "start": datetime.combine(query.start_date, time.min),
        "end": datetime.combine(last_day + timedelta(days=1), time.min),
    }
    return build_riders(conn.execute(RIDERS_SQL, params).mappings().all())
