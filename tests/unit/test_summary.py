from datetime import date, datetime

import pytest

from velodrome.data.periods import build_periods
from velodrome.data.summary import build_band, build_ride_values, summarise_days, summarise_periods, top_days

MONDAY = date(2026, 12, 28)


def ride(day, value, metric="tss", hour=9, **over):
    return {"workout_datetime": datetime(day.year, day.month, day.day, hour), metric: value} | over


def december(day):
    return date(2026, 12, day)


def values(*rides, metric="tss"):
    return build_ride_values(rides, metric)


@pytest.mark.parametrize(("summary", "expected"), [
    ("sum", 120.0), ("mean", 60.0), ("max", 70.0), ("min", 50.0), ("count", 2),
])
def test_two_rides_on_one_day_become_one_value(summary, expected):
    # The third ride has no value: it doesn't count, not even as a ride.
    rides = values(ride(MONDAY, 50.0), ride(MONDAY, 70.0, hour=23), ride(MONDAY, None))
    assert summarise_days(rides, summary) == {MONDAY: expected}


def test_a_ride_value_of_zero_is_a_value():
    assert summarise_days(values(ride(MONDAY, 0.0)), "sum") == {MONDAY: 0.0}


def test_a_weekly_mean_is_the_mean_of_the_days_not_of_the_rides():
    rides = values(ride(MONDAY, 50.0), ride(MONDAY, 70.0), ride(december(30), 80.0))
    periods = build_periods(MONDAY, december(31), "week")
    assert summarise_periods(summarise_days(rides, "mean"), periods, "week", "mean") == [70.0]


@pytest.mark.parametrize(("granularity", "expected"), [
    ("day", [None, 10.0, None, 20.0, None, None, 40.0]),
    ("week", [10.0, 60.0]),  # the weeks of 21 and 28 December
    ("month", [30.0, 40.0]),
    ("year", [30.0, 40.0]),
    ("range", [70.0]),
])
def test_days_become_periods_across_new_year_with_gaps_and_the_last_day(granularity, expected):
    start, end = december(26), date(2027, 1, 1)
    days = {december(27): 10.0, december(29): 20.0, end: 40.0}
    periods = build_periods(start, end, granularity)
    assert summarise_periods(days, periods, granularity, "sum") == expected


def test_a_period_without_a_ride_is_none_and_not_zero():
    periods = build_periods(date(2026, 11, 1), december(31), "month")
    assert summarise_periods({}, periods, "month", "sum") == [None, None]
    assert summarise_periods({MONDAY: 3}, periods, "month", "count") == [None, 1]


def test_the_band_is_the_lowest_and_highest_ride_not_day():
    rides = values(ride(MONDAY, 50.0), ride(MONDAY, 70.0), ride(december(30), 65.0))
    assert build_band(rides, build_periods(MONDAY, december(31), "week"), "week") == ([50.0], [70.0])


def test_the_temperature_band_uses_each_rides_extremes_and_its_average_when_one_is_missing():
    rides = values(
        ride(MONDAY, 15.0, "temperature_c", temperature_low_c=4.0, temperature_high_c=None),
        ride(december(29), 20.0, "temperature_c", temperature_low_c=None, temperature_high_c=31.0),
        ride(december(30), None, "temperature_c", temperature_low_c=-9.0, temperature_high_c=45.0),
        metric="temperature_c",
    )
    periods = build_periods(MONDAY, december(30), "day")
    assert build_band(rides, periods, "day") == ([4.0, 20.0, None], [15.0, 31.0, None])


def test_top_days_are_the_highest_first_and_equal_days_by_date():
    days = {december(30): 9.0, december(28): 9.0, december(29): 7.0, december(31): 12.0}
    assert top_days(days, 3) == [(december(31), 12.0), (december(28), 9.0), (december(30), 9.0)]


def test_top_days_are_fewer_when_there_are_fewer_days():
    assert top_days({MONDAY: 5.0}, 3) == [(MONDAY, 5.0)]
    assert top_days({}, 3) == []
