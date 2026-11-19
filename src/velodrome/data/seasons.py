"""Season rules shared by API modules: the weeks of a season, and a rider's team in a season.

A season is a calendar year and weeks start on Monday. A rider who moved team during a season has
one roster row per team; the rider counts for the team of the latest row (the end of the season).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import date, timedelta
from typing import Any

from velodrome.data.identity import team_roster_sql
from velodrome.teams import TeamRole, team_role

# One season's roster rows, as `season_roles` reads them. Bind `:season`.
SEASON_ROSTER_SQL = f"""
    SELECT ct.cyclist_id, ct.team_id, ct.start_date, ct.stop_date
    FROM ({team_roster_sql()}) AS ct
    WHERE ct.season = :season
"""


def week_start(day: date) -> date:
    """The Monday of the week `day` is in."""
    return day - timedelta(days=day.weekday())


def season_weeks(season: int) -> list[date]:
    """Mondays of every week that touches the season (Jan 1 to Dec 31)."""
    monday = week_start(date(season, 1, 1))
    weeks = []
    while monday <= date(season, 12, 31):
        weeks.append(monday)
        monday += timedelta(days=7)
    return weeks


def spell_order(row: Mapping[str, Any]) -> tuple[date, date, int]:
    """Sort key for one rider's roster rows in a season: the latest spell comes last.

    Rows with the same dates are ordered by team id, so every query picks the same team whatever
    order the database returns them in.
    """
    return (row["stop_date"] or date.max, row["start_date"] or date.min, int(row["team_id"]))


def season_roles(rows: Iterable[Mapping[str, Any]]) -> dict[int, TeamRole]:
    """Each rider's team in a season, from that season's roster rows
    (`cyclist_id`, `team_id`, `start_date`, `stop_date`)."""
    latest: dict[int, Mapping[str, Any]] = {}
    for row in rows:
        rider_id = int(row["cyclist_id"])
        if rider_id not in latest or spell_order(row) >= spell_order(latest[rider_id]):
            latest[rider_id] = row
    return {rider_id: team_role(int(row["team_id"])) for rider_id, row in latest.items()}
