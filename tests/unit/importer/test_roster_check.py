"""roster-check: TP coach athletes vs public rosters (synthetic names only)."""

import csv

from velodrome.importer import roster_check as rc

ROSTERS = {
    ("main", 2026): ("Fakerson", "Van Testen", "Q. Smith"),
    ("dev", 2024): ("Fakerson", "Dôe", "Absent"),
}


def athletes():
    return rc.parse_athletes([
        {"Id": 101, "FirstName": "Ann", "LastName": "Fakerson"},
        {"Id": 102, "FirstName": "Bo", "LastName": "van Testen"},
        {"Id": 103, "FirstName": "Quinn", "LastName": "Smith"},
        {"Id": 104, "FirstName": "Pat", "LastName": "Smith"},  # wrong initial
        {"Id": 105, "FirstName": "Jo", "LastName": "Doe"},  # accent lost in TP
        {"Id": 106, "FirstName": "Example", "LastName": "Client 3"},
        {"Id": 107, "FirstName": "Staff", "LastName": "Member"},
        {"name": "no id"},
    ])  # fmt: skip


def test_parse_athletes_accepts_a_wrapped_list():
    assert rc.parse_athletes({"Athletes": [{"id": 5, "Name": "Solo Rider"}]}) == [rc.Athlete(5, "", "Solo Rider")]
    assert len(athletes()) == 7


def test_surname_and_initial_matching():
    names = rc.roster_names(ROSTERS)
    smith = next(n for n in names if n.entry == "Q. Smith")
    a = {x.tp_id: x for x in athletes()}
    assert smith.matches(a[103]) and not smith.matches(a[104])
    assert next(n for n in names if n.entry == "Van Testen").matches(a[102])
    assert next(n for n in names if n.entry == "Dôe").matches(a[105])


def test_check_suggestions_and_missing():
    linked = {101: (11, "Ann Fakerson")}
    by_name = {
        rc.name_key("Bo Van Testen"): [(21, "Bo Van Testen")],
        rc.name_key("Quinn Smith"): [(31, "Quinn Smith"), (32, "Quinn Smith")],
    }
    result = rc.check(athletes(), linked, by_name, rc.roster_names(ROSTERS))
    rows = {r.athlete.tp_id: r for r in result.rows}
    assert rows[101].suggestion == "import" and rows[101].note == "already linked by tp_id"
    assert [r.label for r in rows[101].rosters] == ["main 2026", "dev 2024"]
    assert rows[102].note == "set tp_id on the matched cyclist"
    assert rows[103].suggestion == "check"
    assert rows[105].suggestion == "import" and rows[105].note == "new rider: add to cyclists"
    assert rows[104].suggestion == rows[106].suggestion == rows[107].suggestion == "skip"
    assert rows[106].note == "test account"
    assert [n.entry for n in result.missing] == ["Absent"]
    assert any("dev 2024: Absent" in line for line in rc.summary(result))


def test_write_csv(tmp_path):
    result = rc.check(athletes(), {}, {}, rc.roster_names(ROSTERS))
    path = tmp_path / "out" / "check.csv"
    rc.write_csv(result, path)
    with path.open(encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    assert rows[0]["suggestion"] == "import"
    assert {r["tp_id"] for r in rows if r["public_rosters"] == "dev 2024; main 2026"} == {"101"}
