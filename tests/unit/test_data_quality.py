from datetime import date

from velodrome.api import data_quality as dq
from velodrome.data.names import NameRow


def name(n, status, method="", rows=10, rider_name=""):
    return NameRow(
        name=n, rider_id=None, rider_name=rider_name, status=status, method=method, rows=rows, tables="responses weights",
        first_date="2023-01-01", last_date="", rider_team_seasons="", note="",
    )  # fmt: skip


def test_source_takes_first_and_last_day_and_skips_empty_seasons():
    rows = [
        {"season": 2023, "n": 5, "first_day": date(2023, 1, 2), "last_day": date(2023, 12, 1)},
        {"season": 2024, "n": 0, "first_day": None, "last_day": None},
        {"season": None, "n": 3, "first_day": None, "last_day": None},
    ]
    s = dq._source("x", "X", "rows", rows, "n")
    assert s.per_season == {2023: 5}
    assert (s.first, s.last) == (date(2023, 1, 2), date(2023, 12, 1))


def test_names_are_grouped_and_roster_gaps_split_from_review(monkeypatch):
    monkeypatch.setattr(
        dq,
        "read_names",
        lambda: [
            name("Ann One", "auto", "same name", 100),
            name("One", "review", "surname only", 3, "Ann One"),
            name("Pozzovivo", "review", "not on our roster", 50, "Domenico Pozzovivo"),
            name("New Kid", "no_match", "none", 7),
            name("Big Kid", "no_match", "none", 70),
            name("Jumbo-Visma", "not_a_rider", "team or staff", 1),
        ],
    )
    out = dq.names()
    summary = {s.status: (s.names, s.rows) for s in out["name_summary"]}
    assert summary["auto"] == (1, 100) and summary["review"] == (2, 53) and summary["confirmed"] == (0, 0)
    assert [n.name for n in out["names_to_review"]] == ["One"]
    assert [n.name for n in out["roster_gaps"]] == ["Pozzovivo"]
    assert [n.name for n in out["names_unmatched"]] == ["Big Kid", "New Kid"]  # most rows first
    assert out["names_to_review"][0].tables == ["responses", "weights"]
    assert out["names_to_review"][0].last_date is None
