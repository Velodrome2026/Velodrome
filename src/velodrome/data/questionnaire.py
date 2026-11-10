"""Daily rider questionnaire (dbo.gs_rider_responses) and weekly coach ratings (dbo.gs_coach_responses).

Both tables name riders by typed text; rows are linked to riders only through `name_map()`
(src/velodrome/data/rider_names.csv), never by joining on names.

Found in the data (2026-11-10):
- Every question is a 0–10 slider (decimals allowed) that starts at 5, so 5.0 is the most common
  answer. One row per spelling and day.
- On every question **10 is the good end**: well rested, wants to train, fresh, good mood,
  satisfied, calm. Worked out from the answers, since the question wording isn't in the database:
  within each rider, all seven answers rise together and with sleep quality; "stress" rises with mood
  and falls with travel; "fatigue today" falls after a hard ride the day before. Confirm with the coaches.
- Training satisfaction is exactly 0 ten times as often as 0.5 or 1 (1,043 rows): a blank, not an
  answer. Read as no answer. Three rows are 0 on every question: dropped.
- Sleep hours up to 31: kept 2–14, as for device sleep (wellness.RANGES).
- Coach ratings: one `condition` 0–10 per coach, rider and week (dated on the Monday). 0 is 12% of
  ratings while 1 is 0.2%: "not rated". Some riders are rated by two coaches in a week: averaged.
  Two coaches appear under two spellings each (COACH_NAMES).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from statistics import median
from typing import Any

# API key -> column in gs_rider_responses. Order = order on screen.
QUESTIONS: dict[str, str] = {
    "sleep_quality": "sleep_quality",
    "rested": "fatigue_sleep_more",
    "desire_to_train": "fatigue_activity_desire",
    "freshness": "fatigue_level_today",
    "mood": "mood_feeling",
    "training_satisfaction": "mood_train_satisfaction",
    "calm": "stress_level",
}
SCORE_RANGE = (0.0, 10.0)
BLANK_WHEN_ZERO = ("training_satisfaction",)
SLEEP_HOURS_RANGE = (2.0, 14.0)
TRAVEL_HOURS_RANGE = (0, 24)
COACH_RATING_RANGE = (1, 10)  # 0 = not rated

# Coaches typed two ways -> one spelling.
COACH_NAMES = {
    "ROZDILSKY Christopher": "ROZDILSKY Chris",
    "PLAZA Ruben": "PLAZA MOLINA Ruben",
}


@dataclass
class AnswerDay:
    day: date
    scores: dict[str, float] = field(default_factory=dict)  # question key -> 0–10
    sleep_hours: float | None = None
    bedtime: str | None = None  # "23:00"
    wake_time: str | None = None
    travel_hours: int | None = None


@dataclass
class CoachWeek:
    start: date  # Monday
    rating: float  # average over coaches
    ratings: list[tuple[str, int]]  # (coach, rating), coach as "First Last"


def _clock(value: Any) -> str | None:
    """'11:00 PM' -> '23:00'; anything else -> None."""
    if not isinstance(value, str):
        return None
    for fmt in ("%I:%M %p", "%H:%M"):
        try:
            return datetime.strptime(value.strip(), fmt).strftime("%H:%M")
        except ValueError:
            continue
    return None


def clean_answer(row: Mapping[str, Any]) -> AnswerDay | None:
    """One form row -> believable answers, or None when the row holds nothing."""
    scores: dict[str, float] = {}
    raw = [row.get(col) for col in QUESTIONS.values()]
    if all(v is not None and float(v) == 0 for v in raw):
        return None  # every slider at 0: an empty submission
    for key, col in QUESTIONS.items():
        value = row.get(col)
        if value is None:
            continue
        value = float(value)
        if not SCORE_RANGE[0] <= value <= SCORE_RANGE[1]:
            continue
        if value == 0 and key in BLANK_WHEN_ZERO:
            continue
        scores[key] = value
    hours = row.get("sleep_hours")
    sleep = float(hours) if hours is not None and SLEEP_HOURS_RANGE[0] <= float(hours) <= SLEEP_HOURS_RANGE[1] else None
    travel = row.get("travel_hours")
    travel = int(travel) if travel is not None and TRAVEL_HOURS_RANGE[0] <= int(travel) <= TRAVEL_HOURS_RANGE[1] else None
    return AnswerDay(
        day=row["day"],
        scores=scores,
        sleep_hours=sleep,
        bedtime=_clock(row.get("bedtime")),
        wake_time=_clock(row.get("wake_time")),
        travel_hours=travel,
    )


def daily_answers(rows: Iterable[Mapping[str, Any]]) -> list[AnswerDay]:
    """One entry per day, in order. Two rows on one day (two spellings) are averaged."""
    by_day: dict[date, list[AnswerDay]] = {}
    for row in rows:
        answer = clean_answer(row)
        if answer is not None:
            by_day.setdefault(answer.day, []).append(answer)
    out = []
    for day in sorted(by_day):
        answers = by_day[day]
        if len(answers) == 1:
            out.append(answers[0])
            continue
        scores = {}
        for key in QUESTIONS:
            values = [a.scores[key] for a in answers if key in a.scores]
            if values:
                scores[key] = sum(values) / len(values)
        sleeps = [a.sleep_hours for a in answers if a.sleep_hours is not None]
        travels = [a.travel_hours for a in answers if a.travel_hours is not None]
        out.append(
            AnswerDay(
                day=day,
                scores=scores,
                sleep_hours=sum(sleeps) / len(sleeps) if sleeps else None,
                bedtime=next((a.bedtime for a in answers if a.bedtime), None),
                wake_time=next((a.wake_time for a in answers if a.wake_time), None),
                travel_hours=max(travels) if travels else None,
            )
        )
    return out


def blank_count(rows: Iterable[Mapping[str, Any]], key: str) -> int:
    """How many rows have the question at exactly 0 (read as blank)."""
    col = QUESTIONS[key]
    return sum(1 for r in rows if r.get(col) is not None and float(r[col]) == 0)


def coach_display_name(name: str) -> str:
    """'O'GRADY Ciaran' -> "Ciaran O'Grady"; 'PLAZA MOLINA Ruben' -> 'Ruben Plaza Molina'."""
    name = COACH_NAMES.get(name.strip(), name.strip())
    words = name.split()
    surname = [w for w in words if w.isupper() and len(w) > 1]
    given = [w for w in words if w not in surname]
    if not surname or not given:
        return name
    return " ".join([*given, *(w.title() for w in surname)])


def week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def weekly_ratings(rows: Iterable[Mapping[str, Any]]) -> list[CoachWeek]:
    """Coach ratings per week (Monday), 0 = not rated left out, one value per coach, averaged."""
    weeks: dict[date, dict[str, list[int]]] = {}
    for row in rows:
        value = row.get("rating")
        if value is None or not COACH_RATING_RANGE[0] <= int(value) <= COACH_RATING_RANGE[1]:
            continue
        coach = coach_display_name(str(row.get("coach") or ""))
        weeks.setdefault(week_start(row["day"]), {}).setdefault(coach, []).append(int(value))
    out = []
    for start in sorted(weeks):
        per_coach = [(coach, round(sum(v) / len(v))) for coach, v in sorted(weeks[start].items())]
        rating = sum(r for _, r in per_coach) / len(per_coach)
        out.append(CoachWeek(start=start, rating=rating, ratings=per_coach))
    return out


def typical(days: Iterable[AnswerDay], key: str) -> float | None:
    values = [d.sleep_hours for d in days if d.sleep_hours is not None] if key == "sleep_hours" else [
        d.scores[key] for d in days if key in d.scores
    ]
    return median(values) if values else None
