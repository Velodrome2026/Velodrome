"""GET /api/riders/{id}/power-curve: a rider's season best power per duration (W and W/kg), the
previous season for comparison, and the team's spread for the season.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import date, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel
from sqlalchemy import Connection, text

from velodrome.api.deps import get_connection
from velodrome.api.rider import Relation, relation_for
from velodrome.data.identity import canonical, team_roster_sql
from velodrome.data.names import name_map
from velodrome.data.power import DURATIONS, Weights, WeightSource, clean_curve, make_weights, percentile
from velodrome.data.rules import BEST_POWER_COLUMNS, clean_rides_cte
from velodrome.teams import ALL_TEAM_IDS, sql_id_list

router = APIRouter(prefix="/api/riders", tags=["riders"])

OUR_TEAMS = sql_id_list(ALL_TEAM_IDS)
MIN_RIDERS_FOR_BAND = 5

RiderId = Annotated[int, Path(ge=1, description="Rider id (dbo.cyclists.cyclist_id)")]


class CurvePoint(BaseModel):
    seconds: int
    watts: float
    wkg: float | None
    weight_kg: float | None
    weight_source: WeightSource | None
    ride_id: int
    date: date


class SeasonCurve(BaseModel):
    season: int
    relation: Relation
    rides: int  # rides in the season
    rides_with_power: int  # rides with at least one believable best-power value
    points: list[CurvePoint]  # one per duration that has a value, shortest first


class TeamBand(BaseModel):
    seconds: int
    riders: int
    p25_wkg: float
    p50_wkg: float
    p75_wkg: float


class PowerCurve(BaseModel):
    rider_id: int
    season: SeasonCurve
    previous: SeasonCurve | None  # the season before, when the rider has power data in it
    team: list[TeamBand]  # season bests in W/kg across the team roster that season


_best = ", ".join(f"p.{col} AS best_{sec}" for col, sec in BEST_POWER_COLUMNS)

RIDER_RIDES_SQL = text(
    f"""
    WITH rides AS ({clean_rides_cte(
        "w.cyclist_id = :id AND w.workout_datetime >= :start AND w.workout_datetime < :end"
    )})
    SELECT r.workout_id, r.cyclist_id, r.workout_datetime, {_best}
    FROM rides AS r LEFT JOIN dbo.workouts_powers AS p ON p.workout_id = r.workout_id
    """
)

TEAM_RIDES_SQL = text(
    f"""
    WITH roster AS (SELECT DISTINCT cyclist_id FROM ({team_roster_sql()}) AS ct WHERE ct.season = :season),
    rides AS ({clean_rides_cte(
        "w.workout_datetime >= :start AND w.workout_datetime < :end AND w.cyclist_id IN (SELECT cyclist_id FROM roster)"
    )})
    SELECT r.workout_id, r.cyclist_id, r.workout_datetime, {_best}
    FROM rides AS r JOIN dbo.workouts_powers AS p ON p.workout_id = r.workout_id
    WHERE p.power_5_seconds > 0 OR p.power_1_minute > 0 OR p.power_20_minutes > 0
    """
)

WEIGHTS_SQL = text(
    """
    SELECT m.athlete_id AS cyclist_id, CAST(m.date_time AS date) AS day, m.weight_in_kilograms AS kg
    FROM dbo.metrics AS m
    WHERE m.athlete_id IN ({ids}) AND m.weight_in_kilograms > 0
    """
)

PROFILE_SQL = text("SELECT cyclist_id, pcs_weight FROM dbo.cyclists WHERE cyclist_id IN ({ids})")

# Team body-composition checks; riders are typed names, linked only through name_map().
LAB_SQL = text("SELECT name, date_of_test AS day, body_mass AS kg FROM dbo.gs_rider_weights WHERE body_mass > 0")

SPELLS_SQL = text(f"SELECT DISTINCT season FROM ({team_roster_sql()}) AS ct WHERE ct.cyclist_id = :id")


def _weights_for(conn: Connection, rider_ids: list[int]) -> dict[int, Weights]:
    if not rider_ids:
        return {}
    ids = ", ".join(str(int(i)) for i in rider_ids)  # ints from our own queries
    measured: dict[int, list[tuple[date, float]]] = {i: [] for i in rider_ids}
    for row in conn.execute(text(WEIGHTS_SQL.text.format(ids=ids))).mappings():
        measured[int(row["cyclist_id"])].append((row["day"], float(row["kg"])))
    profiles = {int(r["cyclist_id"]): r["pcs_weight"] for r in conn.execute(text(PROFILE_SQL.text.format(ids=ids))).mappings()}
    lab = lab_weights(conn.execute(LAB_SQL).mappings(), name_map(), set(rider_ids))
    return {i: make_weights(measured[i], profiles.get(i), lab.get(i, [])) for i in rider_ids}


def lab_weights(
    rows: Iterable[Mapping[str, Any]], names: Mapping[str, int], rider_ids: set[int]
) -> dict[int, list[tuple[date, float]]]:
    """Team body-composition checks per rider, for names confirmed in rider_names.csv."""
    out: dict[int, list[tuple[date, float]]] = {}
    for row in rows:
        rider_id = names.get(str(row["name"] or "").strip())
        if rider_id is None or row["day"] is None:
            continue
        rider_id = canonical(rider_id)
        if rider_id in rider_ids:
            out.setdefault(rider_id, []).append((row["day"], float(row["kg"])))
    return out


def _ride_curve(row: Mapping[str, Any]) -> dict[int, float]:
    return clean_curve({seconds: row[f"best_{seconds}"] for seconds in DURATIONS})


def build_season_curve(
    season: int, relation: Relation, rows: Iterable[Mapping[str, Any]], weights: Weights
) -> SeasonCurve:
    """Season best per duration: the highest believable value across the season's rides."""
    best: dict[int, CurvePoint] = {}
    rides = 0
    with_power = 0
    for row in rows:
        rides += 1
        curve = _ride_curve(row)
        if not curve:
            continue
        with_power += 1
        day = row["workout_datetime"].date() if isinstance(row["workout_datetime"], datetime) else row["workout_datetime"]
        weight = weights.at(day)
        for seconds, watts in curve.items():
            if seconds in best and best[seconds].watts >= watts:
                continue
            best[seconds] = CurvePoint(
                seconds=seconds,
                watts=round(watts),
                wkg=round(watts / weight[0], 2) if weight else None,
                weight_kg=round(weight[0], 1) if weight else None,
                weight_source=weight[1] if weight else None,
                ride_id=int(row["workout_id"]),
                date=day,
            )
    points = [best[s] for s in DURATIONS if s in best]
    return SeasonCurve(season=season, relation=relation, rides=rides, rides_with_power=with_power, points=points)


def build_team_band(rows: Iterable[Mapping[str, Any]], weights: dict[int, Weights]) -> list[TeamBand]:
    """Per duration, the spread of the riders' season-best W/kg (each rider counts once)."""
    best: dict[int, dict[int, float]] = {}  # rider -> seconds -> best W/kg
    for row in rows:
        rider = int(row["cyclist_id"])
        day = row["workout_datetime"].date()
        weight = weights.get(rider, Weights([], [], None)).at(day)
        if not weight:
            continue
        mine = best.setdefault(rider, {})
        for seconds, watts in _ride_curve(row).items():
            wkg = watts / weight[0]
            if wkg > mine.get(seconds, 0):
                mine[seconds] = wkg
    band = []
    for seconds in DURATIONS:
        values = [curve[seconds] for curve in best.values() if seconds in curve]
        if len(values) >= MIN_RIDERS_FOR_BAND:
            band.append(
                TeamBand(
                    seconds=seconds,
                    riders=len(values),
                    p25_wkg=round(percentile(values, 0.25), 2),
                    p50_wkg=round(percentile(values, 0.5), 2),
                    p75_wkg=round(percentile(values, 0.75), 2),
                )
            )
    return band


def _season_rows(conn: Connection, rider_id: int, season: int) -> list[Mapping[str, Any]]:
    params = {"id": rider_id, "start": datetime(season, 1, 1), "end": datetime(season + 1, 1, 1)}
    return list(conn.execute(RIDER_RIDES_SQL, params).mappings())


@router.get("/{rider_id}/power-curve", response_model=PowerCurve, summary="A rider's season power curve")
def power_curve(
    conn: Annotated[Connection, Depends(get_connection)],
    rider_id: RiderId,
    season: Annotated[int, Query(ge=1990, le=2100, description="Season (calendar year)")],
) -> PowerCurve:
    rider_id = canonical(rider_id)
    team_seasons = {int(r[0]) for r in conn.execute(SPELLS_SQL, {"id": rider_id})}
    if not team_seasons:
        raise HTTPException(status_code=404, detail="No team rider with this id.")

    rider_weights = _weights_for(conn, [rider_id])[rider_id]
    this = build_season_curve(season, relation_for(season, team_seasons), _season_rows(conn, rider_id, season), rider_weights)
    before = build_season_curve(
        season - 1, relation_for(season - 1, team_seasons), _season_rows(conn, rider_id, season - 1), rider_weights
    )

    team_params = {"season": season, "start": datetime(season, 1, 1), "end": datetime(season + 1, 1, 1)}
    team_rows = list(conn.execute(TEAM_RIDES_SQL, team_params).mappings())
    team_weights = _weights_for(conn, sorted({int(r["cyclist_id"]) for r in team_rows}))

    return PowerCurve(
        rider_id=rider_id,
        season=this,
        previous=before if before.points else None,
        team=build_team_band(team_rows, team_weights),
    )
