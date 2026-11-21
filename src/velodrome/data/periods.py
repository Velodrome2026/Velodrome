"""A time window inside one season: the whole season, a month, or chosen dates.

The roster is per season (a calendar year), so a window never crosses New Year. Both ends are
whole days and both are included: 1–31 March is `Period(date(2023, 3, 1), date(2023, 3, 31))`.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any


class PeriodError(ValueError):
    """A window that can't be used (the message says why, for a 422 response)."""


@dataclass(frozen=True)
class Period:
    start: date  # first day, included
    end: date  # last day, included

    @classmethod
    def season(cls, year: int) -> Period:
        return cls(date(year, 1, 1), date(year, 12, 31))

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1

    def contains(self, day: date) -> bool:
        return self.start <= day <= self.end

    def sql_params(self) -> dict[str, Any]:
        """`:start` / `:end` for `x >= :start AND x < :end` on a datetime column (end = the next midnight)."""
        next_midnight = datetime.combine(self.end + timedelta(days=1), time())
        return {"start": datetime.combine(self.start, time()), "end": next_midnight}


def parse_period(season: int, start: date | None, end: date | None) -> Period:
    """The window asked for: neither date -> the whole season; both -> those days.

    Raises PeriodError when only one date is given, the start is after the end, or a date is outside
    the season.
    """
    whole = Period.season(season)
    if start is None and end is None:
        return whole
    if start is None or end is None:
        raise PeriodError("Give both from and to, or neither for the whole season.")
    if start > end:
        raise PeriodError(f"from ({start}) is after to ({end}).")
    if not (whole.contains(start) and whole.contains(end)):
        raise PeriodError(f"from and to must both be in {season} (the roster is per season).")
    return Period(start, end)
