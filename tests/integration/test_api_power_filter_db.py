"""GET /api/power-filter on a real database. Added rows are rolled back.

No rider data is printed: a failure gives only the choice that failed.
"""

from datetime import date, datetime

import pytest
from sqlalchemy import text

from velodrome.api import power_profile

pytestmark = pytest.mark.integration


def _today_is(monkeypatch, day):
    class Today(date):
        @classmethod
        def today(cls):
            return day

    monkeypatch.setattr(power_profile, "date", Today)


def _ask(client, **params):
    response = client.get("/api/power-filter", params=params)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("today", [date(2024, 9, 30), date(2024, 12, 31)])
def test_the_filter_finds_the_riders_that_the_team_radar_shows_above_the_level(coach_client, monkeypatch, today):
    """Every duration, unit and percentile, against the two endpoints that the radar and its table are drawn from."""
    _today_is(monkeypatch, today)
    benchmarks = coach_client.get("/api/power-benchmarks").json()
    roster = {"team": "main", "season": 2024}
    choice = {"duration": "5s", "unit": "W", "percentile": "10", "months": "3"}
    period = {k: _ask(coach_client, **roster, **choice)[k] for k in ("start_date", "end_date")}
    riders = [r["rider_id"] for r in coach_client.get("/api/riders", params=roster | period).json()]
    if not riders:
        pytest.skip("this database has no roster for 2024")
    metrics = [f"power_{b['duration']}_{b['unit'].replace('/', '').lower()}" for b in benchmarks]
    body = {"rider_ids": riders, "granularity": "range", "series": [{"metric": m, "day_summary": "max"} for m in metrics]}
    radar = coach_client.post("/api/summary", json=body | period)
    assert radar.status_code == 200, radar.text
    best = {(r["rider_id"], r["series"]): r["values"][0] for r in radar.json()["results"]}
    if not any(best.values()):
        pytest.skip("this database has no power data for 2024")
    for i, benchmark in enumerate(benchmarks):
        for percentile in ("10", "25", "50", "75", "90"):
            choice = {"duration": benchmark["duration"], "unit": benchmark["unit"], "percentile": percentile}
            answer = _ask(coach_client, **roster, **choice, months="3")
            level = benchmark[f"p{percentile}"]
            assert answer["threshold"] == level, choice
            expected = {r for r in riders if best[r, i] is not None and best[r, i] > level}
            assert (set(answer["rider_ids"]) == expected) is True, choice


def test_only_roster_riders_with_a_ride_in_the_period_match(coach_client, rollback_conn, test_cyclist, monkeypatch):
    _today_is(monkeypatch, date(2031, 5, 31))
    choice = {"team": "main", "season": 2031, "duration": "20min", "unit": "W", "percentile": "90", "months": "3"}
    workout_id = rollback_conn.execute(
        text("INSERT INTO dbo.workouts (cyclist_id, workout_datetime, total_time) "
             "OUTPUT inserted.workout_id VALUES (:rider, :at, 2)"),
        {"rider": test_cyclist, "at": datetime(2031, 2, 27, 23, 59)},
    ).scalar_one()  # one minute too early: 31 May minus 3 months is 28 February
    rollback_conn.execute(
        text("INSERT INTO dbo.workouts_powers (workout_id, power_average, power_20_minutes) VALUES (:id, 250, 454)"),
        {"id": workout_id},
    )
    move = text("UPDATE dbo.workouts SET workout_datetime = :at WHERE workout_id = :id")

    rollback_conn.execute(move, {"id": workout_id, "at": datetime(2031, 5, 31, 23, 59)})
    assert _ask(coach_client, **choice)["rider_ids"] == []  # not on the roster
    rollback_conn.execute(
        text("INSERT INTO dbo.cyclists_teams (cyclist_id, season, team_id, cyclist_status, start_date, stop_date) "
             "VALUES (:rider, 2031, 8001, 'rider', :start, :stop)"),
        {"rider": test_cyclist, "start": date(2031, 1, 1), "stop": date(2031, 12, 31)},
    )
    assert _ask(coach_client, **choice)["rider_ids"] == [test_cyclist]
    rollback_conn.execute(move, {"id": workout_id, "at": datetime(2031, 2, 27, 23, 59)})
    assert _ask(coach_client, **choice)["rider_ids"] == []
    assert _ask(coach_client, **choice | {"months": "6"})["rider_ids"] == [test_cyclist]
