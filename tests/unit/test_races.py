from datetime import date

import pytest

from velodrome.api.races import Result, build_race_list, summarise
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


def test_placed_rider_with_gap_zero_finished_on_the_same_time():
    assert clean_result(row(rank=12, gap=0))["gap_s"] == 0
    assert clean_result(row(rank=0, gap=0))["gap_s"] is None
