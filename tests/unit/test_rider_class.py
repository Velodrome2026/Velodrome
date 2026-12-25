import pytest

from velodrome.data.rider_class import CLASS_METRICS, LIMITS, build_rider_class


def ride(**values):
    return dict.fromkeys(CLASS_METRICS) | values


def test_the_class_limits_are_the_old_apps():
    assert LIMITS == (
        ("sprinter", "power_5s_w", 1344),
        ("puncher", "power_5min_wkg", 7.34),
        ("climber", "power_20min_wkg", 6.29),
        ("time_trialist", "power_20min_w", 425),
    )


@pytest.mark.parametrize(("name", "metric", "limit"), LIMITS)
def test_a_class_starts_above_its_limit_not_on_it(name, metric, limit):
    assert build_rider_class([ride(**{metric: limit})]) == ("domestique", [])
    assert build_rider_class([ride(**{metric: limit + 0.01})]) == (name, [name])


def test_two_or_more_limits_make_an_all_rounder_also_from_different_rides():
    rides = [ride(power_20min_w=430), ride(power_5s_w=1400, power_20min_w=300), ride()]
    assert build_rider_class(rides) == ("all_rounder", ["sprinter", "time_trialist"])
    everything = ride(power_5s_w=1400, power_5min_wkg=8.0, power_20min_wkg=7.0, power_20min_w=430)
    assert build_rider_class([everything]) == ("all_rounder", ["sprinter", "puncher", "climber", "time_trialist"])


def test_power_without_a_weight_can_still_reach_the_limits_in_watts():
    assert build_rider_class([ride(power_20min_w=430)]) == ("time_trialist", ["time_trialist"])


def test_rides_without_power_make_a_domestique_and_no_rides_no_class():
    assert build_rider_class([ride()]) == ("domestique", [])
    assert build_rider_class([]) == (None, [])
