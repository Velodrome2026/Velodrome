"""GET /api/power-filter."""

from datetime import date, datetime

import pytest

from velodrome.api import power_profile
from velodrome.api.contract import SAMPLE_HEADER
from velodrome.data.weight import PROFILES_SQL, WEIGH_INS_SQL

FILTER = {"team": "main", "season": 2026, "duration": "20min", "unit": "W", "percentile": "75", "months": "3"}


class Today(date):
    @classmethod
    def today(cls):
        return date(2026, 12, 24)


class FakeConnection:
    """Answers the roster, weight and ride queries; keeps the values of the roster and ride queries."""

    def __init__(self, roster=(), rides=(), profiles=()):
        self.roster, self.rides, self.profiles, self.params = roster, rides, profiles, {}

    def execute(self, statement, params):
        if statement is WEIGH_INS_SQL:
            self.rows = []
        elif statement is PROFILES_SQL:
            self.rows = self.profiles
        elif "team_ids" in params:
            self.rows = [{"cyclist_id": rider} for rider in self.roster]
            self.params["roster"] = params
        else:
            self.rows = self.rides
            self.params["rides"] = params
        return self

    def mappings(self):
        return self

    def all(self):
        return self.rows

    def __iter__(self):
        return iter(self.rows)


def ride(rider, watts, column="power_20min_w"):
    return {"workout_id": 1, "cyclist_id": rider, "workout_datetime": datetime(2026, 12, 1, 9), column: watts}


@pytest.fixture
def ask(make_coach_client, monkeypatch):
    monkeypatch.setattr(power_profile, "date", Today)

    def get(conn, **over):
        response = make_coach_client(lambda: conn).get("/api/power-filter", params=FILTER | over)
        assert response.status_code == 200, response.text
        assert SAMPLE_HEADER not in response.headers
        return response.json()

    return get


def test_a_rider_matches_when_one_ride_is_above_the_level_not_equal_to_it(ask):
    rides = [ride(1, 300), ride(1, 426), ride(2, 425), ride(3, None), ride(4, 500)]
    assert ask(FakeConnection([1, 2, 3, 4, 5], rides)) == {
        "start_date": "2026-09-24", "end_date": "2026-12-24", "threshold": 425, "rider_ids": [1, 4],
    }


def test_w_per_kg_uses_the_riders_weight_and_leaves_out_a_rider_without_one(ask):
    rides = [ride(1, 400), ride(2, 400), ride(3, 400)]
    profiles = [{"cyclist_id": 1, "kg": 60.0}, {"cyclist_id": 2, "kg": 80.0}]
    answer = ask(FakeConnection([1, 2, 3], rides, profiles), unit="W/kg", percentile="10")
    assert (answer["threshold"], answer["rider_ids"]) == (5.47, [1])


@pytest.mark.parametrize(("months", "start"), [("3", 9), ("6", 6), ("12", 12)])
def test_the_whole_roster_is_asked_for_the_months_before_today_with_both_end_days(ask, months, start):
    conn = FakeConnection([1, 2])
    answer = ask(conn, months=months, team="development")
    first = date(2025 if months == "12" else 2026, start, 24)
    assert (answer["start_date"], answer["end_date"]) == (str(first), "2026-12-24")
    assert conn.params["roster"] == {"season": 2026, "team_ids": (5034, 8003, 8002)}
    assert conn.params["rides"] == {
        "rider_ids": [1, 2], "start": datetime(first.year, first.month, 24), "end": datetime(2026, 12, 25)
    }


@pytest.mark.parametrize(("months", "first"), [
    ("3", date(2024, 9, 30)), ("6", date(2024, 6, 30)), ("12", date(2023, 12, 31)),
])
def test_a_past_season_counts_the_months_back_from_its_31_december(ask, months, first):
    conn = FakeConnection([1])
    answer = ask(conn, months=months, season=2024)
    assert (answer["start_date"], answer["end_date"]) == (str(first), "2024-12-31")
    assert conn.params["roster"]["season"] == 2024
    assert conn.params["rides"] == {
        "rider_ids": [1], "start": datetime(first.year, first.month, first.day), "end": datetime(2025, 1, 1)
    }


def test_nobody_above_the_level_is_an_empty_list_that_still_has_the_period(ask):
    answer = ask(FakeConnection())
    assert answer["rider_ids"] == []
    assert answer["start_date"] == "2026-09-24"


@pytest.mark.parametrize("over", [{"duration": "12min"}, {"percentile": "60"}, {"months": "4"}, {"unit": "kg"}])
def test_a_choice_that_has_no_benchmark_is_refused(make_coach_client, over):
    response = make_coach_client(FakeConnection).get("/api/power-filter", params=FILTER | over)
    assert response.status_code == 422
