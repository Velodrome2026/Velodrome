from datetime import datetime, time

import pytest

from velodrome.importer import mapping as m


@pytest.fixture
def workouts(tp_fixture):
    return tp_fixture("workouts.json")


def test_only_ridden_bike_workouts_are_loaded(workouts):
    ridden, planned, run = workouts
    assert m.is_bike(ridden) and m.is_ridden(ridden)
    assert m.is_bike(planned) and not m.is_ridden(planned)
    assert not m.is_bike(run)


def test_workout_row_units_and_fields(workouts):
    row = m.workout_row(workouts[0], cyclist_id=42)
    assert row["workout_tp_id"] == 3100000001
    assert row["cyclist_id"] == 42
    assert row["workout_datetime"] == datetime(2026, 10, 5, 9, 12, 30)
    assert row["start_time"] == time(9, 12, 30)
    assert row["workout_week"] == 41 and row["workout_month"] == 10
    assert row["distance"] == pytest.approx(98.45)  # metres -> km
    assert row["distance_planned"] == pytest.approx(95.0)
    assert row["total_time"] == 3.25
    assert row["tss_actual"] == 182.4 and row["IF"] == 0.76
    assert row["tss_calculation_method"] == "Power"
    assert row["tags"] == "tempo,base"
    assert row["completed"] == 1
    assert row["last_modified_date"] == datetime(2026, 10, 5, 14, 2, 11)
    assert row["workout_type"] == "Bike"


def test_missing_values_stay_none(workouts):
    row = m.workout_row(workouts[1], cyclist_id=1)
    assert row["distance"] is None and row["total_time"] is None and row["tss_actual"] is None
    assert row["workout_datetime"] == datetime(2026, 10, 6)  # no StartTime: the workout day


def test_text_is_cut_to_the_column_length():
    row = m.workout_row({"Id": 1, "Title": "x" * 800, "TssCalculationMethod": "HeartRateTrimp"}, 1)
    assert len(row["workout_title"]) == 500
    assert row["tss_calculation_method"] == "HeartRateT"  # varchar(10)


@pytest.mark.parametrize(
    "label, seconds",
    [("5Seconds", 5), ("1Minute", 60), ("20Minutes", 1200), ("1Hour", 3600), ("3Hours", 10800),
     ("MM5Sec", 5), ("MM1Min", 60), ("MM20Min", 1200), ("MM1Hour", 3600), ("MM90Min", 5400), ("MM3Hour", 10800),
     ("90 min", 5400), ("12s", 12), ("nonsense", None)],
)  # fmt: skip
def test_label_seconds(label, seconds):
    assert m.label_seconds(label) == seconds


def test_meanmaxes_keep_known_durations_only(tp_fixture):
    mm = m.parse_meanmaxes(tp_fixture("meanmaxes.json"))
    assert mm["power"][5] == 812.0 and mm["power"][10800] == 214.0
    assert 6000 not in mm["power"]  # 100 minutes has no column
    assert mm["cadence"][1200] == 96.4
    assert "hr" not in mm  # MeanMaxHeartRates: null (no HR strap)


def test_meanmaxes_ignore_zero_and_unknown_blocks():
    data = {"MeanMaxPowers": {"MeanMaxes": {"5Seconds": 0, "1Minute": 400}}, "MeanMaxSpeedsByDistance": {"MeanMaxes": {"5Seconds": 9}}}
    assert m.parse_meanmaxes(data) == {"power": {60: 400.0}}
    assert m.parse_meanmaxes(None) == {}


def test_time_in_zones(tp_fixture):
    zones = m.parse_timeinzones(tp_fixture("timeinzones.json"))
    assert len(zones["power"].zones) == 10  # this rider has 10 power zones; 6 columns get the first 6
    assert zones["power"].zones[1] == (174, 236, 4200)
    assert zones["power"].threshold == 315.0
    assert zones["hr"].resting == 44
    assert "speed" not in zones  # TimeInSpeedZones: null


def test_zones_follow_tp_order_not_text_order():
    data = {"TimeInPowerZones": {"TimeInZones": {str(i): {"Seconds": i, "Minimum": i, "Maximum": i} for i in (10, 2, 1, 0)}}}
    assert [z[2] for z in m.parse_timeinzones(data)["power"].zones] == [0, 1, 2, 10]


def test_summary_rows_fill_every_table(tp_fixture, workouts):
    rows = m.summary_rows(
        workouts[0], m.parse_meanmaxes(tp_fixture("meanmaxes.json")), m.parse_timeinzones(tp_fixture("timeinzones.json"))
    )
    p = rows["workouts_powers"]
    assert p["power_average"] == 212.0 and p["normalized_power"] == 238.0
    assert p["power_20_minutes"] == 298.0 and p["power_12_seconds"] is None
    assert p["power_zone_2"] == 4200 and p["power_zone_6_max"] == 2000 and p["power_zone_threshold"] == 315.0
    h = rows["workouts_hrs"]
    assert h["hr_zone_2"] == 6000 and h["hr_zone_5_min"] == 169 and isinstance(h["hr_zone_5_min"], int)
    assert h["hr_5_seconds"] is None  # no HR mean-maxes and no stream given
    assert rows["workouts_speeds"]["speed_average"] == 8.41 and rows["workouts_speeds"]["speed_zone_7"] is None
    assert rows["workouts_cadences"]["cadence_20_minutes"] == 96  # int column
    # every column name exists in the real tables (checked against the schema in the integration tests)
    assert len(p) == 3 + 16 + 6 * 3 + 3


def test_samples_and_minute_rows(tp_fixture):
    samples = m.parse_samples(tp_fixture("details.json"))
    assert len(samples) == 180
    assert samples[0]["offset_ms"] == 0 and samples[0]["power"] == 200
    rows = m.minute_rows(samples)
    assert [r["mil_s_offset"] for r in rows] == [0, 60_000, 120_000, 180_000]
    first = rows[0]
    # HR 0 between 20 s and 40 s is a dropout: averaged over the 40 good seconds only
    good_hr = [120 + s // 10 for s in range(60) if not 20 <= s < 40]
    assert first["heart_rate"] == pytest.approx(sum(good_hr) / len(good_hr))
    # GPS: the first 5 s have none and the 0,0 point at 5 s is dropped
    assert first["position_lat"] == pytest.approx(sum(32.08 + s * 1e-5 for s in range(6, 60)) / 54)
    # 0 W while coasting is real
    assert rows[1]["power"] == pytest.approx((sum(200 + s % 10 for s in range(70, 120))) / 60)
    assert rows[1]["cadence"] == pytest.approx(90 * 50 / 60)


def test_values_follow_the_channel_order():
    data = {"WorkoutChannels": {"Channels": ["Power", "Unknown", "HeartRate"], "Data": [
        {"MillisecondOffset": 0, "Values": [100, 7, 0]},
        {"MillisecondOffset": 1000, "Values": [300, 7, 140]},
        {"MillisecondOffset": 61000, "Values": [None, 7, 150]},
    ]}}  # fmt: skip
    rows = m.minute_rows(m.parse_samples(data))
    assert rows[0]["power"] == 200 and rows[0]["heart_rate"] == 140
    assert rows[1]["mil_s_offset"] == 60_000 and rows[1]["power"] is None
    assert m.parse_samples({"WorkoutChannels": None}) == []


def test_hr_meanmaxes_come_from_the_stream_when_tp_has_none(tp_fixture, workouts):
    samples = m.parse_samples(tp_fixture("details.json"))
    rows = m.summary_rows(workouts[0], {}, {}, stream=samples)
    h = rows["workouts_hrs"]
    assert h["hr_5_seconds"] == 139  # last seconds before 200 s: 139 bpm
    assert h["hr_1_minute"] is not None and h["hr_5_minutes"] is None  # ride shorter than 5 min
    assert h["hr_average"] == 132.0  # TP's own average wins


def test_stream_meanmax_needs_90_percent_coverage():
    samples = [{"offset_ms": s * 1000, "power": 300.0} for s in range(0, 10)] + [
        {"offset_ms": s * 1000, "power": 100.0} for s in range(15, 20)
    ]
    best = m.stream_meanmax(samples, "power")
    assert best[5] == 300.0
    assert 10 in best and best[10] == 300.0
    assert 12 not in best or best[12] < 300.0


def test_metrics(tp_fixture):
    rows = m.parse_metrics(tp_fixture("metrics.json"))
    assert len(rows) == 2  # the third has no values
    first = rows[0]
    assert first.date_time == datetime(2026, 10, 5, 6, 30)
    assert first.values == {
        "upload_client": "WHOOP", "time_zone_id": "Europe/Berlin", "HRV": 128.0, "pulse": 44,
        "sleep_hours": 7.6, "time_in_deep_sleep": 1.4, "weight_in_kilograms": 66.8, "percen_fat": 7.9,
    }  # fmt: skip
    assert first.unknown == {"SomethingNew"}
    assert rows[1].values == {"pulse": 46, "mood": "Good"}


def test_parse_dt_variants():
    assert m.parse_dt("2026-10-05T14:02:11.1234567Z") == datetime(2026, 10, 5, 14, 2, 11)
    assert m.parse_dt("2026-10-05T14:02:11+03:00") == datetime(2026, 10, 5, 14, 2, 11)
    assert m.parse_dt("garbage") is None and m.parse_dt(None) is None
