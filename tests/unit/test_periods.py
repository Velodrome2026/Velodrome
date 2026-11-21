from datetime import date, datetime

import pytest

from velodrome.data.periods import Period, PeriodError, parse_period


def test_season_is_the_calendar_year_with_both_ends_included():
    p = Period.season(2024)
    assert (p.start, p.end, p.days) == (date(2024, 1, 1), date(2024, 12, 31), 366)
    assert p.contains(date(2024, 12, 31)) and not p.contains(date(2025, 1, 1))


def test_sql_params_end_at_the_next_midnight_so_the_last_day_counts():
    p = Period(date(2023, 3, 1), date(2023, 3, 31))
    assert p.sql_params() == {"start": datetime(2023, 3, 1), "end": datetime(2023, 4, 1)}
    one_day = Period(date(2023, 2, 3), date(2023, 2, 3))
    assert one_day.days == 1 and one_day.sql_params()["end"] == datetime(2023, 2, 4)


def test_parse_period_whole_season_or_a_window():
    assert parse_period(2023, None, None) == Period.season(2023)
    assert parse_period(2023, date(2023, 2, 3), date(2023, 2, 17)) == Period(date(2023, 2, 3), date(2023, 2, 17))
    assert parse_period(2023, date(2023, 5, 1), date(2023, 5, 1)).days == 1


@pytest.mark.parametrize(
    ("start", "end", "message"),
    [
        (date(2023, 3, 1), None, "both"),
        (None, date(2023, 3, 1), "both"),
        (date(2023, 3, 10), date(2023, 3, 1), "after"),
        (date(2022, 12, 20), date(2023, 1, 5), "in 2023"),  # crosses New Year
        (date(2023, 12, 20), date(2024, 1, 5), "in 2023"),
    ],
)
def test_parse_period_refuses_windows_it_cant_use(start, end, message):
    with pytest.raises(PeriodError, match=message):
        parse_period(2023, start, end)
