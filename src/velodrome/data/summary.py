"""Turns the rides of one rider into chart values: rides to days, then days to periods.

The two steps matter. A weekly mean is the mean of the days, not of the rides, as in the old app. Days and
periods without a value are left out of every calculation and never become 0.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from statistics import fmean
from typing import Any, Literal

from velodrome.data.periods import Granularity, period_start
from velodrome.data.weight import WeighIn

Summary = Literal["sum", "mean", "max", "min", "count"]

_COMBINE: dict[Summary, Callable[[list[float]], float]] = {
    "sum": sum, "mean": fmean, "max": max, "min": min, "count": len,
}


@dataclass(frozen=True)
class RideValue:
    """One ride's (or weigh-in's) value of one metric. `low` and `high` equal it, except for temperature."""

    day: date
    value: float
    low: float
    high: float


def build_ride_values(rides: Iterable[Mapping[str, Any]], metric: str) -> list[RideValue]:
    """The rides that have a value for the metric. Rows as `read_rides()` returns them, of one rider."""
    found = []
    for ride in rides:
        value = ride[metric]
        if value is None:
            continue
        low = high = None
        if metric == "temperature_c":
            low, high = ride["temperature_low_c"], ride["temperature_high_c"]
        found.append(
            RideValue(
                day=ride["workout_datetime"].date(),
                value=value,
                low=value if low is None else low,
                high=value if high is None else high,
            )
        )
    return found


def build_weigh_in_values(weigh_ins: Iterable[WeighIn], start: date, end: date) -> list[RideValue]:
    """The weigh-ins from `start` to `end`, both included, also on days without a ride."""
    return [RideValue(w.at.date(), w.kg, w.kg, w.kg) for w in weigh_ins if start <= w.at.date() <= end]


def summarise_days(values: Iterable[RideValue], summary: Summary) -> dict[date, float]:
    """One value per day, only for days that have one. `count` is the number of rides with a value."""
    days: dict[date, list[float]] = defaultdict(list)
    for v in values:
        days[v.day].append(v.value)
    return {day: _COMBINE[summary](found) for day, found in days.items()}


def summarise_periods(
    days: Mapping[date, float], periods: Sequence[date], granularity: Granularity, summary: Summary
) -> list[float | None]:
    """One value per period of `build_periods()`; None when no day of the period has one."""
    return _per_period(days.items(), periods, granularity, _COMBINE[summary])


def build_band(
    values: Sequence[RideValue], periods: Sequence[date], granularity: Granularity
) -> tuple[list[float | None], list[float | None]]:
    """The lowest and the highest ride of each period."""
    return (
        _per_period(((v.day, v.low) for v in values), periods, granularity, min),
        _per_period(((v.day, v.high) for v in values), periods, granularity, max),
    )


def top_days(days: Mapping[date, float], number: int) -> list[tuple[date, float]]:
    """The days with the highest values, highest first. Of equal days, the earlier one comes first."""
    return sorted(days.items(), key=lambda item: (-item[1], item[0]))[:number]


def _per_period(
    dated: Iterable[tuple[date, float]],
    periods: Sequence[date],
    granularity: Granularity,
    combine: Callable[[list[float]], float],
) -> list[float | None]:
    found: dict[date, list[float]] = defaultdict(list)
    for day, value in dated:
        found[period_start(day, granularity, periods[0])].append(value)
    return [combine(found[period]) if period in found else None for period in periods]
