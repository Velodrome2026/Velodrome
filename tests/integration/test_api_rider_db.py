import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from velodrome.api.app import create_app
from velodrome.db import get_engine

pytestmark = pytest.mark.integration


@pytest.fixture(scope="module")
def api(db_config):
    with get_engine(db_config).connect() as conn:
        if conn.execute(text("SELECT OBJECT_ID(N'dbo.cyclists_teams')")).scalar() is None:
            pytest.skip("database has no Velodrome tables")
    return TestClient(create_app())


def test_profile_and_rides_agree_with_the_riders_list(api):
    season = api.get("/api/seasons").json()[0]["season"]
    roster = api.get("/api/riders", params={"season": season}).json()["riders"]
    rider = next(r for r in roster if r["rides"] > 0)

    profile = api.get(f"/api/riders/{rider['id']}").json()
    assert profile["name"] == rider["name"]
    this = next(s for s in profile["seasons"] if s["season"] == season)
    assert this["relation"] == "with_team" and this["rides"] == rider["rides"]

    rides = api.get(f"/api/riders/{rider['id']}/rides", params={"season": season}).json()
    assert rides["summary"]["rides"] == rider["rides"] == len(rides["rides"])
    assert sum(w["rides"] for w in rides["weeks"]) == rider["rides"]
    starts = [r["start"] for r in rides["rides"]]
    assert starts == sorted(starts, reverse=True)


def test_unknown_rider_is_404(api):
    assert api.get("/api/riders/999999999").status_code == 404


def test_ride_detail_matches_its_row_in_the_rides_list(api):
    season = api.get("/api/seasons").json()[0]["season"]
    roster = api.get("/api/riders", params={"season": season}).json()["riders"]
    rider = next(r for r in roster if r["rides"] > 0)
    rides = api.get(f"/api/riders/{rider['id']}/rides", params={"season": season}).json()["rides"]
    listed = rides[0]
    detail = api.get(f"/api/rides/{listed['id']}").json()
    assert detail["rider_id"] == rider["id"]
    assert detail["summary"]["tss"] == listed["tss"]
    assert detail["summary"]["avg_hr"] == listed["avg_hr"]
    minutes = [p["minute"] for p in detail["points"]]
    assert minutes == sorted(minutes)
    if detail["points"]:
        # The first and last km never carry GPS.
        assert all(p["lat"] is None for p in detail["points"] if p["distance_km"] is not None and p["distance_km"] < 1)
