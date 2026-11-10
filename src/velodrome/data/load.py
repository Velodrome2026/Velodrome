"""Training load: fitness, fatigue and form from daily TSS (the performance management model).

- Fitness (CTL): exponentially weighted average of daily TSS, time constant 42 days.
- Fatigue (ATL): the same with 7 days.
- Form (TSB): yesterday's fitness minus yesterday's fatigue.
TrainingPeaks' convention: value_today = value_yesterday + (TSS_today - value_yesterday) / days.

Missing TSS: a ride with a time but no TSS gets an estimate from the rider's own TSS per hour in the
same period (median over their rides with both), and is marked as estimated. A ride with neither
counts as 0. Days without rides are 0 TSS, as in TrainingPeaks.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, timedelta

from velodrome.data.power import percentile

FITNESS_DAYS = 42
FATIGUE_DAYS = 7
WARM_UP_DAYS = 120  # computed from this long before the season, so January doesn't start at zero

# Form zones (TrainingPeaks' usual bands), in plain words. Lower bound inclusive.
FORM_ZONES: tuple[tuple[str, float | None, float | None], ...] = (
    ("very_tired", None, -30),  # high risk of overreaching
    ("building", -30, -10),  # productive training
    ("neutral", -10, 5),
    ("fresh", 5, 25),  # ready to race
    ("losing_fitness", 25, None),  # rested so long that fitness drops
)


def form_zone(form: float) -> str:
    for name, low, high in FORM_ZONES:
        if (low is None or form >= low) and (high is None or form < high):
            return name
    raise AssertionError("zones cover every value")


@dataclass(frozen=True)
class RideLoad:
    day: date
    hours: float | None
    tss: float | None


@dataclass
class Day:
    day: date
    tss: float
    estimated_tss: float  # part of `tss` that was estimated
    fitness: float
    fatigue: float
    form: float


def tss_per_hour(rides: Iterable[RideLoad]) -> float | None:
    rates = [r.tss / r.hours for r in rides if r.tss and r.hours and r.hours > 0.25]
    return percentile(rates, 0.5) if rates else None


def daily_load(rides: Sequence[RideLoad], start: date, end: date) -> tuple[list[Day], int]:
    """Day-by-day fitness, fatigue and form from `start` to `end` (inclusive).

    Returns the days and how many rides got an estimated TSS.
    """
    rate = tss_per_hour(rides)
    per_day: dict[date, list[float]] = {}  # day -> [tss, estimated part]
    estimated = 0
    for r in rides:
        if r.day < start or r.day > end:
            continue
        slot = per_day.setdefault(r.day, [0.0, 0.0])
        if r.tss is not None:
            slot[0] += r.tss
        elif r.hours and rate is not None:
            guess = r.hours * rate
            slot[0] += guess
            slot[1] += guess
            estimated += 1

    days: list[Day] = []
    fitness = fatigue = 0.0
    day = start
    while day <= end:
        tss, guess = per_day.get(day, (0.0, 0.0))
        form = fitness - fatigue  # yesterday's values
        fitness += (tss - fitness) / FITNESS_DAYS
        fatigue += (tss - fatigue) / FATIGUE_DAYS
        days.append(Day(day=day, tss=tss, estimated_tss=guess, fitness=fitness, fatigue=fatigue, form=form))
        day += timedelta(days=1)
    return days, estimated
