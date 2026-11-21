"""GET /api/riders/{id}/wellness: a rider's daily wellness readings in a season (TrainingPeaks metrics)."""

from __future__ import annotations

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel
from sqlalchemy import Connection, text

from velodrome.api.deps import get_connection
from velodrome.api.rider import Relation, relation_for
from velodrome.data.identity import canonical, team_roster_sql
from velodrome.data.periods import Period
from velodrome.data.wellness import daily_values, keep_main_hrv_scale, season_median, with_averages
from velodrome.teams import ALL_TEAM_IDS, sql_id_list

router = APIRouter(prefix="/api/riders", tags=["riders"])

OUR_TEAMS = sql_id_list(ALL_TEAM_IDS)
RiderId = Annotated[int, Path(ge=1, description="Rider id (dbo.cyclists.cyclist_id)")]

TREND_KEYS = ("hrv", "resting_hr", "sleep_hours", "weight_kg")


class WellnessDayOut(BaseModel):
    date: date
    hrv: float | None
    resting_hr: float | None
    sleep_hours: float | None
    deep_h: float | None
    light_h: float | None
    rem_h: float | None
    awake_h: float | None
    weight_kg: float | None
    spo2: float | None
    # Trailing 7-day averages (null with fewer than 3 readings in the window).
    hrv_7d: float | None
    resting_hr_7d: float | None
    sleep_hours_7d: float | None
    weight_kg_7d: float | None


class Measure(BaseModel):
    days: int  # days with a reading this season
    median: float | None


class LatestWeight(BaseModel):
    date: date
    kg: float


class Wellness(BaseModel):
    season: int
    relation: Relation
    season_days: int  # days in the season (to put `days` in proportion)
    measures: dict[str, Measure]  # hrv, resting_hr, sleep_hours, weight_kg, spo2
    latest_weight: LatestWeight | None
    hrv_other_scale_dropped: int  # HRV readings on another app's scale, left out
    days: list[WellnessDayOut]  # days with at least one reading, in order


WELLNESS_SQL = text(
    """
    SELECT CAST(m.date_time AS date) AS day,
           m.HRV AS hrv, m.pulse AS resting_hr, m.sleep_hours,
           m.time_in_deep_sleep AS deep_h, m.time_in_light_sleep AS light_h, m.time_in_rem_sleep AS rem_h,
           m.total_time_awake AS awake_h, m.weight_in_kilograms AS weight_kg, m.SPO2 AS spo2
    FROM dbo.metrics AS m
    WHERE m.athlete_id = :id AND m.date_time >= :start AND m.date_time < :end
    """
)
SPELLS_SQL = text(f"SELECT DISTINCT season FROM ({team_roster_sql()}) AS ct WHERE ct.cyclist_id = :id")


def _r(value: float | None, digits: int) -> float | None:
    return None if value is None else round(value, digits)


def build_wellness(season: int, relation: Relation, rows, period: Period | None = None) -> Wellness:
    days = daily_values(rows)
    dropped = keep_main_hrv_scale(days)
    ordered = with_averages(days, TREND_KEYS)
    weights = [d for d in ordered if "weight_kg" in d.values]
    season_days = (period or Period.season(season)).days  # the window's days when there is one
    digits = {"hrv": 1, "resting_hr": 0, "sleep_hours": 2, "weight_kg": 1, "spo2": 0}
    return Wellness(
        season=season,
        relation=relation,
        season_days=season_days,
        measures={
            key: Measure(days=sum(1 for d in ordered if key in d.values), median=_r(season_median(ordered, key), digits[key]))
            for key in ("hrv", "resting_hr", "sleep_hours", "weight_kg", "spo2")
        },
        latest_weight=LatestWeight(date=weights[-1].day, kg=round(weights[-1].values["weight_kg"], 1)) if weights else None,
        hrv_other_scale_dropped=dropped,
        days=[
            WellnessDayOut(
                date=d.day,
                hrv=_r(d.values.get("hrv"), 1),
                resting_hr=_r(d.values.get("resting_hr"), 0),
                sleep_hours=_r(d.values.get("sleep_hours"), 2),
                deep_h=_r(d.values.get("deep_h"), 2),
                light_h=_r(d.values.get("light_h"), 2),
                rem_h=_r(d.values.get("rem_h"), 2),
                awake_h=_r(d.values.get("awake_h"), 2),
                weight_kg=_r(d.values.get("weight_kg"), 1),
                spo2=_r(d.values.get("spo2"), 0),
                hrv_7d=_r(d.averages.get("hrv"), 1),
                resting_hr_7d=_r(d.averages.get("resting_hr"), 1),
                sleep_hours_7d=_r(d.averages.get("sleep_hours"), 2),
                weight_kg_7d=_r(d.averages.get("weight_kg"), 1),
            )
            for d in ordered
        ],
    )


@router.get("/{rider_id}/wellness", response_model=Wellness, summary="A rider's daily wellness readings in a season")
def wellness(
    conn: Annotated[Connection, Depends(get_connection)],
    rider_id: RiderId,
    season: Annotated[int, Query(ge=1990, le=2100, description="Season (calendar year)")],
) -> Wellness:
    return load_wellness(conn, rider_id, season)


def load_wellness(conn: Connection, rider_id: int, season: int, period: Period | None = None) -> Wellness:
    """The endpoint's work, also used by Compare for a window inside the season (`days` and the
    medians then cover only the window)."""
    rider_id = canonical(rider_id)
    team_seasons = {int(r[0]) for r in conn.execute(SPELLS_SQL, {"id": rider_id})}
    if not team_seasons:
        raise HTTPException(status_code=404, detail="No team rider with this id.")
    params = {"id": rider_id, **(period or Period.season(season)).sql_params()}
    rows = list(conn.execute(WELLNESS_SQL, params).mappings())
    return build_wellness(season, relation_for(season, team_seasons), rows, period)
