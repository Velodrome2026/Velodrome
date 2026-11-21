"""GET /api/riders/{id}/questionnaire: a rider's daily questionnaire answers and weekly coach ratings
in a season (team forms, linked by the reviewed name map).
"""

from __future__ import annotations

from datetime import date
from statistics import median
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel
from sqlalchemy import Connection, bindparam, text

from velodrome.api.deps import get_connection
from velodrome.api.rider import Relation, relation_for
from velodrome.data.identity import canonical, team_roster_sql
from velodrome.data.names import USED_STATUSES, read_names
from velodrome.data.periods import Period
from velodrome.data.questionnaire import QUESTIONS, AnswerDay, CoachWeek, blank_count, daily_answers, typical, weekly_ratings

router = APIRouter(prefix="/api/riders", tags=["riders"])

RiderId = Annotated[int, Path(ge=1, description="Rider id (dbo.cyclists.cyclist_id)")]


class AnswerDayOut(BaseModel):
    date: date
    sleep_quality: float | None
    rested: float | None
    desire_to_train: float | None
    freshness: float | None
    mood: float | None
    training_satisfaction: float | None
    calm: float | None
    sleep_hours: float | None
    bedtime: str | None
    wake_time: str | None
    travel_hours: int | None


class CoachRatingOut(BaseModel):
    coach: str
    rating: int


class CoachWeekOut(BaseModel):
    start: date  # Monday of the week
    rating: float  # average over the coaches who rated
    ratings: list[CoachRatingOut]


class Measure(BaseModel):
    days: int
    median: float | None


class Questionnaire(BaseModel):
    season: int
    relation: Relation
    season_days: int
    names_used: list[str]  # spellings in the forms that are this rider (certain or confirmed)
    names_to_review: list[str]  # spellings suggested for this rider, not yet confirmed (not used)
    answered_days: int
    measures: dict[str, Measure]  # the seven questions and sleep_hours
    satisfaction_blanks: int  # training satisfaction left at 0, read as no answer
    travel_days: int
    travel_hours: int
    coach_weeks: list[CoachWeekOut]
    coach_median: float | None
    questionnaire_ends: date | None  # last date in the whole table: later seasons have no data
    coach_ends: date | None
    days: list[AnswerDayOut]


SPELLS_SQL = text(f"SELECT DISTINCT season FROM ({team_roster_sql()}) AS ct WHERE ct.cyclist_id = :id")

ANSWERS_SQL = text(
    f"""
    SELECT r.date_ AS day, {", ".join(f"r.{col}" for col in QUESTIONS.values())},
           r.sleep_hours, r.sleep_fall_asleep AS bedtime, r.sleep_wake_up AS wake_time, r.travel_hours
    FROM dbo.gs_rider_responses AS r
    WHERE LTRIM(RTRIM(r.rider_name)) IN :names AND r.date_ >= :start AND r.date_ < :end
    """
).bindparams(bindparam("names", expanding=True))

COACH_SQL = text(
    """
    SELECT c.date_ AS day, c.coach, c.condition AS rating
    FROM dbo.gs_coach_responses AS c
    WHERE LTRIM(RTRIM(c.rider)) IN :names AND c.date_ >= :start AND c.date_ < :end
    """
).bindparams(bindparam("names", expanding=True))

ENDS_SQL = text(
    "SELECT (SELECT MAX(date_) FROM dbo.gs_rider_responses) AS answers, (SELECT MAX(date_) FROM dbo.gs_coach_responses) AS coach"
)


FORM_TABLES = {"responses", "coach_responses"}  # as written in rider_names.csv `tables`


def spellings_of(rider_id: int) -> tuple[list[str], list[str]]:
    """(names the app uses for this rider, names suggested for them but awaiting review), limited to
    spellings seen in the questionnaire or coach forms."""
    used, review = set(), set()
    for row in read_names():
        if not row.rider_id or canonical(row.rider_id) != rider_id or not FORM_TABLES & set(row.tables.split()):
            continue
        if row.status in USED_STATUSES:
            used.add(row.name.strip())
        elif row.status == "review":
            review.add(row.name.strip())
    return sorted(used), sorted(review)


def _r(value: float | None, digits: int = 1) -> float | None:
    return None if value is None else round(value, digits)


def build_questionnaire(
    season: int,
    relation: Relation,
    names: tuple[list[str], list[str]],
    answer_rows: list,
    coach_rows: list,
    ends: tuple[date | None, date | None],
    period: Period | None = None,
) -> Questionnaire:
    days: list[AnswerDay] = daily_answers(answer_rows)
    weeks: list[CoachWeek] = weekly_ratings(coach_rows)
    keys = [*QUESTIONS, "sleep_hours"]
    travel = [d.travel_hours for d in days if d.travel_hours]
    return Questionnaire(
        season=season,
        relation=relation,
        season_days=(period or Period.season(season)).days,  # the window's days when there is one
        names_used=names[0],
        names_to_review=names[1],
        answered_days=len(days),
        measures={
            key: Measure(
                days=sum(1 for d in days if (d.sleep_hours is not None if key == "sleep_hours" else key in d.scores)),
                median=_r(typical(days, key)),
            )
            for key in keys
        },
        satisfaction_blanks=blank_count(answer_rows, "training_satisfaction"),
        travel_days=len(travel),
        travel_hours=sum(travel),
        coach_weeks=[
            CoachWeekOut(
                start=w.start,
                rating=round(w.rating, 1),
                ratings=[CoachRatingOut(coach=c, rating=v) for c, v in w.ratings],
            )
            for w in weeks
        ],
        coach_median=_r(median([w.rating for w in weeks])) if weeks else None,
        questionnaire_ends=ends[0],
        coach_ends=ends[1],
        days=[
            AnswerDayOut(
                date=d.day,
                **{key: _r(d.scores.get(key)) for key in QUESTIONS},
                sleep_hours=_r(d.sleep_hours, 2),
                bedtime=d.bedtime,
                wake_time=d.wake_time,
                travel_hours=d.travel_hours,
            )
            for d in days
        ],
    )


@router.get(
    "/{rider_id}/questionnaire",
    response_model=Questionnaire,
    summary="A rider's daily questionnaire answers and weekly coach ratings in a season",
)
def questionnaire(
    conn: Annotated[Connection, Depends(get_connection)],
    rider_id: RiderId,
    season: Annotated[int, Query(ge=1990, le=2100, description="Season (calendar year)")],
) -> Questionnaire:
    return load_questionnaire(conn, rider_id, season)


def load_questionnaire(conn: Connection, rider_id: int, season: int, period: Period | None = None) -> Questionnaire:
    """The endpoint's work, also used by Compare for a window inside the season.

    In a window, answers and coach ratings count by the day they were given. Coaches rate once a week,
    almost always on the Monday, so a week is in the window when its rating is; it is still listed
    under its Monday, which can be just before the window.
    """
    rider_id = canonical(rider_id)
    team_seasons = {int(r[0]) for r in conn.execute(SPELLS_SQL, {"id": rider_id})}
    if not team_seasons:
        raise HTTPException(status_code=404, detail="No team rider with this id.")
    names = spellings_of(rider_id)
    params = {"names": names[0], **(period or Period.season(season)).sql_params()}
    answer_rows: list = []
    coach_rows: list = []
    if names[0]:
        answer_rows = list(conn.execute(ANSWERS_SQL, params).mappings())
        coach_rows = list(conn.execute(COACH_SQL, params).mappings())
    ends = conn.execute(ENDS_SQL).one()
    return build_questionnaire(
        season, relation_for(season, team_seasons), names, answer_rows, coach_rows, (ends.answers, ends.coach), period
    )
