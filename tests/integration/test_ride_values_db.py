"""The ride-cleaning rules on made-up rides, rolled back afterwards."""

from datetime import date, datetime

import pytest
from sqlalchemy import text

from velodrome.data.ride_values import RIDE_METRICS, read_rides

pytestmark = pytest.mark.integration

START, END = date(2031, 5, 1), date(2031, 5, 31)
TP_ID = 9_100_000_000


@pytest.fixture
def add_ride(rollback_conn, test_cyclist):
    """Stores one ride and returns its workout_id. `power` goes to dbo.workouts_powers."""

    def add(tp_id=TP_ID, at=datetime(2031, 5, 10, 9), power=None, minutes=0, **columns):
        values = {"workout_tp_id": tp_id, "cyclist_id": test_cyclist, "workout_datetime": at, "total_time": 2.0}
        values |= columns
        names = ", ".join(f"[{c}]" for c in values)
        ride = rollback_conn.execute(
            text(f"INSERT INTO dbo.workouts ({names}) OUTPUT inserted.workout_id "
                 f"VALUES ({', '.join(f':{c}' for c in values)})"), values
        ).scalar_one()
        if power:
            rollback_conn.execute(
                text(f"INSERT INTO dbo.workouts_powers (workout_id, {', '.join(power)}) "
                     f"VALUES (:workout_id, {', '.join(f':{c}' for c in power)})"), {"workout_id": ride, **power}
            )
        for minute in range(minutes):
            rollback_conn.execute(
                text("INSERT INTO dbo.workout_details (w_id, mil_s_offset) VALUES (:ride, :offset)"),
                {"ride": ride, "offset": minute * 60_000},
            )
        return ride

    return add


@pytest.fixture
def read(rollback_conn, test_cyclist):
    def run(*metrics, start=START, end=END):
        return read_rides(rollback_conn, [test_cyclist], start, end, metrics)

    return run


def ids(rides):
    return [r["workout_id"] for r in rides]


def test_every_ride_metric_can_be_read(add_ride, read):
    add_ride()
    assert set(read(*RIDE_METRICS)[0]) >= RIDE_METRICS


def test_the_copy_with_a_time_counts_even_when_it_was_stored_later(add_ride, read):
    add_ride(total_time=None, minutes=2)
    second = add_ride(distance=80.0)
    assert [(r["workout_id"], r["distance_km"]) for r in read("distance_km")] == [(second, 80.0)]


def test_of_two_copies_with_a_time_the_one_with_power_counts_then_the_first(add_ride, read):
    add_ride()
    powered = add_ride(power={"power_average": 200.0})
    first = add_ride(tp_id=TP_ID + 1)
    add_ride(tp_id=TP_ID + 1)
    assert sorted(ids(read("tss"))) == [powered, first]


def test_a_ride_with_copies_on_two_days_counts_only_on_the_day_of_the_best_copy(add_ride, read):
    add_ride(at=datetime(2031, 5, 10), total_time=None, minutes=2)
    best = add_ride(at=datetime(2031, 5, 11, 9))
    assert ids(read("tss", end=date(2031, 5, 10))) == []
    assert ids(read("tss", start=date(2031, 5, 11))) == [best]


def test_a_planned_copy_never_replaces_the_ride(add_ride, read):
    add_ride(total_time=None)
    ridden = add_ride(total_time=None, minutes=2)
    assert ids(read("tss")) == [ridden]


def test_a_planned_workout_is_not_a_ride_but_one_without_power_is(add_ride, read):
    add_ride(total_time=None)
    ridden = add_ride(tp_id=TP_ID + 1)
    assert ids(read("power_average_w")) == [ridden]


def test_rides_without_a_trainingpeaks_id_all_count(add_ride, read):
    assert ids(read("tss")) == []
    rides = [add_ride(tp_id=None), add_ride(tp_id=None)]
    assert ids(read("tss")) == rides


def test_both_end_days_are_included_until_midnight(add_ride, read):
    times = (datetime(2031, 4, 30, 23, 59), datetime(2031, 5, 1), datetime(2031, 5, 31, 23, 59), datetime(2031, 6, 1))
    rides = [add_ride(tp_id=TP_ID + i, at=at) for i, at in enumerate(times)]
    assert ids(read("tss")) == rides[1:3]


@pytest.mark.parametrize(("column", "stored", "metric", "value"), [
    ("distance", 120_000.0, "distance_km", 120.0),
    ("distance", 120.0, "distance_km", 120.0),
    ("distance", 0.0, "distance_km", None),
    ("elevation_gain", 0.0, "elevation_gain_m", 0.0),
    ("elevation_gain", 8001.0, "elevation_gain_m", None),
    ("total_time", 12.5, "duration_h", None),
    ("tss_actual", 1001.0, "tss", None),
    ("IF", 1.7, "intensity_factor", None),
    ("calories", 12_001, "calories", None),
    ("calories", 12_000, "calories", 12_000),
    ("energy", 117_000_000.0, "energy_kj", None),
    ("temp_avg", -5.0, "temperature_c", -5.0),
    ("temp_avg", 51.0, "temperature_c", None),
    ("temp_max", 100.0, "temperature_high_c", None),
    ("temp_min", -21.0, "temperature_low_c", None),
])
def test_a_value_is_converted_or_left_out_and_the_ride_stays(add_ride, read, column, stored, metric, value):
    add_ride(**{column: stored})
    asked = "temperature_c" if metric.startswith("temperature") else metric
    assert [r[metric] for r in read(asked)] == [value]


def test_power_limits_and_the_variability_index(add_ride, read):
    add_ride(power={"power_average": 200.0, "normalized_power": 250.0, "power_5_seconds": 2100.0,
                    "power_3_hours": 431.0})
    add_ride(tp_id=TP_ID + 1, power={"power_average": 601.0, "normalized_power": 250.0})
    good, bad = read("variability_index", "power_average_w", "power_5s_w", "power_180min_w")
    assert (good["variability_index"], good["power_5s_w"], good["power_180min_w"]) == (1.25, 2100.0, None)
    assert (bad["variability_index"], bad["power_average_w"]) == (None, None)


def test_w_per_kg_uses_the_stored_weigh_ins_then_the_profile_weight(add_ride, read, rollback_conn, test_cyclist):
    rollback_conn.execute(
        text("UPDATE dbo.cyclists SET pcs_weight = 64 WHERE cyclist_id = :rider"), {"rider": test_cyclist}
    )
    for day, kg in ((8, 79.0), (9, 81.0)):
        rollback_conn.execute(
            text("INSERT INTO dbo.metrics (athlete_id, date_time, weight_in_kilograms) VALUES (:rider, :at, :kg)"),
            {"rider": test_cyclist, "at": datetime(2031, 5, day, 7), "kg": kg},
        )
    add_ride(at=datetime(2031, 5, 7, 9), power={"power_5_seconds": 800.0})
    add_ride(tp_id=TP_ID + 1, power={"power_5_seconds": 1000.0})  # 10 May
    rides = read("power_5s_wkg", "ride_weight_kg")
    assert [(r["power_5s_wkg"], r["ride_weight_kg"], r["is_profile_weight"]) for r in rides] == [
        (12.5, 64.0, True), (12.5, 80.0, False),
    ]


def test_a_metric_that_is_not_stored_with_the_ride_is_refused(read):
    with pytest.raises(ValueError, match="weight_kg"):
        read("weight_kg")
