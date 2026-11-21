"""GET /api/compare?season=2023&riders=1,2,3[&from=2023-03-01&to=2023-03-31]: two to six team
riders side by side in one season, or in a window of days inside it (a month, a camp, one day).

The roster is the season's. With a window, every number covers only those days, and power is
placed against the team riders with power in the window.

Power is placed against the whole team: for each duration, each rider's best
W/kg, their place on the team (1 = best, as in race results) and, only to draw the radar, the share
of the team's riders below it (percentile, 100 = best). The other numbers come from the
same logic as the rider page panels (training load, wellness, questionnaire, health, races), so the
two pages always agree.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import Connection

from velodrome.api.deps import get_connection
from velodrome.api.power_curve import MIN_RIDERS_FOR_BAND, TEAM_RIDES_SQL, _ride_curve, _weights_for
from velodrome.api.questionnaire import load_questionnaire
from velodrome.api.races import load_results
from velodrome.api.rider_health import load_health
from velodrome.api.riders import RIDERS_SQL, build_riders
from velodrome.api.training_load import load_training_load
from velodrome.api.wellness import load_wellness
from velodrome.data.identity import canonical
from velodrome.data.periods import PeriodError, parse_period
from velodrome.data.power import WEIGHT_BEFORE_DAYS, Weights, percentile

router = APIRouter(prefix="/api", tags=["compare"])

COMPARE_SECONDS = (5, 60, 300, 1200)  # sprint, anaerobic, VO2max, threshold
MAX_RIDERS = 6  # one rider colour each


class PowerPoint(BaseModel):
    seconds: int
    watts: int | None
    wkg: float | None
    place: int | None  # 1 = the team's best in the period at this duration; ties share the better place
    of: int | None  # team riders with a best in the period at this duration
    percentile: float | None  # 0–100, only to draw the radar: share of the team's riders below; 100 = best
    date: date | None
    ride_id: int | None


class TeamPower(BaseModel):
    seconds: int
    riders: int
    p10_wkg: float
    p50_wkg: float
    p90_wkg: float


class CompareRider(BaseModel):
    id: int
    name: str
    role: str
    age: int | None
    nation: str | None
    rides: int
    hours: float | None
    tss: float | None
    power: list[PowerPoint]
    peak_fitness: float | None
    peak_fitness_date: date | None
    resting_hr: float | None
    sleep_hours: float | None  # device
    weight_kg: float | None  # latest weigh-in up to the period's end, at most 180 days before it starts
    weight_date: date | None
    wellness_days: int
    answered_days: int
    freshness: float | None  # questionnaire, 0–10
    mood: float | None
    coach_rating: float | None
    race_days: int
    best_rank: int | None
    ds_score: float | None  # average DS rating, 0–5
    ds_met: float | None  # share of DS verdicts met or above, 0–1
    illnesses: int
    injuries: int
    crashes: int
    days_disrupted: int


class ComparePeriod(BaseModel):
    start: date  # first day, included
    end: date  # last day, included; Jan 1 – Dec 31 when no window was asked for


class Compare(BaseModel):
    season: int
    period: ComparePeriod  # every number below covers only these days
    team_riders: int  # riders on the roster this season
    team: list[TeamPower]  # the team's spread at each compared duration
    riders: list[CompareRider]  # in the order asked for


def parse_ids(value: str) -> list[int]:
    try:
        ids = [int(x) for x in value.split(",") if x.strip()]
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="riders must be ids separated by commas, e.g. 1,2,3") from exc
    ids = list(dict.fromkeys(canonical(i) for i in ids if i > 0))
    if not 1 <= len(ids) <= MAX_RIDERS:
        raise HTTPException(status_code=422, detail=f"Pick 1 to {MAX_RIDERS} riders.")
    return ids


def team_bests(rows: list[Any], weights: dict[int, Weights]) -> dict[int, dict[int, PowerPoint]]:
    """Each rider's best in the period per compared duration (by W/kg; watts kept from the same ride).

    W/kg is kept unrounded here, so bests and places compare exact values; rank_power rounds it for
    the response.
    """
    best: dict[int, dict[int, PowerPoint]] = {}
    for row in rows:
        rider = int(row["cyclist_id"])
        day = row["workout_datetime"].date()
        weight = weights.get(rider, Weights([], [], None)).at(day)
        if not weight:
            continue
        curve = _ride_curve(row)
        mine = best.setdefault(rider, {})
        for seconds in COMPARE_SECONDS:
            watts = curve.get(seconds)
            if watts is None:
                continue
            wkg = watts / weight[0]
            # Compared unrounded: a rounded stored best (5.894 -> 5.89) would lose to a lower ride (5.892).
            if seconds not in mine or wkg > (mine[seconds].wkg or 0):
                mine[seconds] = PowerPoint(
                    seconds=seconds, watts=round(watts), wkg=wkg, place=None, of=None, percentile=None,
                    date=day, ride_id=int(row["workout_id"]),
                )  # fmt: skip
    return best


def percent_rank(value: float, values: list[float]) -> float:
    """Share of the other values below this one (ties count half), 0–100."""
    others = len(values) - 1
    if others <= 0:
        return 50.0
    below = sum(1 for v in values if v < value)
    equal = sum(1 for v in values if v == value) - 1
    return round(100 * (below + equal / 2) / others, 1)


def team_place(value: float, values: list[float]) -> int:
    """Place on the team, 1 = the highest value; riders with the same value share the better place."""
    return 1 + sum(1 for v in values if v > value)


def rank_power(best: dict[int, dict[int, PowerPoint]]) -> tuple[list[TeamPower], dict[int, list[PowerPoint]]]:
    team: list[TeamPower] = []
    ranked: dict[int, list[PowerPoint]] = {}
    for seconds in COMPARE_SECONDS:
        values = [b[seconds].wkg for b in best.values() if seconds in b and b[seconds].wkg is not None]
        if len(values) >= MIN_RIDERS_FOR_BAND:
            team.append(
                TeamPower(
                    seconds=seconds,
                    riders=len(values),
                    p10_wkg=round(percentile(values, 0.1), 2),
                    p50_wkg=round(percentile(values, 0.5), 2),
                    p90_wkg=round(percentile(values, 0.9), 2),
                )
            )
        for rider, b in best.items():
            point = b.get(seconds)
            if point is None or point.wkg is None:
                ranked.setdefault(rider, []).append(point or empty_point(seconds))
                continue
            # Placed on the exact values; only the W/kg shown is rounded.
            update: dict[str, Any] = {"wkg": round(point.wkg, 2)}
            if len(values) >= MIN_RIDERS_FOR_BAND:
                update |= {
                    "place": team_place(point.wkg, values),
                    "of": len(values),
                    "percentile": percent_rank(point.wkg, values),
                }
            ranked.setdefault(rider, []).append(point.model_copy(update=update))
    return team, ranked


def empty_point(seconds: int) -> PowerPoint:
    """A duration with no best in the period."""
    return PowerPoint(seconds=seconds, watts=None, wkg=None, place=None, of=None, percentile=None, date=None, ride_id=None)


def _race_numbers(results: list[Any]) -> dict[str, Any]:
    placed = [r.rank for r in results if r.rank]
    rated = [r.ds_score for r in results if r.ds_score is not None]
    verdicts = [r.ds_expectations for r in results if r.ds_expectations]
    return {
        "race_days": len(results),
        "best_rank": min(placed) if placed else None,
        "ds_score": round(sum(rated) / len(rated), 2) if rated else None,
        "ds_met": round(sum(1 for v in verdicts if v != "Below") / len(verdicts), 3) if verdicts else None,
    }


@router.get("/compare", response_model=Compare, summary="Team riders side by side in a season, or a window of it")
def compare(
    conn: Annotated[Connection, Depends(get_connection)],
    season: Annotated[int, Query(ge=1990, le=2100, description="Season (calendar year)")],
    riders: Annotated[str, Query(description="Rider ids separated by commas (1 to 6)")],
    start: Annotated[
        date | None, Query(alias="from", description="First day of a window inside the season (with `to`)")
    ] = None,
    end: Annotated[date | None, Query(alias="to", description="Last day of the window, included (with `from`)")] = None,
) -> Compare:
    ids = parse_ids(riders)
    try:
        period = parse_period(season, start, end)
    except PeriodError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    # The roster is the season's; rides, power, wellness, forms and races count only inside the window.
    params = {"season": season, **period.sql_params()}
    roster_rows = list(conn.execute(RIDERS_SQL, params).mappings())
    if not roster_rows:
        raise HTTPException(status_code=404, detail=f"No team roster for {season}.")
    roster = {r.id: r for r in build_riders(season, roster_rows).riders}
    missing = [i for i in ids if i not in roster]
    if missing:
        raise HTTPException(status_code=404, detail=f"Not on the team in {season}: {', '.join(map(str, missing))}.")

    power_rows = list(conn.execute(TEAM_RIDES_SQL, params).mappings())
    # The picked riders too: their Weight row uses the same weigh-ins as W/kg.
    weights = _weights_for(conn, sorted({int(r["cyclist_id"]) for r in power_rows} | set(ids)))
    weigh_since = period.start - timedelta(days=WEIGHT_BEFORE_DAYS)
    team, ranked = rank_power(team_bests(power_rows, weights))
    races = load_results(conn, season, period)

    out = []
    for rider_id in ids:
        r = roster[rider_id]
        load = load_training_load(conn, rider_id, season, period).summary
        well = load_wellness(conn, rider_id, season, period)
        q = load_questionnaire(conn, rider_id, season, period)
        health = load_health(conn, rider_id, season, period)
        empty = [empty_point(s) for s in COMPARE_SECONDS]
        weighed = weights[rider_id].latest(weigh_since, period.end)
        out.append(
            CompareRider(
                id=r.id,
                name=r.name,
                role=r.role,
                age=r.age,
                nation=r.nation,
                rides=r.rides,
                hours=r.hours,
                tss=r.tss,
                power=ranked.get(rider_id, empty),
                peak_fitness=load.peak.fitness if load and load.peak else None,
                peak_fitness_date=load.peak.date if load and load.peak else None,
                resting_hr=well.measures["resting_hr"].median,
                sleep_hours=well.measures["sleep_hours"].median,
                weight_kg=round(weighed[1], 1) if weighed else None,
                weight_date=weighed[0] if weighed else None,
                wellness_days=len(well.days),
                answered_days=q.answered_days,
                freshness=q.measures["freshness"].median,
                mood=q.measures["mood"].median,
                coach_rating=q.coach_median,
                **_race_numbers([x for x in races if x.rider_id == rider_id]),
                illnesses=health.counts["illness"].episodes,
                injuries=health.counts["injury"].episodes,
                crashes=health.counts["crash"].episodes,
                days_disrupted=health.days_disrupted,
            )
        )
    return Compare(
        season=season,
        period=ComparePeriod(start=period.start, end=period.end),
        team_riders=len(roster),
        team=team,
        riders=out,
    )
