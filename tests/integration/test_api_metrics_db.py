"""GET /api/metrics on a real database: made-up values in 2031, later than any real one, rolled back afterwards."""

from datetime import date, datetime

import pytest
from sqlalchemy import text

from velodrome.data.metrics import METRICS

pytestmark = pytest.mark.integration


@pytest.fixture
def add(rollback_conn):
    def insert(table, **values):
        rollback_conn.execute(
            text(f"INSERT INTO dbo.{table} ({', '.join(values)}) VALUES ({', '.join(f':{c}' for c in values)})"), values
        )

    return insert


@pytest.fixture
def last_days(coach_client):
    def get():
        response = coach_client.get("/api/metrics")
        assert response.status_code == 200, response.text
        return {metric["key"]: metric["data_until"] for metric in response.json()}

    return get


def changed(before, after):
    return {key: day for key, day in after.items() if day != before[key]}


def test_a_ride_moves_only_the_metrics_it_has_a_real_value_for(add, last_days, test_cyclist):
    before = last_days()
    assert list(before) == list(METRICS)
    ride = {"cyclist_id": test_cyclist, "total_time": 2.0}
    add("workouts", workout_tp_id=9_300_000_000, workout_datetime=datetime(2031, 5, 5, 9), tss_actual=50.0, **ride)
    # Later, but its TSS is impossible, and the one after it was only planned.
    add("workouts", workout_tp_id=9_300_000_001, workout_datetime=datetime(2031, 5, 6, 9), tss_actual=1001.0, **ride)
    add("workouts", workout_tp_id=9_300_000_002, workout_datetime=datetime(2031, 5, 7, 9), tss_actual=50.0,
        cyclist_id=test_cyclist)
    assert changed(before, last_days()) == {"tss": "2031-05-05", "duration_h": "2031-05-06"}


def test_a_weigh_in_and_an_answer_move_only_their_own_metrics(add, last_days, test_cyclist):
    before = last_days()
    add("metrics", athlete_id=test_cyclist, date_time=datetime(2031, 5, 5, 7), weight_in_kilograms=70.0)
    add("metrics", athlete_id=test_cyclist, date_time=datetime(2031, 5, 6, 7), weight_in_kilograms=7.0)
    add("gs_rider_responses", rider_name="Metrics Test Rider", date_=date(2031, 5, 8), sleep_quality=5.0)
    assert changed(before, last_days()) == {"weight_kg": "2031-05-05", "sleep_quality": "2031-05-08"}
