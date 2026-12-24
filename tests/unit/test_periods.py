from datetime import date, datetime

import pytest

from velodrome.data.periods import build_periods, day_bounds


@pytest.mark.parametrize(("granularity", "expected"), [
    ("day", [date(2026, 12, 30), date(2026, 12, 31), date(2027, 1, 1), date(2027, 1, 2)]),
    ("week", [date(2026, 12, 28)]),
    ("month", [date(2026, 12, 1), date(2027, 1, 1)]),
    ("year", [date(2026, 1, 1), date(2027, 1, 1)]),
    ("range", [date(2026, 12, 30)]),
])
def test_periods_across_new_year_are_in_order_and_include_the_last_day(granularity, expected):
    assert build_periods(date(2026, 12, 30), date(2027, 1, 2), granularity) == expected


def test_a_week_starts_on_monday():
    assert build_periods(date(2026, 12, 27), date(2026, 12, 28), "week") == [date(2026, 12, 21), date(2026, 12, 28)]


def test_day_bounds_include_the_whole_last_day():
    assert day_bounds(date(2024, 2, 28), date(2024, 2, 29)) == (datetime(2024, 2, 28), datetime(2024, 3, 1))


def test_day_bounds_of_the_last_possible_day_do_not_overflow():
    assert day_bounds(date.max, date.max) == (datetime(9999, 12, 31), datetime(9999, 12, 31))
