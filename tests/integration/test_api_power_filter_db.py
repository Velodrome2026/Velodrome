"""GET /api/power-filter on a real database. Added rows are rolled back.

The answer key (scripts/expected_totals.py) has its own SQL and arithmetic. No rider data is printed: a failure gives
only the choice that failed.
"""

import sys
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from pathlib import Path

import pytest
from sqlalchemy import text

from velodrome.api import power_profile

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import expected_totals as key  # noqa: E402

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


AUTUMN_2024 = {"start_date": "2024-09-30", "end_date": "2024-12-31"}


@pytest.mark.parametrize(("today", "period"), [
    (date(2024, 9, 30), {"start_date": "2024-06-30", "end_date": "2024-09-30"}),  # during the season
    (date(2024, 12, 31), AUTUMN_2024),
    (date(2026, 12, 24), AUTUMN_2024),  # a past season
])
def test_the_filter_finds_the_riders_that_the_team_radar_shows_above_the_level(coach_client, monkeypatch, today, period):
    """Every duration, unit and percentile, against the two endpoints that the radar and its table are drawn from."""
    _today_is(monkeypatch, today)
    benchmarks = coach_client.get("/api/power-benchmarks").json()
    roster = {"team": "main", "season": 2024}
    riders = [r["rider_id"] for r in coach_client.get("/api/riders", params=roster | period).json()]
    if not riders:
        pytest.skip("this database has no roster for 2024")
    metrics = [f"power_{b['duration']}_{b['unit'].replace('/', '').lower()}" for b in benchmarks]
    series = [{"metric": m, "day_summary": "max"} for m in metrics]
    body = {"rider_ids": riders, "granularity": "range", "series": series}
    radar = coach_client.post("/api/summary", json=body | period)
    assert radar.status_code == 200, radar.text
    best = {(r["rider_id"], r["series"]): r["values"][0] for r in radar.json()["results"]}
    if not any(best.values()):
        pytest.skip("this database has no power data for 2024")
    for i, benchmark in enumerate(benchmarks):
        for percentile in ("10", "25", "50", "75", "90"):
            choice = {"duration": benchmark["duration"], "unit": benchmark["unit"], "percentile": percentile}
            answer = _ask(coach_client, **roster, **choice, months="3")
            assert {k: answer[k] for k in period} == period, choice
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


def test_a_past_season_is_judged_on_its_own_last_months(coach_client, rollback_conn, test_cyclist, monkeypatch):
    _today_is(monkeypatch, date(2033, 6, 15))
    choice = {"team": "main", "season": 2031, "duration": "20min", "unit": "W", "percentile": "90", "months": "3"}
    rollback_conn.execute(
        text("INSERT INTO dbo.cyclists_teams (cyclist_id, season, team_id, cyclist_status, start_date, stop_date) "
             "VALUES (:rider, 2031, 8001, 'rider', :start, :stop)"),
        {"rider": test_cyclist, "start": date(2031, 1, 1), "stop": date(2031, 12, 31)},
    )
    workout_id = rollback_conn.execute(
        text("INSERT INTO dbo.workouts (cyclist_id, workout_datetime, total_time) "
             "OUTPUT inserted.workout_id VALUES (:rider, :at, 2)"),
        {"rider": test_cyclist, "at": datetime(2033, 6, 1, 9)},
    ).scalar_one()
    rollback_conn.execute(
        text("INSERT INTO dbo.workouts_powers (workout_id, power_average, power_20_minutes) VALUES (:id, 250, 454)"),
        {"id": workout_id},
    )

    def found(at, **over):
        rollback_conn.execute(
            text("UPDATE dbo.workouts SET workout_datetime = :at WHERE workout_id = :id"), {"id": workout_id, "at": at}
        )
        return _ask(coach_client, **choice | over)["rider_ids"]

    assert found(datetime(2033, 6, 1, 9)) == []  # in the last months before today, but not in the season
    assert found(datetime(2032, 1, 1, 0, 0)) == []
    assert found(datetime(2031, 12, 31, 23, 59)) == [test_cyclist]
    assert found(datetime(2031, 9, 30, 0, 0)) == [test_cyclist]
    assert found(datetime(2031, 9, 29, 23, 59)) == []
    assert found(datetime(2031, 9, 29, 23, 59), months="12") == [test_cyclist]


KEY_DURATIONS = {"5s": "5 s", "1min": "1 min", "5min": "5 min", "20min": "20 min"}


@pytest.mark.parametrize(("months", "start"), [("3", date(2024, 9, 30)), ("12", date(2023, 12, 31))])
def test_a_past_season_matches_the_answer_key(coach_client, rollback_conn, monkeypatch, months, start):
    _today_is(monkeypatch, date(2026, 12, 24))
    end = date(2024, 12, 31)
    roster = {"team": "main", "season": 2024}
    dates = {"start_date": str(start), "end_date": str(end)}
    riders = [r["rider_id"] for r in coach_client.get("/api/riders", params=roster | dates).json()]
    if not riders:
        pytest.skip("this database has no roster for 2024")
    best = _best_of_the_key(rollback_conn, riders, start, end)
    if not best:
        pytest.skip("this database has no power data for 2024")
    for benchmark in coach_client.get("/api/power-benchmarks").json():
        if benchmark["duration"] not in KEY_DURATIONS:
            continue
        for percentile in ("10", "25", "50", "75", "90"):
            choice = {"duration": benchmark["duration"], "unit": benchmark["unit"], "percentile": percentile}
            answer = _ask(coach_client, **roster, **choice, months=months)
            of_choice = (KEY_DURATIONS[benchmark["duration"]], benchmark["unit"])
            expected = {r for r in riders if best.get((r, *of_choice), 0) > benchmark[f"p{percentile}"]}
            assert (set(answer["rider_ids"]) == expected) is True, choice


def _best_of_the_key(conn, riders, start, end):
    """The highest value per rider, duration and unit, by the answer key's rules. No entry: no value."""
    dates = {"start": datetime.combine(start, time()), "after_end": datetime.combine(end + timedelta(days=1), time())}
    rides, _ = key.real_rides(conn.execute(key.RIDES_SQL, {"riders": riders, **dates}).mappings())
    profiles = {r["cyclist_id"]: r["kg"] for r in conn.execute(key.PROFILE_SQL, {"riders": riders}).mappings()}
    weigh_ins = defaultdict(list)
    for r in conn.execute(key.WEIGHTS_SQL, {"riders": riders}).mappings():
        weigh_ins[r["cyclist_id"]].append((r["date_time"], float(r["kg"])))
    best = defaultdict(float)
    for ride in rides:
        rider, at = ride["cyclist_id"], ride["workout_datetime"]
        if not start <= at.date() <= end:  # a copy on another day
            continue
        kg, _ = key.weight_at(at, weigh_ins[rider], profiles.get(rider))
        for duration, column in key.POWER_COLUMNS.items():
            watts = key.in_range(ride[column], key.MAX_WATTS[duration])
            if watts is not None:
                best[rider, duration, "W"] = max(best[rider, duration, "W"], watts)
                if kg:
                    best[rider, duration, "W/kg"] = max(best[rider, duration, "W/kg"], watts / kg)
    return dict(best)
