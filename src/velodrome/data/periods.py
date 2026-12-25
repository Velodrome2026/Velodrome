"""Splits a date range into the periods a chart shows."""

from __future__ import annotations

from calendar import monthrange
from datetime import date, datetime, time, timedelta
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


def months_before(day: date, months: int) -> date:
    """The same day of the month, `months` months earlier. 31 May minus 3 months is the last day of February."""
    year, month = divmod(day.year * 12 + day.month - 1 - months, 12)
    return date(year, month + 1, min(day.day, monthrange(year, month + 1)[1]))


def day_bounds(first_day: date, last_day: date) -> tuple[datetime, datetime]:
    """Both days included, as the half-open range the queries use: `>= start AND < end`."""
    last_day = min(last_day, date.max - timedelta(days=1))  # the day after date.max doesn't exist
    return datetime.combine(first_day, time.min), datetime.combine(last_day + timedelta(days=1), time.min)
