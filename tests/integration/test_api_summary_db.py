"""POST /api/summary on a real database: made-up rides (rolled back), and the answer key (scripts/expected_totals.py).

The answer key has its own SQL and its own arithmetic. No rider data is printed: a failure names only the check.
"""

import sys
from datetime import date, datetime, time, timedelta
from pathlib import Path
from statistics import fmean

import pytest
from sqlalchemy import text

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import expected_totals as key  # noqa: E402

pytestmark = pytest.mark.integration


@pytest.fixture
def client(coach_client):
    return coach_client


def _ask(client, start, end, granularity, *series):
    body = {"rider_ids": list(key.RIDERS), "start_date": str(start), "end_date": str(end),
            "granularity": granularity, "series": [{"metric": m, "day_summary": s} for m, s in series]}
    response = client.post("/api/summary", json=body)
    assert response.status_code == 200
    body = response.json()
    return body["periods"], {(r["rider_id"], r["series"]): r["values"] for r in body["results"]}


def _expected_rides(conn, start, end):
    dates = {"start": datetime.combine(start, time()), "after_end": datetime.combine(end + timedelta(days=1), time())}
    rows = [dict(r) for r in conn.execute(key.RIDES_SQL, {"riders": list(key.RIDERS), **dates}).mappings()]
    if not rows:
        pytest.skip("the answer key's riders are not in this database")
    rides, _ = key.real_rides(rows)
    return [r for r in rides if start <= r["workout_datetime"].date() <= end]


@pytest.mark.parametrize("period", key.PERIODS, ids=lambda p: str(p[1]))
def test_the_endpoint_gives_the_answer_keys_totals(client, rollback_conn, period):
    _, start, end = period
    all_rides = _expected_rides(rollback_conn, start, end)
    _, totals = _ask(client, start, end, "range", ("distance_km", "sum"), ("elevation_gain_m", "max"),
                     ("tss", "max"), ("duration_h", "sum"), ("power_5s_w", "max"), ("power_20min_w", "max"))
    weeks, weekly = _ask(client, start, end, "week", ("tss", "mean"))
    for rider in key.RIDERS:
        rides = [r for r in all_rides if r["cyclist_id"] == rider]
        tss = [key.in_range(r["tss_actual"], key.MAX_TSS) for r in rides]
        expected = [
            _total(sum, [key.distance_km(r["distance"]) for r in rides]),
            _total(max, [key.in_range(r["elevation_gain"], key.MAX_CLIMB_M, zero_counts=True) for r in rides]),
            _total(max, tss),
            _total(sum, [key.in_range(r["total_time"], key.MAX_HOURS) for r in rides]),
            _total(max, [key.in_range(r["power_5_seconds"], key.MAX_WATTS["5 s"]) for r in rides]),
            _total(max, [key.in_range(r["power_20_minutes"], key.MAX_WATTS["20 min"]) for r in rides]),
        ]
        got = [totals[rider, i][0] for i in range(len(expected))]
        same = [g == pytest.approx(e) for g, e in zip(got, expected, strict=True)]
        assert all(same), "distance, climb, TSS, hours, 5 s, 20 min"
        by_week = key.weekly_mean(key.by_day(rides, tss, fmean))
        same = [v == pytest.approx(by_week.get(datetime.fromisoformat(w).date()))
                for w, v in zip(weeks, weekly[rider, 0], strict=True)]
        assert all(same), "TSS per week"


def test_best_w_per_kg_matches_the_answer_key_and_is_the_same_in_every_granularity(client, rollback_conn):
    metrics = {"power_5s_wkg": "power_5_seconds", "power_1min_wkg": "power_1_minute",
               "power_5min_wkg": "power_5_minutes", "power_20min_wkg": "power_20_minutes"}
    riders = {"riders": list(key.RIDERS)}
    weigh_ins = {r: [] for r in key.RIDERS}
    for row in rollback_conn.execute(key.WEIGHTS_SQL, riders).mappings():
        weigh_ins[row["cyclist_id"]].append((row["date_time"], float(row["kg"])))
    profiles = {r["cyclist_id"]: r["kg"] for r in rollback_conn.execute(key.PROFILE_SQL, riders).mappings()}
    for _, start, end in key.PERIODS:
        all_rides = _expected_rides(rollback_conn, start, end)
        answers = [_ask(client, start, end, granularity, *((m, "max") for m in metrics))[1]
                   for granularity in ("range", "month", "week", "day")]
        for rider in key.RIDERS:
            rides = [(r, key.weight_at(r["workout_datetime"], weigh_ins[rider], profiles.get(rider))[0])
                     for r in all_rides if r["cyclist_id"] == rider]
            for i, (label, column) in enumerate(zip(key.MAX_WATTS, metrics.values(), strict=True)):
                watts = [(key.in_range(r[column], key.MAX_WATTS[label]), kg) for r, kg in rides]
                expected = _total(max, [w / kg if w and kg else None for w, kg in watts])
                same = [_total(max, answer[rider, i]) == pytest.approx(expected) for answer in answers]
                assert all(same), f"best {label}"


def _total(combine, values):
    found = [v for v in values if v is not None]
    return combine(found) if found else None


def test_stored_rides_come_back_as_values_and_no_file_is_written(
    client, rollback_conn, test_cyclist, tmp_path, monkeypatch
):
    monkeypatch.chdir(tmp_path)  # the old app wrote an Excel file on every request
    rides = [
        # Two rides on Monday 5 May (one in metres), none on Tuesday, one late on the last day.
        (datetime(2031, 5, 5, 9), 80_000.0, 15.0, 4.0, 20.0),
        (datetime(2031, 5, 5, 17), 20.0, 21.0, 18.0, 100.0),
        (datetime(2031, 5, 7, 23, 59), 50.0, None, None, None),
    ]
    for i, (at, distance, average, low, high) in enumerate(rides):
        rollback_conn.execute(
            text("INSERT INTO dbo.workouts (workout_tp_id, cyclist_id, workout_datetime, total_time, distance, "
                 "temp_avg, temp_min, temp_max) VALUES (:tp, :rider, :at, 2, :distance, :average, :low, :high)"),
            {"tp": 9_200_000_000 + i, "rider": test_cyclist, "at": at, "distance": distance, "average": average,
             "low": low, "high": high},
        )
    body = {"rider_ids": [test_cyclist], "start_date": str(date(2031, 5, 5)), "end_date": str(date(2031, 5, 7)),
            "granularity": "day", "series": [{"metric": "distance_km", "day_summary": "sum"},
                                             {"metric": "temperature_c", "day_summary": "mean", "band": True}]}
    response = client.post("/api/summary", json=body)
    assert response.status_code == 200, response.text
    distance, temperature = response.json()["results"]
    assert distance["values"] == [100.0, None, 50.0]
    assert temperature["values"] == [18.0, None, None]
    # The highest temperature of 100 is impossible, so that ride counts with its average.
    assert (temperature["low"], temperature["high"]) == ([4.0, None, None], [21.0, None, None])
    assert list(tmp_path.iterdir()) == []
