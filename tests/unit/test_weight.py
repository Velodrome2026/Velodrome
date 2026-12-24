from datetime import datetime, timedelta

import pytest

from velodrome.data.metrics import POWER_DURATIONS
from velodrome.data.rules import BEST_POWERS
from velodrome.data.weight import RiderWeights, RideWeight, WeighIn

RIDE = datetime(2026, 5, 31, 9)


def weigh_ins(*days_before_and_kg):
    found = [WeighIn(RIDE - timedelta(days=days), kg) for days, kg in days_before_and_kg]
    return sorted(found, key=lambda w: w.at)


@pytest.mark.parametrize(("before", "kg"), [
    ([(1, 70.0)], 70.0),
    ([(20, 90.0), (12, 70.0), (11, 71.0), (1, 72.0)], 71.0),  # only the last three
    ([(40, 90.0), (3, 70.0), (1, 72.0)], 71.0),  # the one from 40 days before doesn't count
    ([(28, 70.0), (1, 72.0)], 71.0),  # exactly four weeks still counts
    ([(900, 75.0), (400, 68.0)], 68.0),  # none in four weeks: the latest, however old
    ([(0, 70.0)], 70.0),  # at the start of the ride
])
def test_a_weigh_in_before_the_ride_is_used_and_not_the_profile(before, kg):
    assert RiderWeights(weigh_ins(*before), 65.0).for_ride(RIDE) == RideWeight(kg, is_profile=False)


def test_a_weigh_in_after_the_start_never_counts_even_on_the_same_day():
    later = weigh_ins((-0.1, 80.0), (-5, 81.0))
    assert RiderWeights(later, 65.0).for_ride(RIDE) == RideWeight(65.0, is_profile=True)
    assert RiderWeights(weigh_ins((2, 70.0)) + later, 65.0).for_ride(RIDE) == RideWeight(70.0, is_profile=False)


def test_a_rider_without_any_weight_has_none():
    assert RiderWeights().for_ride(RIDE) is None


def test_every_duration_has_a_power_limit_and_none_rises_with_time():
    assert list(BEST_POWERS) == list(POWER_DURATIONS)
    limits = [highest for _, highest in BEST_POWERS.values()]
    assert limits == sorted(limits, reverse=True)
