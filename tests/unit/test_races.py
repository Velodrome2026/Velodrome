from datetime import date

import pytest

from fastapi.testclient import TestClient

from velodrome.api.app import create_app
from velodrome.api.deps import get_connection
from velodrome.api.races import Result, build_race_list, of_team, summarise
from velodrome.data.races import clean_result, ds_score, parse_race, slug


@pytest.mark.parametrize(
    ("name", "parsed"),
    [
        ("Tour de France | Stage 12", ("Tour de France", "Stage 12", 12)),
        ("Paris-Nice | Stage 2 (ITT)", ("Paris-Nice", "Stage 2 (ITT)", 2)),
        ("Tour de Romandie | Prologue", ("Tour de Romandie", "Prologue", 0)),
        ("Giro | Stage 21 (IT", ("Giro", "Stage 21 (IT)", 21)),
        ("Amstel Gold Race", ("Amstel Gold Race", None, None)),
        ("Giro Ciclistico della Valle d&#039;Aosta | Stage 1", ("Giro Ciclistico della Valle d'Aosta", "Stage 1", 1)),
    ],
)
def test_parse_race(name, parsed):
    assert parse_race(name) == parsed


def test_slug():
    assert slug("Giro d'Italia") == "giro-d-italia"
    assert slug("Crit?rium du Dauphin?") == "critrium-du-dauphin"


def row(**over):
    base = {
        "day": date(2023, 7, 1), "race": "Tour de France | Stage 1", "class_": "2.UWT", "rider": " Derek Gee ",
        "status": "F", "rank": 5, "gap": 12, "uci_points": 10, "gc_rank": 5, "gc_gap": 12, "gc_uci_points": 0,
        "ds_fitness": 4, "ds_race_iq": 5, "ds_health": 0, "ds_attitude": 0, "ds_expectations": "Met",
        "rider_fitness": 0, "rider_performance": 0, "rider_plan_execution": 0,
        "mass": 72.0, "duration": 15000, "distance": 182.0, "gain": 3000, "temp_avg": 25.0,
        "KJ": 4000, "power_average": 250, "power_normalized": 300, "IF_": 0.85, "TSS": 280,
        "_5S": 900, "_5S_KG": 0, "_20M": 0, "_20M_KG": 0,
    }  # fmt: skip
    base.update(over)
    return base


def test_clean_result_reads_zero_as_not_filled():
    r = clean_result(row())
    assert r["race"] == "Tour de France" and r["stage"] == "Stage 1" and r["name"] == "Derek Gee"
    assert r["ds_health"] is None and r["self_fitness"] is None
    assert ds_score(r) == 4.5
    assert r["best"] == [{"seconds": 5, "watts": 900, "wkg": 12.5}]  # W/kg from the race weight


def test_no_placing_unless_finished_and_impossible_values_dropped():
    r = clean_result(row(status="DNF", rank=0, distance=527.9, power_average=1712))
    assert r["rank"] is None and r["gap_s"] is None
    assert r["distance_km"] is None and r["avg_power"] is None


def result(**over):
    r = clean_result(row(**over))
    name = r.pop("name")
    return Result(**r, rider_id=over.get("rid", 1), rider_name=name, ds_score=ds_score(r), self_score=None)


def test_summary_and_season_totals():
    rs = [
        result(rank=3, uci_points=20),
        result(rank=1, day=date(2023, 7, 2), race="Tour de France | Stage 2", rider="Other", rid=2, ds_expectations="Above"),
        result(race="Amstel Gold Race", day=date(2023, 4, 16), rank=40, gc_uci_points=0),
    ]
    tdf = summarise("tour-de-france", [r for r in rs if r.slug == "tour-de-france"])
    assert tdf.best.rank == 1 and tdf.best.stage == "Stage 2"
    assert (tdf.wins, tdf.podiums, tdf.days, tdf.riders, tdf.stage_race) == (1, 2, 2, 2, True)
    assert tdf.expectations == {"Below": 0, "Met": 1, "Above": 1}
    season = build_race_list(2023, [2023], date(2025, 2, 9), rs)
    assert [r.slug for r in season.races] == ["tour-de-france", "amstel-gold-race"]
    assert season.totals.race_days == 3 and season.totals.rider_days == 3 and season.totals.wins == 1


def test_team_filter_keeps_results_of_riders_on_that_team_only():
    rs = [
        result(rank=1, uci_points=100),
        result(rider="Dev Rider", rid=2, rank=8, uci_points=5),
        result(rider="Guest Rider", rid=3),  # matched to a rider who is not on the roster that season
    ]
    unmatched = result(rider="Typed Wrong")
    unmatched.rider_id = None
    roles = {1: "main", 2: "development"}
    assert [r.rider_id for r in of_team([*rs, unmatched], roles, "main")] == [1]
    assert [r.rider_id for r in of_team([*rs, unmatched], roles, "development")] == [2]


class Rows(list):
    def mappings(self):
        return self

    def scalar(self):
        return self[0]


class FakeConnection:
    """Answers each query of GET /api/races with rows shaped like the real ones."""

    def execute(self, statement, params=None):
        sql = str(statement)
        if "GROUP BY YEAR(date_)" in sql:
            return Rows([(2023, 500)])
        if "MAX(date_)" in sql:
            return Rows([date(2025, 2, 9)])
        if "gs_race_results" in sql:
            return Rows(
                [
                    row(rider="Main Rider", rank=1, uci_points=100),
                    row(rider="Dev Rider", rank=8, uci_points=5),
                    row(rider="Guest Rider", rank=20, uci_points=1),  # a rider, but not on the 2023 roster
                    row(rider="Typed Wrong", rank=30, uci_points=0),  # not matched to a rider
                ]
            )
        if "cyclists_teams" in sql:
            spell = {"start_date": date(2023, 1, 1), "stop_date": date(2023, 12, 31)}
            return Rows([{"cyclist_id": 1, "team_id": 2523} | spell, {"cyclist_id": 2, "team_id": 5034} | spell])
        return Rows([(1, "Main Rider"), (2, "Dev Rider"), (3, "Guest Rider")])  # NAMES_SQL


@pytest.fixture
def races_client(monkeypatch):
    monkeypatch.setattr("velodrome.api.races.name_map", lambda: {"Main Rider": 1, "Dev Rider": 2, "Guest Rider": 3})
    monkeypatch.setattr("velodrome.api.races.read_names", lambda: [])
    monkeypatch.setattr("velodrome.api.races.canonical", lambda rider_id: rider_id)
    app = create_app()
    app.dependency_overrides[get_connection] = FakeConnection
    return TestClient(app)


def test_races_endpoint_without_a_team_counts_every_result(races_client):
    totals = races_client.get("/api/races", params={"season": 2023}).json()["totals"]
    assert (totals["rider_days"], totals["uci_points"], totals["wins"]) == (4, 106, 1)
    assert (totals["unmatched_rows"], totals["without_team_rows"]) == (1, 0)


def test_races_endpoint_for_one_team_leaves_out_and_counts_results_without_a_team(races_client):
    main = races_client.get("/api/races", params={"season": 2023, "team": "main"}).json()["totals"]
    assert (main["rider_days"], main["uci_points"], main["wins"]) == (1, 100, 1)
    # The unmatched name and the rider who is not on the roster: neither has a team.
    assert (main["unmatched_rows"], main["without_team_rows"]) == (0, 2)
    development = races_client.get("/api/races", params={"season": 2023, "team": "development"}).json()["totals"]
    assert (development["rider_days"], development["uci_points"], development["without_team_rows"]) == (1, 5, 2)


def test_races_endpoint_rejects_an_unknown_team():
    app = create_app()
    app.dependency_overrides[get_connection] = lambda: None  # rejected before any query
    assert TestClient(app).get("/api/races", params={"season": 2023, "team": "women"}).status_code == 422


def test_placed_rider_with_gap_zero_finished_on_the_same_time():
    assert clean_result(row(rank=12, gap=0))["gap_s"] == 0
    assert clean_result(row(rank=0, gap=0))["gap_s"] is None
