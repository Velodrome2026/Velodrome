"""GET /api/riders/{id}/training-load: fitness, fatigue and form for every day of a season."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import date, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel
from sqlalchemy import Connection, text

from velodrome.api.deps import get_connection
from velodrome.api.rider import Relation, relation_for
from velodrome.data.identity import canonical, team_roster_sql
from velodrome.data.load import FORM_ZONES, WARM_UP_DAYS, RideLoad, daily_load, form_zone
from velodrome.data.periods import Period
from velodrome.data.rules import clean_rides_cte
from velodrome.teams import ALL_TEAM_IDS, sql_id_list

router = APIRouter(prefix="/api/riders", tags=["riders"])

OUR_TEAMS = sql_id_list(ALL_TEAM_IDS)
RiderId = Annotated[int, Path(ge=1, description="Rider id (dbo.cyclists.cyclist_id)")]


class LoadDay(BaseModel):
    date: date
    tss: float
    estimated_tss: float
    fitness: float
    fatigue: float
    form: float


class Peak(BaseModel):
    date: date
    fitness: float


class LoadSummary(BaseModel):
    last_day: date  # the day the numbers below are for: season end, or the last day with data
    fitness: float
    fatigue: float
    form: float
    form_zone: str
    ramp_7d: float  # fitness change over the last 7 days
    peak: Peak | None
    zone_days: dict[str, int]  # days in each form zone during the season
    rides: int
    estimated_rides: int  # rides whose TSS was estimated from time
    warm_up_rides: int  # rides in the 120 days before the season or window (0: fitness starts from zero)


class TrainingLoad(BaseModel):
    season: int
    relation: Relation
    summary: LoadSummary | None  # None when the season has no rides
    days: list[LoadDay]


RIDES_SQL = text(
    f"""
    WITH rides AS ({clean_rides_cte(
        "w.cyclist_id = :id AND w.workout_datetime >= :start AND w.workout_datetime < :end"
    )})
    SELECT CAST(workout_datetime AS date) AS day, hours, tss FROM rides
    """
)
SPELLS_SQL = text(f"SELECT DISTINCT season FROM ({team_roster_sql()}) AS ct WHERE ct.cyclist_id = :id")
LAST_DATA_SQL = text("SELECT CAST(MAX(workout_datetime) AS date) FROM dbo.workouts")


def build_training_load(
    season: int,
    relation: Relation,
    rows: Iterable[Mapping[str, Any]],
    data_end: date | None,
    period: Period | None = None,
) -> TrainingLoad:
    """`period`: the window inside the season (default: the whole season). Fitness is built up from
    120 days before the window starts, and peak and zone days count only days inside it."""
    window = period or Period.season(season)
    first = window.start
    warm_start = first - timedelta(days=WARM_UP_DAYS)
    # Don't run past the last day the database has data for (or past the window).
    last = min(window.end, data_end) if data_end else window.end
    rides = [RideLoad(day=r["day"], hours=r["hours"], tss=r["tss"]) for r in rows]
    in_season = [r for r in rides if first <= r.day <= last]
    # A window with no rides of its own (an injury, a break) still has the fitness built up before
    # it; a season with no rides has no summary, as on the rider page.
    if last < first or not (in_season or (period is not None and rides)):
        return TrainingLoad(season=season, relation=relation, summary=None, days=[])

    all_days, estimated = daily_load(rides, warm_start, last)
    days = [d for d in all_days if d.day >= first]
    end = days[-1]
    week_ago = days[-8] if len(days) >= 8 else days[0]
    peak = max(days, key=lambda d: d.fitness)
    zone_days = {name: 0 for name, _, _ in FORM_ZONES}
    for d in days:
        zone_days[form_zone(d.form)] += 1
    estimated_in_season = sum(1 for r in in_season if r.tss is None and r.hours)

    return TrainingLoad(
        season=season,
        relation=relation,
        summary=LoadSummary(
            last_day=end.day,
            fitness=round(end.fitness, 1),
            fatigue=round(end.fatigue, 1),
            form=round(end.form, 1),
            form_zone=form_zone(end.form),
            ramp_7d=round(end.fitness - week_ago.fitness, 1),
            peak=Peak(date=peak.day, fitness=round(peak.fitness, 1)) if peak.fitness > 0 else None,
            zone_days=zone_days,
            rides=len(in_season),
            estimated_rides=min(estimated, estimated_in_season),
            warm_up_rides=sum(1 for r in rides if warm_start <= r.day < first),
        ),
        days=[
            LoadDay(
                date=d.day,
                tss=round(d.tss),
                estimated_tss=round(d.estimated_tss),
                fitness=round(d.fitness, 1),
                fatigue=round(d.fatigue, 1),
                form=round(d.form, 1),
            )
            for d in days
        ],
    )


@router.get("/{rider_id}/training-load", response_model=TrainingLoad, summary="Fitness, fatigue and form in a season")
def training_load(
    conn: Annotated[Connection, Depends(get_connection)],
    rider_id: RiderId,
    season: Annotated[int, Query(ge=1990, le=2100, description="Season (calendar year)")],
) -> TrainingLoad:
    return load_training_load(conn, rider_id, season)


def load_training_load(conn: Connection, rider_id: int, season: int, period: Period | None = None) -> TrainingLoad:
    """The endpoint's work, also used by Compare for a window inside the season."""
    rider_id = canonical(rider_id)
    team_seasons = {int(r[0]) for r in conn.execute(SPELLS_SQL, {"id": rider_id})}
    if not team_seasons:
        raise HTTPException(status_code=404, detail="No team rider with this id.")
    window = (period or Period.season(season)).sql_params()
    window["start"] -= timedelta(days=WARM_UP_DAYS)
    # Read all rows before the next query: one connection can't have two result sets open.
    rows = list(conn.execute(RIDES_SQL, {"id": rider_id, **window}).mappings())
    data_end = conn.execute(LAST_DATA_SQL).scalar()
    return build_training_load(season, relation_for(season, team_seasons), rows, data_end, period)
