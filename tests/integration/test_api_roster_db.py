"""GET /api/teams and GET /api/riders on a real database. Added rows are rolled back."""

from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from velodrome.accounts.users import Account
from velodrome.api.app import create_app
from velodrome.api.deps import get_connection, get_current_user
from velodrome.data.identity import aliases

pytestmark = pytest.mark.integration

SEASON = 2024
MAIN_TEAM = 2523


@pytest.fixture
def client(rollback_conn):
    app = create_app()
    app.dependency_overrides[get_connection] = lambda: rollback_conn
    coach = Account(id=1, email="coach@velodrome.test", name="Test Coach", role="coach", status="active")
    app.dependency_overrides[get_current_user] = lambda: coach
    return TestClient(app)


@pytest.fixture
def rostered_rider(rollback_conn, test_cyclist):
    _add_to_roster(rollback_conn, test_cyclist, "rider")
    return test_cyclist


def _add_to_roster(conn, cyclist_id, status, season=SEASON):
    conn.execute(
        text(
            """
            INSERT INTO dbo.cyclists_teams (cyclist_id, season, team_id, cyclist_status, start_date, stop_date)
            VALUES (:cyclist_id, :season, :team_id, :status, :start, :stop)
            """
        ),
        {"cyclist_id": cyclist_id, "season": season, "team_id": MAIN_TEAM, "status": status,
         "start": date(season, 1, 1), "stop": date(season, 12, 31)},
    )  # fmt: skip


def _add_workout(conn, cyclist_id, when, hours):
    return conn.execute(
        text(
            "INSERT INTO dbo.workouts (cyclist_id, workout_datetime, total_time) "
            "OUTPUT inserted.workout_id VALUES (:id, :at, :hours)"
        ),
        {"id": cyclist_id, "at": when, "hours": hours},
    ).scalar_one()


def _riders(client, **params):
    season = params.get("season", SEASON)
    whole_season = {"start_date": f"{season}-01-01", "end_date": f"{season}-12-31"}
    response = client.get("/api/riders", params={"team": "main", "season": season} | whole_season | params)
    assert response.status_code == 200, response.text
    return response.json()


def _has_rides(client, cyclist_id, **params):
    return [r["has_rides"] for r in _riders(client, **params) if r["rider_id"] == cyclist_id]


@pytest.mark.parametrize("season", [2024, 2025, 2026])
@pytest.mark.parametrize(("team", "ids"), [("main", "2523, 8001"), ("development", "8002, 8003")])
def test_roster_matches_the_cyclists_teams_rows(client, rollback_conn, team, ids, season):
    rows = rollback_conn.execute(
        text(f"SELECT cyclist_id FROM dbo.cyclists_teams WHERE season = :season AND team_id IN ({ids})"),
        {"season": season},
    ).scalars()
    expected = {aliases().get(cyclist_id, cyclist_id) for cyclist_id in rows}
    riders = [r["rider_id"] for r in _riders(client, team=team, season=season)]
    assert len(riders) == len(set(riders))
    assert set(riders) == expected


def test_teams_have_their_name_of_the_season_and_only_seasons_with_riders(client):
    teams = {t["team"]: t["seasons"] for t in client.get("/api/teams").json()}
    names = {(team, s["season"]): s["name"] for team, seasons in teams.items() for s in seasons}
    assert names["main", 2026] == "NSN Cycling Team"
    assert names["development", 2026] == "NSN Development Team"
    assert names["development", 2024] == "Israel - Premier Tech Academy"
    for team, seasons in teams.items():
        years = [s["season"] for s in seasons]
        assert years == sorted(set(years), reverse=True)
        assert all(_riders(client, team=team, season=year) for year in years)


def test_rider_without_rides_is_returned_and_marked(client, rostered_rider):
    assert _has_rides(client, rostered_rider) == [False]


def test_ride_late_on_the_last_day_counts_and_the_next_day_does_not(client, rollback_conn, rostered_rider):
    _add_workout(rollback_conn, rostered_rider, f"{SEASON}-05-10T23:30:00", 2.0)
    assert _has_rides(client, rostered_rider) == [True]
    assert _has_rides(client, rostered_rider, start_date="2024-05-01", end_date="2024-05-10") == [True]
    assert _has_rides(client, rostered_rider, start_date="2024-05-01", end_date="2024-05-09") == [False]
    assert _has_rides(client, rostered_rider, start_date="2024-05-11", end_date="2024-05-31") == [False]


def test_planned_workout_that_was_never_ridden_is_not_a_ride(client, rollback_conn, rostered_rider):
    _add_workout(rollback_conn, rostered_rider, f"{SEASON}-05-10T09:00:00", None)
    assert _has_rides(client, rostered_rider) == [False]


def test_trainee_who_became_a_rider_is_listed_once(client, rollback_conn, rostered_rider):
    _add_to_roster(rollback_conn, rostered_rider, "trainee")
    assert _has_rides(client, rostered_rider) == [False]


@pytest.mark.parametrize("day", ["0001-01-01", "9999-12-31"])
def test_first_and_last_possible_date_do_not_break_the_query(client, rostered_rider, day):
    assert _has_rides(client, rostered_rider, start_date=day, end_date=day) == [False]


@pytest.mark.parametrize(
    "recorded",
    [
        "INSERT INTO dbo.workouts_powers (workout_id, power_average) VALUES (:id, 200)",
        "INSERT INTO dbo.workout_details (w_id, mil_s_offset, power) VALUES (:id, 0, 200)",
    ],
)
def test_ride_without_a_time_counts_when_it_has_power_or_minute_data(client, rollback_conn, rostered_rider, recorded):
    workout_id = _add_workout(rollback_conn, rostered_rider, f"{SEASON}-05-10T09:00:00", None)
    rollback_conn.execute(text(recorded), {"id": workout_id})
    assert _has_rides(client, rostered_rider) == [True]


def test_rider_stored_twice_is_listed_once_under_the_main_id(client, rollback_conn):
    extra_id, main_id = next(iter(aliases().items()))
    for cyclist_id in (extra_id, main_id):  # the CI database doesn't have these riders
        rollback_conn.execute(
            text(
                """
                IF NOT EXISTS (SELECT 1 FROM dbo.cyclists WHERE cyclist_id = :id)
                BEGIN
                    SET IDENTITY_INSERT dbo.cyclists ON;
                    INSERT INTO dbo.cyclists (cyclist_id, full_name) VALUES (:id, 'Stored Twice');
                    SET IDENTITY_INSERT dbo.cyclists OFF;
                END
                """
            ),
            {"id": cyclist_id},
        )
    _add_to_roster(rollback_conn, extra_id, "rider")
    ids = [r["rider_id"] for r in _riders(client)]
    assert ids.count(main_id) == 1
    assert extra_id not in ids


def test_seasons_before_2015_and_after_this_year_are_not_listed(client, rollback_conn, test_cyclist):
    next_year = date.today().year + 1
    for season in (2014, next_year):
        _add_to_roster(rollback_conn, test_cyclist, "rider", season)
    main = next(t for t in client.get("/api/teams").json() if t["team"] == "main")
    assert not {2014, next_year} & {s["season"] for s in main["seasons"]}
