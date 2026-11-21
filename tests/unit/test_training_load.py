from datetime import date, timedelta

import pytest

from velodrome.api.training_load import build_training_load
from velodrome.data.load import RideLoad, daily_load, form_zone, tss_per_hour
from velodrome.data.periods import Period


def every_day(start, n, tss=100.0, hours=2.0):
    return [RideLoad(start + timedelta(days=i), hours, tss) for i in range(n)]


def test_fitness_and_fatigue_follow_the_42_and_7_day_averages():
    days, estimated = daily_load(every_day(date(2024, 1, 1), 42), date(2024, 1, 1), date(2024, 2, 11))
    end = days[-1]
    assert end.fitness == pytest.approx(100 * (1 - (41 / 42) ** 42), abs=0.01)
    assert end.fatigue == pytest.approx(100 * (1 - (6 / 7) ** 42), abs=0.01)
    assert estimated == 0


def test_form_is_yesterdays_fitness_minus_fatigue():
    days, _ = daily_load(every_day(date(2024, 1, 1), 3), date(2024, 1, 1), date(2024, 1, 4))
    assert days[0].form == 0  # nothing before the first day
    for yesterday, today in zip(days, days[1:]):
        assert today.form == pytest.approx(yesterday.fitness - yesterday.fatigue)


def test_days_without_rides_count_as_zero_and_several_rides_add_up():
    rides = [RideLoad(date(2024, 1, 1), 1, 50), RideLoad(date(2024, 1, 1), 1, 70)]
    days, _ = daily_load(rides, date(2024, 1, 1), date(2024, 1, 3))
    assert [d.tss for d in days] == [120, 0, 0]
    assert days[2].fitness < days[1].fitness < days[0].fitness


def test_missing_tss_is_estimated_from_the_riders_tss_per_hour():
    rides = [RideLoad(date(2024, 1, 1), 2, 120), RideLoad(date(2024, 1, 2), 3, 150), RideLoad(date(2024, 1, 3), 2, None)]
    assert tss_per_hour(rides) == 55  # median of 60 and 50
    days, estimated = daily_load(rides, date(2024, 1, 1), date(2024, 1, 3))
    assert estimated == 1
    assert (days[2].tss, days[2].estimated_tss) == (110, 110)


def test_ride_without_time_or_tss_counts_as_zero():
    days, estimated = daily_load([RideLoad(date(2024, 1, 1), None, None)], date(2024, 1, 1), date(2024, 1, 1))
    assert (days[0].tss, estimated) == (0, 0)


@pytest.mark.parametrize(
    ("form", "zone"),
    [(-45, "very_tired"), (-30, "building"), (-11, "building"), (-10, "neutral"), (4.9, "neutral"), (5, "fresh"), (25, "losing_fitness")],
)
def test_form_zones(form, zone):
    assert form_zone(form) == zone


def rows(start, n, tss=100.0):
    return [{"day": start + timedelta(days=i), "hours": 2.0, "tss": tss} for i in range(n)]


def test_season_summary_uses_the_warm_up_and_stops_at_the_last_data_day():
    # Rides from Oct 2023 to the end of the data (10 Mar 2024).
    data = rows(date(2023, 10, 1), 162)
    load = build_training_load(2024, "with_team", data, data_end=date(2024, 3, 10))
    s = load.summary
    assert load.days[0].date == date(2024, 1, 1) and load.days[-1].date == date(2024, 3, 10)
    assert s.last_day == date(2024, 3, 10)
    assert s.warm_up_rides == 92  # 1 Oct to 31 Dec 2023
    assert load.days[0].fitness > 50  # January doesn't start from zero
    assert s.rides == 70 and s.estimated_rides == 0
    assert sum(s.zone_days.values()) == len(load.days)
    assert s.peak.date == date(2024, 3, 10)


def test_a_window_builds_fitness_from_before_it_and_counts_only_its_days():
    # Hard training in January, an easy March: the peak in March is on 1 March, not in January.
    data = rows(date(2023, 10, 1), 123, tss=150) + rows(date(2024, 2, 1), 60, tss=20)
    march = Period(date(2024, 3, 1), date(2024, 3, 31))
    load = build_training_load(2024, "with_team", data, data_end=date(2024, 12, 31), period=march)
    s = load.summary
    assert load.days[0].date == date(2024, 3, 1) and load.days[-1].date == date(2024, 3, 31)
    assert load.days[0].fitness > 50  # built up before the window, not from zero
    assert s.rides == 31  # only rides inside the window
    assert s.warm_up_rides == 120  # a ride every day in the 120 days before 1 March
    assert s.peak.date == date(2024, 3, 1)
    assert sum(s.zone_days.values()) == 31


def test_a_window_without_rides_still_has_the_fitness_built_up_before_it():
    # Trained in January and February, injured all of March: March starts fit and fades.
    march = Period(date(2024, 3, 1), date(2024, 3, 31))
    load = build_training_load(2024, "with_team", rows(date(2024, 1, 1), 60), data_end=date(2024, 12, 31), period=march)
    s = load.summary
    assert s.rides == 0 and s.warm_up_rides == 60
    assert s.peak.date == date(2024, 3, 1) and s.peak.fitness > 50
    assert load.days[-1].fitness < load.days[0].fitness


def test_a_window_with_no_rides_before_or_in_it_has_no_summary():
    march = Period(date(2024, 3, 1), date(2024, 3, 31))
    assert build_training_load(2024, "with_team", [], data_end=date(2024, 12, 31), period=march).summary is None


def test_a_window_after_the_last_data_day_has_no_summary():
    march = Period(date(2024, 3, 1), date(2024, 3, 31))
    load = build_training_load(2024, "with_team", rows(date(2024, 1, 1), 30), data_end=date(2024, 2, 1), period=march)
    assert load.summary is None


def test_season_without_rides_has_no_summary():
    load = build_training_load(2019, "before_joining", [], data_end=date(2024, 12, 31))
    assert load.summary is None and load.days == []
