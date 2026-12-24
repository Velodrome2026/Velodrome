"""Splits a date range into the periods a chart shows."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Literal

Granularity = Literal["day", "week", "month", "year", "range"]


def period_start(day: date, granularity: Granularity, range_start: date) -> date:
    """First day of the period that holds `day`. Weeks start on Monday; `range` is one period."""
    if granularity == "week":
        return day - timedelta(days=day.weekday())
    if granularity == "month":
        return day.replace(day=1)
    if granularity == "year":
        return day.replace(month=1, day=1)
    return range_start if granularity == "range" else day


def build_periods(start: date, end: date, granularity: Granularity) -> list[date]:
    """Every period from `start` to `end`, both included, oldest first and without gaps.

    The first one can begin before `start`, for example on the Monday of that week.
    """
    days = (start + timedelta(days=i) for i in range((end - start).days + 1))
    return list(dict.fromkeys(period_start(day, granularity, start) for day in days))
