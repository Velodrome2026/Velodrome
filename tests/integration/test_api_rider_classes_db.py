"""GET /api/rider-classes on a real database: made-up rides (rolled back), and the answer key.

The answer key (scripts/expected_totals.py) has its own SQL, limits and arithmetic. No rider data is printed: a failure
names only the check.
"""

import sys
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from pathlib import Path

import pytest
from sqlalchemy import text

from velodrome.api.contract import SAMPLE_HEADER

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import expected_totals as key  # noqa: E402

pytestmark = pytest.mark.integration

MAIN_TEAM = 2523
MAY = {"season": 2031, "start_date": "2031-05-01", "end_date": "2031-05-31"}


def _classes(client, **params):
    response = client.get("/api/rider-classes", params={"team": "main"} | params)
    assert response.status_code == 200, response.text
    assert SAMPLE_HEADER not in response.headers
    ids = [r["rider_id"] for r in response.json()]
    assert ids == sorted(set(ids))
    return {r["rider_id"]: (r["rider_class"], r["strengths"]) for r in response.json()}


# --- Made-up rides


@pytest.fixture
def rider(rollback_conn, test_cyclist):
    """A rider of 70 kg on the main team in 2031."""
    rollback_conn.execute(
        text("INSERT INTO dbo.cyclists_teams (cyclist_id, season, team_id, cyclist_status, start_date, stop_date) "
             "VALUES (:id, 2031, :team, 'rider', '2031-01-01', '2031-12-31')"), {"id": test_cyclist, "team": MAIN_TEAM})
    rollback_conn.execute(text("UPDATE dbo.cyclists SET pcs_weight = 70 WHERE cyclist_id = :id"), {"id": test_cyclist})
    return test_cyclist


@pytest.fixture
def add_ride(rollback_conn, rider):
    def add(day, tp_id=None, hours=2.0, hour=9, **power):
        ride = rollback_conn.execute(
            text("INSERT INTO dbo.workouts (workout_tp_id, cyclist_id, workout_datetime, total_time) "
                 "OUTPUT inserted.workout_id VALUES (:tp, :rider, :at, :hours)"),
            {"tp": tp_id, "rider": rider, "at": datetime(2031, 5, day, hour, 59), "hours": hours},
        ).scalar_one()
        columns = "".join(f", {c}" for c in power)
        values = "".join(f", :{c}" for c in power)
        rollback_conn.execute(
            text(f"INSERT INTO dbo.workouts_powers (workout_id{columns}) VALUES (:ride{values})"),
            {"ride": ride, **power},
        )

    return add


def test_the_class_comes_from_the_best_of_all_rides_in_the_dates(coach_client, add_ride, rider):
    add_ride(1, hour=0, power_5_seconds=1400)
    add_ride(31, hour=23, power_20_minutes=430, power_5_minutes=450)  # 6.14 W/kg, 6.43 W/kg
    assert _classes(coach_client, **MAY) == {rider: ("all_rounder", ["sprinter", "time_trialist"])}
    assert _classes(coach_client, **MAY | {"start_date": "2031-05-02"}) == {rider: ("time_trialist", ["time_trialist"])}
    assert _classes(coach_client, **MAY | {"end_date": "2031-05-30"}) == {rider: ("sprinter", ["sprinter"])}


def test_w_per_kg_uses_the_riders_weight(coach_client, add_ride, rider):
    add_ride(5, power_5_minutes=515)  # 7.36 W/kg
    add_ride(6, power_20_minutes=424)  # 6.06 W/kg
    assert _classes(coach_client, **MAY) == {rider: ("puncher", ["puncher"])}


def test_no_rides_no_power_impossible_power_and_no_roster(coach_client, add_ride, rider):
    assert _classes(coach_client, **MAY) == {rider: (None, [])}
    add_ride(5, hours=None)  # planned, never ridden
    assert _classes(coach_client, **MAY) == {rider: (None, [])}
    add_ride(6)
    add_ride(7, power_5_seconds=5000)
    assert _classes(coach_client, **MAY) == {rider: ("domestique", [])}
    assert _classes(coach_client, **MAY | {"season": 2032}) == {}
    assert _classes(coach_client, **MAY | {"team": "development"}) == {}


def test_only_the_best_copy_of_a_ride_stored_twice_counts(coach_client, add_ride, rider):
    add_ride(5, tp_id=9_300_000_000, hours=None, power_average=200, power_5_seconds=1400)
    add_ride(5, tp_id=9_300_000_000, hours=2.0, power_average=200, power_5_seconds=1000)
    assert _classes(coach_client, **MAY) == {rider: ("domestique", [])}


# --- The answer key

NAMES = {"Sprinter": "sprinter", "Puncher": "puncher", "Climber": "climber", "Time trialist": "time_trialist",
         "Domestique": "domestique"}


def _expected_classes(conn, riders, start, end):
    dates = {"start": datetime.combine(start, time()), "after_end": datetime.combine(end + timedelta(days=1), time())}
    rows, weigh_ins = defaultdict(list), defaultdict(list)
    for row in conn.execute(key.RIDES_SQL, {"riders": riders, **dates}).mappings():
        rows[row["cyclist_id"]].append(dict(row))
    for row in conn.execute(key.WEIGHTS_SQL, {"riders": riders}).mappings():
        weigh_ins[row["cyclist_id"]].append((row["date_time"], float(row["kg"])))
    profiles = {r["cyclist_id"]: r["kg"] for r in conn.execute(key.PROFILE_SQL, {"riders": riders}).mappings()}
    expected = {}
    for rider in riders:
        rides = [r for r in key.real_rides(rows[rider])[0] if start <= r["workout_datetime"].date() <= end]
        if not rides:
            expected[rider] = (None, [])
            continue
        line = next(x for x in key.rider_report(rides, weigh_ins[rider], profiles.get(rider)) if x.startswith("Class "))
        name, _, passed = line.removeprefix("Class").strip().partition(" (")
        strengths = [NAMES[n] for n in passed.rstrip(")").split(", ")] if passed else [NAMES[name]]
        expected[rider] = ("all_rounder" if passed else NAMES[name], [s for s in strengths if s != "domestique"])
    return expected


@pytest.mark.parametrize(("start", "end"), [
    *((start, end) for _, start, end in key.PERIODS),
    (date(2024, 1, 1), date(2024, 12, 31)),
], ids=str)
def test_a_whole_roster_matches_the_answer_key(coach_client, rollback_conn, start, end):
    got = _classes(coach_client, season=start.year, start_date=str(start), end_date=str(end))
    expected = _expected_classes(rollback_conn, list(got), start, end) if got else {}
    if not any(name for name, _ in expected.values()):
        pytest.skip("this database has no rides of the roster")
    wrong = sum(got[rider] != expected[rider] for rider in got)
    assert wrong == 0, f"{wrong} of {len(got)} riders have another class or other strengths"
