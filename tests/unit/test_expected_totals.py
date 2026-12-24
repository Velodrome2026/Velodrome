import sys
from datetime import date, datetime
from pathlib import Path
from statistics import fmean

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from expected_totals import by_day, distance_km, real_rides, rider_class, weekly_mean, weight_at  # noqa: E402

RIDE_DAY = datetime(2024, 5, 31, 9)


def row(**over):
    base = {"workout_id": 1, "workout_tp_id": 10, "workout_datetime": RIDE_DAY}
    return base | {"total_time": 2.0, "power_average": None, "minutes": 0} | over


def test_a_ride_stored_twice_counts_once():
    rides, copies = real_rides([row(), row(workout_id=2), row(workout_id=3, workout_tp_id=11)])
    assert ([r["workout_id"] for r in rides], copies) == ([1, 3], 1)


def test_a_planned_workout_is_not_a_ride_but_one_without_power_is():
    rides, _ = real_rides([row(total_time=None), row(workout_id=2, workout_tp_id=11)])
    assert [r["workout_id"] for r in rides] == [2]


@pytest.mark.parametrize(("stored", "km"), [(120_000.0, 120.0), (120.0, 120.0), (0.0, None), (None, None)])
def test_distance_is_in_km_whether_stored_in_metres_or_km(stored, km):
    assert distance_km(stored) == km


def test_weekly_mean_averages_each_day_first_and_skips_days_without_a_value():
    rides = [row(), row(), row(workout_datetime=datetime(2024, 5, 27)), row(workout_datetime=datetime(2024, 5, 28))]
    days = by_day(rides, [50.0, 70.0, 80.0, None], fmean)
    assert weekly_mean(days) == {date(2024, 5, 27): 70.0}


def test_weight_is_the_mean_of_the_last_three_weigh_ins_of_four_weeks_then_an_older_one_then_the_profile():
    recent = [(datetime(2024, 5, day), kg) for day, kg in ((10, 90.0), (20, 70.0), (21, 71.0), (22, 72.0))]
    assert weight_at(RIDE_DAY, recent, 65) == (71.0, "weigh-ins")
    assert weight_at(RIDE_DAY, [(datetime(2023, 1, 1), 68.0)], 65) == (68.0, "older weigh-in")
    assert weight_at(RIDE_DAY, [(datetime(2024, 6, 1), 68.0), (datetime(2024, 5, 30), 7.0)], 65) == (65.0, "profile")
    assert weight_at(RIDE_DAY, [], None) == (None, "none")


@pytest.mark.parametrize(("watts", "wkg", "expected"), [
    ({"5 s": 1345}, {}, "Sprinter"),
    ({"5 s": 1344, "20 min": 425}, {"5 min": 7.34, "20 min": 6.29}, "Domestique"),
    ({"5 s": 900, "20 min": 430}, {"20 min": 6.3}, "All-Rounder (Climber, Time trialist)"),
    ({}, {}, "Domestique"),
])
def test_rider_class_limits(watts, wkg, expected):
    assert rider_class(watts, wkg) == expected
