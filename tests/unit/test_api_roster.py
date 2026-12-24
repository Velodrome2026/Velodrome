from datetime import datetime

import pytest

from velodrome.api.contract import SAMPLE_HEADER
from velodrome.api.roster import NAMES_SQL, RIDERS_SQL, SEASONS_SQL, build_riders, build_short_names, build_teams
from velodrome.teams import DEVELOPMENT_TEAM_IDS, MAIN_TEAM_IDS

NAMES = [
    {"team_id": 8001, "team_name": "NSN Cycling Team", "first_season": 2026},
    {"team_id": 2523, "team_name": "Israel - Premier Tech", "first_season": 2022},
    {"team_id": 2525, "team_name": "Israel Start-Up Nation", "first_season": 2020},
    {"team_id": 8002, "team_name": "NSN Development Team", "first_season": 2026},
]
ROSTER = {"team": "main", "season": 2024, "start_date": "2024-01-01", "end_date": "2024-12-31"}


def season_row(team_id, season):
    return {"team_id": team_id, "season": season}


def rider_row(**over):
    return {"cyclist_id": 1, "full_name": "Test Rider", "has_rides": 1} | over


class FakeConnection:
    """Answers the roster queries, and keeps the values of the riders query."""

    def __init__(self, riders=()):
        self.answers = {NAMES_SQL: NAMES, SEASONS_SQL: [season_row(2523, 2024)], RIDERS_SQL: list(riders)}
        self.params = None

    def execute(self, statement, params=None):
        if statement is RIDERS_SQL:
            self.params = params
        self.rows = self.answers[statement]
        return self

    def mappings(self):
        return self

    def all(self):
        return self.rows


@pytest.fixture
def get(make_coach_client):
    return lambda conn, path, **params: make_coach_client(lambda: conn).get(path, params=params)


# --- teams


def test_each_season_has_the_name_of_that_season():
    main, _ = build_teams(NAMES, [season_row(2525, 2021), season_row(2523, 2024), season_row(8001, 2026)])
    assert [(s.season, s.name) for s in main.seasons] == [
        (2026, "NSN Cycling Team"), (2024, "Israel - Premier Tech"), (2021, "Israel Start-Up Nation"),
    ]  # fmt: skip


def test_season_on_the_old_team_id_has_the_new_name_and_is_listed_once():
    main, _ = build_teams(NAMES, [season_row(2523, 2026), season_row(8001, 2026)])
    assert [(s.season, s.name) for s in main.seasons] == [(2026, "NSN Cycling Team")]


def test_team_without_a_roster_has_no_seasons():
    teams = build_teams(NAMES, [season_row(8001, 2026)])
    assert [(t.team, len(t.seasons)) for t in teams] == [("main", 1), ("development", 0)]


def test_teams_endpoint_returns_real_data(get):
    response = get(FakeConnection(), "/api/teams")
    assert response.json() == [
        {"team": "main", "seasons": [{"season": 2024, "name": "Israel - Premier Tech"}]},
        {"team": "development", "seasons": []},
    ]
    assert SAMPLE_HEADER not in response.headers


# --- riders


def test_riders_without_rides_are_kept_and_marked():
    riders = build_riders([rider_row(cyclist_id=1), rider_row(cyclist_id=2, has_rides=0)])
    assert [(r.rider_id, r.has_rides) for r in riders] == [(1, True), (2, False)]


def test_riders_are_sorted_by_cleaned_name():
    riders = build_riders([rider_row(full_name=name) for name in ("b  Rider ", "C Rider", "A Rider", None)])
    assert [r.name for r in riders] == ["A Rider", "b Rider", "C Rider", "Unknown rider"]


@pytest.mark.parametrize(
    ("names", "short_names"),
    [
        (["Alexey Lutsenko", "Corbin Strong"], ["Alexey.L", "Corbin.S"]),
        (["Hugo Houle", "Hugo Hofstetter", "Hugo Page"], ["Hugo.Hou", "Hugo.Hof", "Hugo.P"]),
        (["Tom Van Asbroeck"], ["Tom.V"]),
        (["Madonna"], ["Madonna"]),
        (["Same Name", "Same Name"], ["Same.Name", "Same.Name"]),
    ],
)
def test_short_names_stay_short_but_differ_within_a_roster(names, short_names):
    assert build_short_names(names) == short_names


def test_riders_endpoint_returns_real_data_and_includes_the_last_day(get):
    conn = FakeConnection([rider_row()])
    response = get(conn, "/api/riders", **ROSTER | {"start_date": "2023-12-01", "end_date": "2024-02-29"})
    assert response.json() == [{"rider_id": 1, "name": "Test Rider", "short_name": "Test.R", "has_rides": True}]
    assert SAMPLE_HEADER not in response.headers
    assert (conn.params["start"], conn.params["end"]) == (datetime(2023, 12, 1), datetime(2024, 3, 1))


@pytest.mark.parametrize(("team", "ids"), [("main", MAIN_TEAM_IDS), ("development", DEVELOPMENT_TEAM_IDS)])
def test_team_reads_all_its_ids(get, team, ids):
    conn = FakeConnection()
    get(conn, "/api/riders", **ROSTER | {"team": team})
    assert conn.params["team_ids"] == ids


def test_season_without_a_roster_is_an_empty_list(get):
    response = get(FakeConnection(), "/api/riders", **ROSTER)
    assert (response.status_code, response.json()) == (200, [])


@pytest.mark.parametrize("wrong", [{"team": "other"}, {"season": 2014}, {"start_date": "2025-01-01"}])
def test_wrong_input_is_refused_before_the_database_is_read(get, wrong):
    conn = FakeConnection()
    assert get(conn, "/api/riders", **ROSTER | wrong).status_code == 422
    assert conn.params is None
