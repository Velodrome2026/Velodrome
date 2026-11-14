import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from velodrome.api.app import create_app
from velodrome.db import get_engine

pytestmark = pytest.mark.integration


@pytest.fixture(scope="module")
def velodrome_data(db_config):
    """Skip unless the database holds the Velodrome tables (the CI database is empty)."""
    with get_engine(db_config).connect() as conn:
        has_roster = conn.execute(text("SELECT OBJECT_ID(N'dbo.cyclists_teams')")).scalar() is not None
    if not has_roster:
        pytest.skip("database has no Velodrome tables")
    return TestClient(create_app())


def test_seasons_newest_first(velodrome_data):
    seasons = velodrome_data.get("/api/seasons").json()
    assert seasons, "expected at least one season with a roster"
    years = [s["season"] for s in seasons]
    assert years == sorted(years, reverse=True)
    assert all(s["riders"] > 0 for s in seasons)


def test_riders_counts_match_the_database(velodrome_data, db_config):
    season = velodrome_data.get("/api/seasons").json()[0]["season"]
    body = velodrome_data.get("/api/riders", params={"season": season}).json()
    with get_engine(db_config).connect() as conn:
        expected = conn.execute(
            text(
                """
                WITH ro AS (SELECT DISTINCT cyclist_id FROM dbo.cyclists_teams
                            WHERE season = :s AND team_id IN (2523, 2525, 2528, 2530, 5034))
                SELECT COUNT(DISTINCT w.workout_tp_id) FROM dbo.workouts AS w
                JOIN ro ON ro.cyclist_id = w.cyclist_id
                WHERE w.workout_datetime >= DATEFROMPARTS(:s, 1, 1) AND w.workout_datetime < DATEFROMPARTS(:s + 1, 1, 1)
                  -- rides that happened: a time, power or minute data (not a plan that was never ridden)
                  AND (w.total_time > 0
                       OR EXISTS (SELECT 1 FROM dbo.workouts_powers p WHERE p.workout_id = w.workout_id AND p.power_average > 0)
                       OR EXISTS (SELECT 1 FROM dbo.workout_details d WHERE d.w_id = w.workout_id))
                """
            ),
            {"s": season},
        ).scalar()
    assert body["summary"]["rides"] == expected
    assert body["summary"]["riders"] == len(body["riders"])
    for rider in body["riders"]:
        for share in (rider["coverage"]["power_curve"], rider["coverage"]["heart_rate"]):
            assert share is None or 0 <= share <= 1


def test_riders_appear_once_per_season_even_when_stored_twice(velodrome_data):
    for season in (2022, 2023, 2024):
        names = [r["name"] for r in velodrome_data.get("/api/riders", params={"season": season}).json()["riders"]]
        assert len(names) == len(set(names)), season
