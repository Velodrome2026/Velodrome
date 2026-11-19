from datetime import date, datetime

import pytest
from fastapi.testclient import TestClient

from velodrome.api.app import create_app
from velodrome.api.deps import get_connection
from velodrome.api.riders import build_riders
from velodrome.data.rules import clean_rides_cte
from velodrome.teams import ALL_TEAM_IDS, team_name_sql, team_role, sql_id_list


def row(**overrides):
    base = {
        "cyclist_id": 1,
        "full_name": "Ada  Rider ",
        "nation": "Israel",
        "date_of_birth": date(1998, 5, 1),
        "team_id": 2523,
        "team_name": "Israel - Premier Tech",
        "cyclist_status": "rider",
        "start_date": date(2024, 1, 1),
        "stop_date": date(2024, 12, 31),
        "rides": 200,
        "hours": 600.456,
        "tss": 21000.4,
        "last_ride": datetime(2024, 12, 30, 9, 0),
        "with_power_curve": 150,
        "with_heart_rate": 0,
        "wellness_days": 120,
    }
    return base | overrides


def test_rider_fields_and_shares():
    r = build_riders(2024, [row()]).riders[0]
    assert r.name == "Ada Rider"  # extra spaces removed
    assert r.age == 26
    assert r.role == "main"
    assert r.hours == 600.46
    assert r.tss == 21000
    assert r.coverage.power_curve == 0.75
    assert r.coverage.heart_rate == 0.0
    assert r.coverage.wellness_days == 120


def test_rider_who_moved_team_mid_season_is_one_rider_on_the_later_team():
    rows = [
        row(team_id=2525, team_name="Israel Start-Up Nation", start_date=date(2021, 7, 1), stop_date=date(2021, 12, 31)),
        row(team_id=5034, team_name="Israel Cycling Academy", start_date=date(2021, 1, 1), stop_date=date(2021, 6, 30)),
    ]
    result = build_riders(2021, rows)
    assert len(result.riders) == 1
    rider = result.riders[0]
    assert rider.role == "main"
    assert [t.role for t in rider.teams] == ["development", "main"]
    # Ride figures are per rider: counted once, not once per team row.
    assert result.summary.rides == 200


def test_rider_without_rides_has_no_coverage_share():
    r = build_riders(2024, [row(rides=0, hours=None, tss=None, last_ride=None, with_power_curve=0)]).riders[0]
    assert r.coverage.power_curve is None
    assert r.coverage.heart_rate is None
    assert r.hours is None


def test_nation_spelling_fixed():
    assert build_riders(2024, [row(nation="Great Britian")]).riders[0].nation == "Great Britain"


def test_missing_birth_date_and_nation():
    r = build_riders(2024, [row(date_of_birth=None, nation="  ")]).riders[0]
    assert r.age is None
    assert r.nation is None


def test_summary_totals_and_sorting():
    rows = [
        row(cyclist_id=2, full_name="Zed Rider", rides=100, hours=300.0, with_power_curve=100, last_ride=datetime(2024, 11, 1)),
        row(cyclist_id=1, full_name="Ada Rider", rides=300, hours=900.0, with_power_curve=0),
        row(cyclist_id=3, full_name="Bo Rider", rides=0, hours=None, tss=None, last_ride=None, with_power_curve=0),
    ]
    result = build_riders(2024, rows)
    assert [r.name for r in result.riders] == ["Ada Rider", "Bo Rider", "Zed Rider"]
    s = result.summary
    assert (s.riders, s.riders_with_rides, s.rides, s.hours) == (3, 2, 400, 1200.0)
    assert s.power_curve == 0.25
    assert s.last_ride == datetime(2024, 12, 30, 9, 0)


def test_team_roles():
    assert team_role(2523) == "main"
    assert team_role(5034) == "development"
    with pytest.raises(ValueError):
        team_role(1)
    assert sql_id_list(ALL_TEAM_IDS).split(", ")[0] == "2523"


def test_team_names_the_team_no_longer_uses_are_replaced_in_the_sql():
    sql = team_name_sql("t")
    assert sql.startswith("CASE t.team_id ") and sql.endswith(" ELSE t.team_name END")
    assert "WHEN 2523 THEN N'NSN Cycling Team'" in sql
    assert "WHEN 8003 THEN N'NSN Development Team'" in sql
    assert "Premier Tech" not in sql


def test_clean_rides_rules_are_in_the_sql():
    sql = clean_rides_cte("w.cyclist_id = :id")
    assert "PARTITION BY w.workout_tp_id" in sql  # duplicates counted once
    assert "w.total_time <= 12" in sql
    assert "w.tss_actual <= 1000" in sql
    assert "w.distance / 1000.0" in sql
    assert "WHERE (w.cyclist_id = :id)" in sql
    # Planned workouts that were never ridden don't count: a ride needs time, power or minute data.
    assert "w.total_time > 0" in sql and "pw.power_average > 0" in sql and "dd.w_id = w.workout_id" in sql


class FakeRows:
    def __init__(self, rows):
        self.rows = rows

    def mappings(self):
        return self.rows


class FakeConnection:
    def __init__(self, rows):
        self.rows = rows

    def execute(self, statement, params=None):
        return FakeRows(self.rows)


def client(rows):
    app = create_app()
    app.dependency_overrides[get_connection] = lambda: FakeConnection(rows)
    return TestClient(app)


def test_riders_endpoint_404_when_no_roster():
    response = client([]).get("/api/riders", params={"season": 2001})
    assert response.status_code == 404
    assert response.json() == {"detail": "No team roster for 2001."}


def test_riders_endpoint_validates_season():
    assert client([]).get("/api/riders", params={"season": "x"}).status_code == 422
    assert client([]).get("/api/riders").status_code == 422


def test_riders_endpoint_does_not_send_birth_dates():
    body = client([row()]).get("/api/riders", params={"season": 2024}).json()
    rider = body["riders"][0]
    assert "date_of_birth" not in rider and rider["age"] == 26
