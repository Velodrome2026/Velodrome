from datetime import date, datetime

import pytest
from fastapi.testclient import TestClient

from velodrome.api.app import create_app
from velodrome.api.deps import get_connection
from velodrome.api.rider import build_profile, build_rides, relation_for, season_weeks
from velodrome.data.rules import is_race_title


@pytest.mark.parametrize(
    ("title", "race"),
    [
        ("Race", True),
        ("race | Tour of Britain [2.pro]", True),
        ("RACE: GP Larciano", True),
        ("Stage 3", True),
        ("stage 12 - ITT", True),
        ("Prologue", True),
        ("pre race activation", False),
        ("Pre-race openers", False),
        ("race prep", False),
        ("Race simulation", False),
        ("race win intervals", False),
        ("Warm up - race", False),
        ("Endurace with climbs", False),
        (None, False),
    ],
)
def test_race_titles(title, race):
    assert is_race_title(title) is race


def test_relation_for():
    team = {2021, 2022, 2024}
    assert relation_for(2022, team) == "with_team"
    assert relation_for(2019, team) == "before_joining"
    assert relation_for(2025, team) == "after_leaving"
    assert relation_for(2023, team) == "gap"


def spell(season, team_id=2523, start=None, stop=None, status="rider", name="Israel - Premier Tech"):
    return {
        "season": season,
        "team_id": team_id,
        "team_name": name,
        "cyclist_status": status,
        "start_date": start or date(season, 1, 1),
        "stop_date": stop or date(season, 12, 31),
    }


def test_build_profile_lists_team_and_ride_seasons_newest_first():
    rider = {"cyclist_id": 7, "full_name": "Ada  Rider", "nation": "Great Britian", "date_of_birth": date(1995, 3, 1)}
    spells = [
        spell(2023),
        spell(2021, 5034, stop=date(2021, 6, 30), name="Israel Cycling Academy"),
        spell(2021, 2525, start=date(2021, 7, 1), name="Israel Start-Up Nation"),
    ]
    ride_seasons = [{"season": 2019, "rides": 250, "hours": 700.04}, {"season": 2021, "rides": 300, "hours": None}]
    p = build_profile(rider, spells, ride_seasons)
    assert (p.name, p.nation, p.age) == ("Ada Rider", "Great Britain", 28)
    assert (p.first_team_season, p.last_team_season) == (2021, 2023)
    assert [(s.season, s.relation, s.rides) for s in p.seasons] == [
        (2023, "with_team", 0),
        (2021, "with_team", 300),
        (2019, "before_joining", 250),
    ]
    # Team at the end of 2021: the main team (the later spell).
    assert (p.seasons[1].role, p.seasons[1].team_name) == ("main", "Israel Start-Up Nation")
    assert p.seasons[2].role is None and p.seasons[2].hours == 700.0


def test_season_weeks_cover_the_year_from_monday():
    weeks = season_weeks(2024)
    assert weeks[0] == date(2024, 1, 1)  # 1 Jan 2024 is a Monday
    assert weeks[-1] == date(2024, 12, 30)
    assert len(weeks) == 53
    assert season_weeks(2023)[0] == date(2022, 12, 26)  # the week holding 1 Jan 2023


def ride(day, **over):
    base = {
        "workout_id": day.toordinal(),
        "workout_datetime": day,
        "workout_title": "Endurance",
        "hours": 3.0,
        "distance_km": 90.0,
        "elevation_m": 1200.0,
        "tss": 150.0,
        "intensity_factor": 0.68,
        "avg_power": 210.0,
        "normalized_power": 240.0,
        "avg_hr": None,
        "has_power_curve": 1,
        "hr_from_minutes": 0,
    }
    return base | over


def test_build_rides_summary_and_weeks():
    rows = [
        ride(datetime(2024, 1, 2, 9)),
        ride(datetime(2024, 1, 3, 9), workout_title="Stage 1", tss=None, has_power_curve=0, avg_hr=150.0),
        ride(datetime(2024, 1, 10, 9), hours=None, distance_km=None),
    ]
    result = build_rides(2024, "with_team", rows)
    assert [r.start.day for r in result.rides] == [10, 3, 2]  # newest first
    s = result.summary
    assert (s.rides, s.races, s.hours, s.distance_km, s.tss) == (3, 1, 6.0, 180, 300)
    assert (s.power_curve, s.heart_rate) == (round(2 / 3, 4), round(1 / 3, 4))
    assert s.first_ride.day == 2 and s.last_ride.day == 10
    weeks = {w.start: w for w in result.weeks}
    assert (weeks[date(2024, 1, 1)].rides, weeks[date(2024, 1, 1)].hours) == (2, 6.0)
    assert weeks[date(2024, 1, 8)].rides == 1 and weeks[date(2024, 1, 8)].hours == 0
    assert weeks[date(2024, 6, 3)].rides == 0  # empty weeks are kept, as zeros


def test_build_rides_empty_season():
    result = build_rides(2019, "before_joining", [])
    assert result.summary.rides == 0
    assert result.summary.power_curve is None
    assert len(result.weeks) == 53 and all(w.rides == 0 for w in result.weeks)


class FakeResult:
    def __init__(self, rows):
        self.rows = rows

    def mappings(self):
        return self

    def first(self):
        return self.rows[0] if self.rows else None

    def __iter__(self):
        return iter(self.rows)


class FakeConnection:
    """Answers the rider, spells and rides queries in that order of appearance."""

    def __init__(self, rider=None, spells=()):
        self.rider = rider
        self.spells = list(spells)

    def execute(self, statement, params=None):
        sql = str(statement)
        if "FROM dbo.cyclists WHERE" in sql:
            return FakeResult([self.rider] if self.rider else [])
        if "FROM dbo.cyclists_teams" in sql:
            return FakeResult(self.spells)
        return FakeResult([])


def client(conn):
    app = create_app()
    app.dependency_overrides[get_connection] = lambda: conn
    return TestClient(app)


def test_not_our_rider_is_404():
    rider = {"cyclist_id": 1, "full_name": "Someone Else", "nation": None, "date_of_birth": None}
    for conn in (FakeConnection(), FakeConnection(rider=rider, spells=[])):
        assert client(conn).get("/api/riders/1").status_code == 404
        assert client(conn).get("/api/riders/1/rides", params={"season": 2024}).status_code == 404


def test_rides_endpoint_marks_before_joining_and_validates():
    rider = {"cyclist_id": 7, "full_name": "Ada Rider", "nation": "Israel", "date_of_birth": None}
    c = client(FakeConnection(rider=rider, spells=[spell(2023)]))
    body = c.get("/api/riders/7/rides", params={"season": 2019}).json()
    assert body["relation"] == "before_joining" and body["summary"]["rides"] == 0
    assert c.get("/api/riders/7/rides").status_code == 422
    assert c.get("/api/riders/0").status_code == 422
