from datetime import date, timedelta

from velodrome.api.wellness import build_wellness
from velodrome.data.periods import Period
from velodrome.data.wellness import daily_values, keep_main_hrv_scale, with_averages


def row(day, **values):
    base = {k: None for k in ("hrv", "resting_hr", "sleep_hours", "deep_h", "light_h", "rem_h", "awake_h", "weight_kg", "spo2")}
    return {"day": day} | base | values


def test_several_readings_a_day_are_averaged_and_impossible_values_dropped():
    d = date(2024, 3, 1)
    days = daily_values([row(d, hrv=100, weight_kg=64), row(d, hrv=110, weight_kg=66, resting_hr=240), row(d, resting_hr=40)])
    assert days[d] == {"hrv": 105, "weight_kg": 65, "resting_hr": 40}


def test_zero_counts_as_missing():
    assert daily_values([row(date(2024, 1, 1), sleep_hours=0, hrv=0)]) == {}


def test_hrv_keeps_the_riders_main_scale():
    days = {date(2024, 1, i): {"hrv": v} for i, v in enumerate([100, 110, 9.5, 120], start=1)}
    assert keep_main_hrv_scale(days) == 1
    assert [d.get("hrv") for d in days.values()] == [100, 110, None, 120]
    # A rider who mostly uses the log-type scale keeps that one instead.
    days = {date(2024, 1, i): {"hrv": v} for i, v in enumerate([9.8, 10.1, 140, 9.9], start=1)}
    assert keep_main_hrv_scale(days) == 1
    assert [d.get("hrv") for d in days.values()] == [9.8, 10.1, None, 9.9]


def test_seven_day_average_needs_three_readings():
    start = date(2024, 1, 1)
    days = {start + timedelta(days=i): {"resting_hr": 40 + i} for i in (0, 1, 2, 10)}
    out = with_averages(days, ["resting_hr"])
    assert "resting_hr" not in out[1].averages  # only two readings so far
    assert out[2].averages["resting_hr"] == 41  # (40 + 41 + 42) / 3
    assert "resting_hr" not in out[3].averages  # day 10: the earlier readings are out of the window


def test_build_wellness_summary():
    rows = [
        row(date(2024, 1, 1), hrv=100, weight_kg=66, sleep_hours=8, deep_h=1.5, light_h=4.5, rem_h=2),
        row(date(2024, 1, 2), hrv=104, resting_hr=38),
        row(date(2024, 1, 3), hrv=9, weight_kg=65),  # HRV on another scale: dropped
    ]
    w = build_wellness(2024, "with_team", rows)
    assert w.season_days == 366
    # In a window, the days to read `days` against are the window's.
    assert build_wellness(2024, "with_team", rows, Period(date(2024, 1, 1), date(2024, 1, 31))).season_days == 31
    assert (w.measures["hrv"].days, w.measures["hrv"].median) == (2, 102)
    assert w.measures["spo2"].days == 0 and w.measures["spo2"].median is None
    assert (w.latest_weight.date, w.latest_weight.kg) == (date(2024, 1, 3), 65)
    assert w.hrv_other_scale_dropped == 1
    assert [d.date for d in w.days] == [date(2024, 1, 1), date(2024, 1, 2), date(2024, 1, 3)]
    assert w.days[0].deep_h == 1.5 and w.days[2].hrv is None


def test_empty_season():
    w = build_wellness(2019, "before_joining", [])
    assert w.days == [] and w.latest_weight is None and all(m.days == 0 for m in w.measures.values())
