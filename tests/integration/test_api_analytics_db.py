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


def seasons_with_rides(client, *, both_teams=False):
    """Roster seasons whose riders rode, newest first; with both_teams, only seasons with a development team."""
    out = []
    for s in client.get("/api/seasons").json():
        if both_teams and not s["development_riders"]:
            continue
        if client.get("/api/riders", params={"season": s["season"]}).json()["summary"]["rides"]:
            out.append(s["season"])
    return out


def test_weekly_training_adds_up_to_the_riders_page(velodrome_data):
    seasons = seasons_with_rides(velodrome_data)
    if not seasons:
        pytest.skip("no season with rides")
    for season in seasons[:3]:
        summary = velodrome_data.get("/api/riders", params={"season": season}).json()["summary"]
        body = velodrome_data.get("/api/analytics/weekly-training", params={"season": season}).json()
        assert body["riders"] == summary["riders"], season
        assert sum(w["rides"] for w in body["weeks"]) == summary["rides"], season
        # Weeks are rounded to 0.1 h each, so the season total can drift by up to 0.05 h per week.
        assert sum(w["hours"] for w in body["weeks"]) == pytest.approx(summary["hours"], abs=3), season
        assert all(w["riders"] <= body["riders"] for w in body["weeks"]), season


def test_the_two_teams_add_up_to_both(velodrome_data):
    seasons = seasons_with_rides(velodrome_data, both_teams=True)
    if not seasons:
        pytest.skip("no season with rides and a development team")
    for season in seasons[:3]:
        get = lambda **p: velodrome_data.get("/api/analytics/weekly-training", params={"season": season, **p}).json()  # noqa: E731
        both, main, development = get(), get(team="main"), get(team="development")
        assert main["riders"] + development["riders"] == both["riders"], season
        assert main["riders"] and development["riders"], season
        for b, m, d in zip(both["weeks"], main["weeks"], development["weeks"], strict=True):
            assert m["rides"] + d["rides"] == b["rides"], (season, b["start"])
            assert m["riders"] + d["riders"] == b["riders"], (season, b["start"])


def test_weeks_stop_at_the_last_day_with_data(velodrome_data):
    body = velodrome_data.get("/api/analytics/weekly-training", params={"season": velodrome_data.get("/api/seasons").json()[0]["season"]}).json()
    assert body["data_ends"] is not None
    assert all(w["start"] <= body["data_ends"] for w in body["weeks"])


def test_races_for_one_team_are_part_of_the_seasons_races(velodrome_data):
    rosters = {s["season"]: s for s in velodrome_data.get("/api/seasons").json()}
    form = velodrome_data.get("/api/races").json()["seasons"]
    seasons = [s for s in form if s in rosters and rosters[s]["development_riders"]]
    if not seasons:
        pytest.skip("no race-form season with a development team")
    for season in seasons[:3]:
        get = lambda **p: velodrome_data.get("/api/races", params={"season": season, **p}).json()["totals"]  # noqa: E731
        everyone, main, development = get(), get(team="main"), get(team="development")
        assert everyone["without_team_rows"] == 0, season
        assert main["without_team_rows"] == development["without_team_rows"], season
        # Every result is on the main team, on the development team, or has no team.
        assert main["rider_days"] + development["rider_days"] + main["without_team_rows"] == everyone["rider_days"], season
        assert main["uci_points"] + development["uci_points"] <= everyone["uci_points"], season
