from datetime import date, datetime

import pytest

from velodrome.api.power_curve import build_season_curve, build_team_band, lab_weights
from velodrome.data.power import DURATIONS, Weights, clean_curve, make_weights, percentile


def test_clean_curve_keeps_a_falling_curve():
    values = {5: 1200, 60: 600, 1200: 380, 3600: 330}
    assert clean_curve(values) == {5: 1200.0, 60: 600.0, 1200: 380.0, 3600: 330.0}


def test_clean_curve_drops_values_above_the_ceiling():
    assert clean_curve({5: 2500, 60: 600, 10800: 997}) == {60: 600.0}


def test_clean_curve_drops_a_longer_duration_that_beats_a_shorter_one():
    # 6 min may not beat 5 min by more than 2%; 10 min is then compared with 5 min.
    assert clean_curve({300: 400, 360: 420, 600: 390}) == {300: 400.0, 600: 390.0}
    assert clean_curve({300: 400, 360: 405}) == {300: 400.0, 360: 405.0}  # within 2%


def test_clean_curve_ignores_missing_zero_and_negative():
    assert clean_curve({5: None, 10: 0, 12: -3, 20: 900}) == {20: 900.0}


def test_weights_nearest_measurement_then_profile():
    w = make_weights([(date(2024, 3, 1), 64.0), (date(2024, 3, 1), 66.0), (date(2024, 6, 1), 63.0), (date(2024, 7, 1), 140.0)], 70)
    assert w.at(date(2024, 3, 5)) == (65.0, "measured")  # same-day readings averaged
    assert w.at(date(2024, 5, 20)) == (63.0, "measured")  # nearest, after
    assert w.at(date(2024, 12, 1)) == (63.0, "measured")  # 183 days after the last reading; 140 kg was dropped
    assert w.at(date(2025, 6, 2)) == (70.0, "profile")  # the last reading is 366 days before
    assert make_weights([], None).at(date(2024, 1, 1)) is None
    assert make_weights([], 30).at(date(2024, 1, 1)) is None  # an impossible profile weight is ignored


def test_weights_never_come_from_more_than_60_days_after_the_ride():
    w = make_weights([(date(2023, 6, 1), 74.0), (date(2024, 3, 1), 71.0)], 77.0)
    assert w.at(date(2023, 4, 2)) == (74.0, "measured")  # 60 days before the reading: near enough
    assert w.at(date(2023, 4, 1)) == (77.0, "profile")  # 61 days before it, and nothing earlier
    # Between two readings far apart: the earlier one, even though the later one is nearer ...
    assert w.at(date(2023, 12, 1)) == (74.0, "measured")  # 183 days after the first, 91 before the second
    # ... until the later one is within 60 days.
    assert w.at(date(2024, 1, 1)) == (71.0, "measured")  # exactly 60 days before the second


def test_weights_use_the_nearest_of_weigh_ins_and_team_checks():
    w = make_weights([(date(2023, 1, 1), 75.0), (date(2023, 6, 1), 74.0)], 77.4, lab=[(date(2023, 5, 4), 76.3), (date(2023, 6, 1), 73.6)])
    assert w.at(date(2023, 5, 1)) == (76.3, "lab")  # the team check is nearer than either weigh-in
    assert w.at(date(2023, 1, 10)) == (75.0, "measured")
    assert w.at(date(2023, 6, 1)) == (73.6, "lab")  # both on one day: the team check is kept
    assert make_weights([], 77.4, lab=[(date(2023, 5, 4), 120.0)]).at(date(2023, 5, 4)) == (77.4, "profile")  # dropped
    assert Weights([date(2023, 1, 1)], [70.0], None).at(date(2023, 1, 2)) == (70.0, "measured")  # no sources: weigh-ins


def test_lab_weights_link_only_mapped_names_to_the_riders_asked_for():
    rows = [
        {"name": "Houle ", "day": date(2023, 5, 17), "kg": 70.0},
        {"name": "Houle", "day": date(2023, 6, 11), "kg": 70.1},
        {"name": "Piccoli", "day": date(2022, 12, 9), "kg": 70.6},  # not in the name map
        {"name": "Zabel", "day": date(2023, 1, 11), "kg": 79.8},  # a rider not asked for
        {"name": "Houle", "day": None, "kg": 71.0},
    ]
    names = {"Houle": 2581, "Zabel": 5428}
    assert lab_weights(rows, names, {2581}) == {2581: [(date(2023, 5, 17), 70.0), (date(2023, 6, 11), 70.1)]}


def test_percentile_matches_linear_interpolation():
    assert percentile([1, 2, 3, 4], 0.5) == 2.5
    assert percentile([10], 0.75) == 10
    assert percentile([1, 2, 3, 4, 5], 0.25) == 2
    with pytest.raises(ValueError):
        percentile([], 0.5)


def ride(ride_id, day, rider=7, **best):
    """A ride row; pass best power as best_5=…, best_1200=…"""
    row = {"workout_id": ride_id, "cyclist_id": rider, "workout_datetime": datetime.combine(day, datetime.min.time())}
    row |= {f"best_{s}": None for s in DURATIONS}
    return row | best


def test_season_curve_takes_the_best_ride_per_duration_with_its_date_and_weight():
    weights = make_weights([(date(2024, 8, 15), 65.0)], 70)  # 17 days before ride 2 (near); 135 days after ride 1 (too far ahead)
    rows = [
        ride(1, date(2024, 4, 2), best_5=1100, best_1200=360),
        ride(2, date(2024, 9, 1), best_5=1250, best_1200=350),
        ride(3, date(2024, 9, 2)),  # no power
    ]
    curve = build_season_curve(2024, "with_team", rows, weights)
    assert (curve.rides, curve.rides_with_power) == (3, 2)
    five, twenty = curve.points
    assert (five.seconds, five.watts, five.ride_id, five.weight_source) == (5, 1250, 2, "measured")
    assert five.wkg == round(1250 / 65, 2)
    assert (twenty.seconds, twenty.watts, twenty.ride_id, twenty.weight_source, twenty.wkg) == (1200, 360, 1, "profile", round(360 / 70, 2))


def test_team_band_counts_each_rider_once_and_needs_five_riders():
    weights = {r: Weights([], [], 70.0) for r in range(1, 7)}
    rows = []
    for rider in range(1, 7):
        rows.append(ride(rider * 10, date(2024, 5, 1), rider=rider))
        rows[-1]["best_1200"] = 300 + rider * 10  # 310 … 360 W
        rows.append(ride(rider * 10 + 1, date(2024, 6, 1), rider=rider))
        rows[-1]["best_1200"] = 200  # a weaker ride, ignored for the rider's best
    rows[0]["best_5"] = 1000  # only one rider has a 5 s value: no band there
    band = build_team_band(rows, weights)
    assert [b.seconds for b in band] == [1200]
    b = band[0]
    assert b.riders == 6
    assert b.p50_wkg == round(percentile([w / 70 for w in (310, 320, 330, 340, 350, 360)], 0.5), 2)
