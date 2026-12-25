from datetime import date, datetime

import pytest

from velodrome.data.periods import build_periods, day_bounds, months_before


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


@pytest.mark.parametrize(("day", "months", "expected"), [
    (date(2026, 12, 24), 12, date(2025, 12, 24)),
    (date(2027, 1, 15), 3, date(2026, 10, 15)),
    (date(2024, 5, 31), 3, date(2024, 2, 29)),
    (date(2026, 6, 30), 6, date(2025, 12, 30)),
])
def test_months_before_keep_the_day_or_take_the_last_one_of_a_short_month(day, months, expected):
    assert months_before(day, months) == expected
