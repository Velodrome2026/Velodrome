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


def _season_with_rides(api) -> int:
    """The newest season whose roster has ridden: a new season's roster can exist before its rides are imported."""
    for s in api.get("/api/seasons").json():
        roster = api.get("/api/riders", params={"season": s["season"]}).json()["riders"]
        if any(r["rides"] > 0 for r in roster):
            return s["season"]
    pytest.skip("no season with rides")


def test_profile_and_rides_agree_with_the_riders_list(api):
    season = _season_with_rides(api)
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
    season = _season_with_rides(api)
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


def test_power_curve_is_a_falling_curve_with_weights(api):
    season = _season_with_rides(api)
    roster = api.get("/api/riders", params={"season": season}).json()["riders"]
    rider = max(roster, key=lambda r: r["coverage"]["power_curve"] or 0)
    body = api.get(f"/api/riders/{rider['id']}/power-curve", params={"season": season}).json()
    points = body["season"]["points"]
    assert points, "expected a power curve for the rider with the most power data"
    seconds = [p["seconds"] for p in points]
    assert seconds == sorted(seconds)
    # Season bests come from different rides, so they may wiggle a little, but never by much.
    for shorter, longer in zip(points, points[1:]):
        assert longer["watts"] <= shorter["watts"] * 1.1
    assert all(p["wkg"] is None or 1 < p["wkg"] < 30 for p in points)
    for band in body["team"]:
        assert band["p25_wkg"] <= band["p50_wkg"] <= band["p75_wkg"]


def test_training_load_covers_the_season_and_agrees_with_the_rides(api):
    season = _season_with_rides(api)
    roster = api.get("/api/riders", params={"season": season}).json()["riders"]
    rider = next(r for r in roster if r["rides"] > 0)
    load = api.get(f"/api/riders/{rider['id']}/training-load", params={"season": season}).json()
    assert load["days"][0]["date"] == f"{season}-01-01"
    assert load["summary"]["rides"] == rider["rides"]
    assert sum(load["summary"]["zone_days"].values()) == len(load["days"])
    assert all(d["fitness"] >= 0 and d["fatigue"] >= 0 for d in load["days"])


def test_wellness_has_one_row_per_day_within_the_season(api):
    season = _season_with_rides(api)
    roster = api.get("/api/riders", params={"season": season}).json()["riders"]
    rider = max(roster, key=lambda r: r["coverage"]["wellness_days"])
    body = api.get(f"/api/riders/{rider['id']}/wellness", params={"season": season}).json()
    dates = [d["date"] for d in body["days"]]
    assert dates == sorted(set(dates))
    assert all(d.startswith(str(season)) for d in dates)
    assert all(d["resting_hr"] is None or 30 <= d["resting_hr"] <= 90 for d in body["days"])


def test_questionnaire_has_one_row_per_day_on_the_0_to_10_scale(api):
    roster = api.get("/api/riders", params={"season": 2023}).json()["riders"]
    answered = []
    for rider in roster[:8]:
        body = api.get(f"/api/riders/{rider['id']}/questionnaire", params={"season": 2023}).json()
        dates = [d["date"] for d in body["days"]]
        assert dates == sorted(set(dates))
        assert all(d.startswith("2023") for d in dates)
        keys = ("sleep_quality", "rested", "desire_to_train", "freshness", "mood", "training_satisfaction", "calm")
        assert all(d[k] is None or 0 <= d[k] <= 10 for d in body["days"] for k in keys)
        assert all(d["training_satisfaction"] != 0 for d in body["days"])
        assert all(1 <= w["rating"] <= 10 for w in body["coach_weeks"])
        answered.append(body["answered_days"])
    assert max(answered) > 100  # 2023 is the questionnaire's best-covered season


def test_health_episodes_are_within_the_season_and_scored_0_to_10(api):
    roster = api.get("/api/riders", params={"season": 2023}).json()["riders"]
    seen = 0
    for rider in roster[:8]:
        body = api.get(f"/api/riders/{rider['id']}/health", params={"season": 2023}).json()
        for e in body["episodes"]:
            assert e["start"] <= e["end"] and e["start"].startswith("2023")
            assert e["peak"] is None or 0 <= e["peak"] <= 10
            assert e["items"]
        assert sum(c["episodes"] for c in body["counts"].values()) == len(body["episodes"])
        seen += len(body["episodes"])
    assert seen > 0


def test_races_list_detail_and_rider_agree(api):
    body = api.get("/api/races", params={"season": 2023}).json()
    assert body["races"] and body["totals"]["rider_days"] >= sum(r["days"] for r in body["races"])
    race = max(body["races"], key=lambda r: r["days"])
    detail = api.get(f"/api/races/2023/{race['slug']}").json()
    assert {r["date"] for r in detail["results"]} and len({r["date"] for r in detail["results"]}) == race["days"]
    rider = next(r for r in detail["results"] if r["rider_id"])
    mine = api.get(f"/api/riders/{rider['rider_id']}/races", params={"season": 2023}).json()["results"]
    assert any(r["slug"] == race["slug"] and r["date"] == rider["date"] for r in mine)
    assert api.get("/api/races/2023/no-such-race").status_code == 404


def test_compare_agrees_with_the_rider_pages(api):
    roster = api.get("/api/riders", params={"season": 2023}).json()["riders"]
    picked = [r["id"] for r in roster if r["rides"] > 0][:3]
    body = api.get("/api/compare", params={"season": 2023, "riders": ",".join(map(str, picked))}).json()
    assert [r["id"] for r in body["riders"]] == picked
    first = body["riders"][0]
    curve = api.get(f"/api/riders/{picked[0]}/power-curve", params={"season": 2023}).json()
    best_20 = next((p for p in curve["season"]["points"] if p["seconds"] == 1200), None)
    mine_20 = next(p for p in first["power"] if p["seconds"] == 1200)
    if best_20 and mine_20["wkg"]:
        assert mine_20["watts"] <= best_20["watts"]  # best by W/kg can be a lower-watt ride at a lower weight
    points = [p for r in body["riders"] for p in r["power"]]
    assert all(p["percentile"] is None or 0 <= p["percentile"] <= 100 for p in points)
    assert all(p["place"] is None or 1 <= p["place"] <= p["of"] for p in points)
    assert all((p["place"] is None) == (p["percentile"] is None) for p in points)
    assert api.get("/api/compare", params={"season": 2023, "riders": "1"}).status_code == 404


def test_compare_over_a_window_of_the_season(api):
    roster = api.get("/api/riders", params={"season": 2023}).json()["riders"]
    picked = ",".join(str(r["id"]) for r in [r for r in roster if r["rides"] > 0][:3])

    def ask(**window):
        return api.get("/api/compare", params={"season": 2023, "riders": picked, **window})

    season = ask().json()
    assert season["period"] == {"start": "2023-01-01", "end": "2023-12-31"}
    # The whole season asked for as dates is the same answer as no window.
    assert ask(**{"from": "2023-01-01", "to": "2023-12-31"}).json() == season

    march = ask(**{"from": "2023-03-01", "to": "2023-03-31"}).json()
    assert march["period"] == {"start": "2023-03-01", "end": "2023-03-31"}
    assert march["team_riders"] == season["team_riders"]  # the roster is the season's
    for m, s in zip(march["riders"], season["riders"], strict=True):
        assert m["id"] == s["id"]
        for key in ("rides", "race_days", "answered_days"):
            assert m[key] <= s[key]
        for mp, sp in zip(m["power"], s["power"], strict=True):
            if mp["wkg"] is not None:
                assert sp["wkg"] is not None and mp["wkg"] <= sp["wkg"]  # a March best can't beat the season best
                assert "2023-03-01" <= mp["date"] <= "2023-03-31"
        if m["peak_fitness_date"]:
            assert "2023-03-01" <= m["peak_fitness_date"] <= "2023-03-31"
        if m["weight_date"]:  # the latest weigh-in up to 31 March, at most 180 days before 1 March
            assert "2022-09-02" <= m["weight_date"] <= "2023-03-31" and m["weight_kg"] is not None
    for t in march["team"]:
        assert t["riders"] <= next(x["riders"] for x in season["team"] if x["seconds"] == t["seconds"])

    assert ask(**{"from": "2023-03-01", "to": "2024-01-05"}).status_code == 422


def test_data_quality_report(api):
    body = api.get("/api/data-quality").json()
    keys = {s["key"] for s in body["sources"]}
    assert {"rides", "power", "minutes", "wellness", "questionnaire", "race"} <= keys
    rides = next(s for s in body["sources"] if s["key"] == "rides")
    assert rides["last"] and sum(rides["per_season"].values()) > 0
    assert body["double_uploads_total"] == sum(body["double_uploads_per_season"].values())
    assert all(r["rows"] >= 0 for r in body["cleaning"])
    assert body["name_summary"][0]["status"] == "auto"
