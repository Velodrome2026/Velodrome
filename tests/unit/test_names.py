from datetime import date
from pathlib import Path

from velodrome.data import identity
from velodrome.data.match_names import suggest
from velodrome.data.names import Candidate, NameRow, Spelling, match_spelling, name_map, normalise, read_names, tokens, write_names

RIDERS = [
    Candidate(1, "Chris Froome", (2021, 2022, 2023, 2024)),
    Candidate(2, "Mads Wurtz Schmidt", (2020, 2021, 2022, 2023, 2024)),
    Candidate(3, "Carl Fredrik Hagen", (2021, 2022)),
    Candidate(4, "Alvaro Garcia", (2023, 2024)),
    Candidate(5, "Tom Van Asbroeck", (2019, 2020, 2021, 2022, 2023, 2024)),
    Candidate(6, "Pascal Ackermann", (2024,)),
    Candidate(7, "Marco Frigo", (2022, 2023, 2024)),
    Candidate(8, "Luca D'Hollander", (2023,)),
]


def spelled(name, first=date(2023, 1, 1), last=date(2023, 12, 1)):
    return Spelling(name=name, rows=10, tables={"responses"}, first=first, last=last)


def test_normalise_and_tokens():
    assert normalise("  WÜRTZ  SCHMIDT Mads ") == "wurtz schmidt mads"
    assert normalise("Luca D''Hollander") == "luca dhollander"
    assert tokens("FROOME Chris") == tokens("Chris Froome")


def check(name, rider_id, status, **kw):
    m = match_spelling(spelled(name, **kw), RIDERS)
    assert (m.rider.id if m.rider else None, m.status) == (rider_id, status), (name, m)
    return m


def test_same_words_in_any_order_match_automatically():
    check("Chris Froome", 1, "auto")
    check("FROOME Chris", 1, "auto")
    check("Fredrik Hagen Carl", 3, "auto", first=date(2021, 12, 1), last=date(2022, 10, 1))
    check("Luca D''Hollander", 8, "auto")


def test_lab_test_surname_and_initial():
    check("Frigo, M", 7, "auto")
    check("Wurtz Schmidt, M", 2, "auto")


def test_uncertain_shapes_need_review():
    assert check("?lvaro Garc?a", 4, "review").method == "accents lost"
    assert check("Froome", 1, "review").method == "surname only"
    assert check("Tom Van", 5, "review").method == "shortened name"
    assert check("Pascal Ackerman", 6, "review", first=date(2024, 1, 1), last=date(2024, 6, 1)).method.startswith("close spelling")


def test_name_used_outside_the_riders_seasons_needs_review():
    m = check("Pascal Ackermann", 6, "review", first=date(2019, 1, 1), last=date(2020, 1, 1))
    assert "outside this rider's seasons" in m.note


def test_not_riders_and_no_match():
    for name in ("Jumbo-Visma", "Doug (staff)", "Team Lotto Dstny Development"):
        assert match_spelling(spelled(name), RIDERS).status == "not_a_rider"
    assert match_spelling(spelled("Viggo Moore"), RIDERS).status == "no_match"
    # A surname that is only part of a word is not a team name.
    assert match_spelling(spelled("Boraso"), RIDERS).status == "no_match"


def test_suggest_keeps_decisions_and_spots_roster_gaps(tmp_path):
    spellings = [spelled("Froome"), spelled("Domenico Pozzovivo"), spelled("Chris Froome")]
    decided = [NameRow("Froome", 1, "Chris Froome", "confirmed", "surname only", 3, "weights", "", "", "", "checked by Roii")]
    everyone = {tokens("Domenico Pozzovivo"): [(1541, "Domenico Pozzovivo")]}
    rows = {r.name: r for r in suggest(spellings, RIDERS, decided, everyone)}
    assert (rows["Froome"].status, rows["Froome"].note, rows["Froome"].rows) == ("confirmed", "checked by Roii", 10)
    assert (rows["Domenico Pozzovivo"].rider_id, rows["Domenico Pozzovivo"].status, rows["Domenico Pozzovivo"].method) == (1541, "review", "not on our roster")
    assert rows["Chris Froome"].status == "auto"


def test_file_round_trip_and_name_map(tmp_path):
    path = tmp_path / "names.csv"
    write_names(
        [
            NameRow("Chris Froome", 1, "Chris Froome", "auto", "same name", 10, "responses", "2022-01-01", "2024-01-01", "2021–2024", ""),
            NameRow("Froome", 1, "Chris Froome", "review", "surname only", 3, "weights", "", "", "", ""),
            NameRow("Frigo, M", 7, "Marco Frigo", "confirmed", "surname and initial", 1, "weights", "", "", "", ""),
            NameRow("Jumbo-Visma", None, "", "not_a_rider", "team or staff", 1, "race_results", "", "", "", ""),
        ],
        path,
    )
    rows = read_names(path)
    assert [r.name for r in rows] == ["Chris Froome", "Froome", "Frigo, M", "Jumbo-Visma"]
    assert rows[3].rider_id is None
    # Only automatic and confirmed matches are used by the app.
    assert name_map(path) == {"Chris Froome": 1, "Frigo, M": 7}


def test_identity_file_and_roster_sql(tmp_path, monkeypatch):
    path = tmp_path / "ids.csv"
    identity.write_ids([(11618, 22630, "Derek Gee", "same name and birth date")], path)
    assert identity.aliases(path) == {11618: 22630}
    monkeypatch.setattr(identity, "aliases", lambda path=path: {11618: 22630})
    assert identity.canonical(11618) == 22630 and identity.canonical(5) == 5
    assert identity.ids_of(22630) == (22630, 11618)
    sql = identity.team_roster_sql()
    assert "VALUES (11618, 22630)" in sql and "COALESCE(alias.rider_id, ct0.cyclist_id)" in sql


def test_roster_sql_without_aliases(monkeypatch):
    monkeypatch.setattr(identity, "aliases", lambda path=None: {})
    sql = identity.team_roster_sql()
    assert "VALUES" not in sql and "ct0.cyclist_id AS cyclist_id" in sql


def test_shipped_files_are_readable():
    folder = Path(identity.__file__).parent
    assert identity.aliases(folder / "rider_ids.csv")  # the three riders stored twice
    rows = read_names(folder / "rider_names.csv")
    assert rows and all(r.status in {"auto", "confirmed", "review", "not_a_rider", "no_match"} for r in rows)
