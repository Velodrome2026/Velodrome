from datetime import date

import pytest

from velodrome.data.periods import build_periods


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
