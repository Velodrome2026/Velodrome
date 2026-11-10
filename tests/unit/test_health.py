from datetime import date

import pytest

from velodrome.api.rider_health import build_health
from velodrome.data.health import NEW_FORM_FROM, display_item, episodes, normalise_item, read_report, severity


@pytest.mark.parametrize(
    ("typed", "key"),
    [
        ("soreThroat", "sore throat"),
        ("Sore Throat", "sore throat"),
        ("shoulderRight", "right shoulder"),
        ("Right Shoulder", "right shoulder"),
        ("lowerBack", "lower back"),
        ("Left Low Back", "left lower back"),
        ("Coughing ", "cough"),
        ("Cough\n", "cough"),
        ("Positive Covid", "covid-19"),
        ("headaches", "headache"),
        ("Right  groin", "right groin"),
    ],
)
def test_items_from_both_form_versions_get_one_name(typed, key):
    assert normalise_item(typed) == key


def test_display_names():
    assert display_item("sore throat") == "Sore throat"
    assert display_item("covid-19") == "Covid-19"


def test_old_form_scores_are_turned_around():
    old, new = date(2022, 7, 1), NEW_FORM_FROM
    assert severity(9, old) == 1  # old form: 9 = nearly recovered
    assert severity(9, new) == 9  # new form: 9 = very bad
    assert severity(20, new) is None
    assert severity(None, new) is None


def rep(kind, day, item="x", score=5, disrupt="", resolved=None):
    return read_report(kind, {"day": day, "item": item, "score": score, "disrupt": disrupt, "resolved": resolved})


def test_reports_of_one_kind_close_together_are_one_episode():
    d = date(2023, 3, 1)
    reports = [
        rep("illness", d, "Fever", 5, "yes"),
        rep("illness", d, "Chills", 7, "no"),
        rep("illness", date(2023, 3, 3), "Fever", 3, "no"),  # 2 days later: same episode
        rep("illness", date(2023, 3, 10), "Cough", 2, "no"),  # a week later: new episode
        rep("injury", d, "kneeRight", 4),
    ]
    eps = episodes(reports)
    illness = [e for e in eps if e.kind == "illness"]
    assert [(e.start, e.end) for e in illness] == [(date(2023, 3, 10), date(2023, 3, 10)), (d, date(2023, 3, 3))]
    first = illness[1]
    assert first.items == ["Chills", "Fever"]  # worst first
    assert first.peak == 7 and first.reports == 2 and first.disrupted is True
    assert illness[0].disrupted is False
    assert next(e for e in eps if e.kind == "injury").items == ["Right knee"]


def test_disruption_unknown_before_the_new_form_and_crash_has_no_score():
    old = date(2022, 5, 1)
    eps = episodes([rep("illness", old, "fever", 8), read_report("crash", {"day": old, "item": "Crash", "score": 4})])
    assert next(e for e in eps if e.kind == "illness").disrupted is None
    assert next(e for e in eps if e.kind == "crash").peak is None


def test_equipment_resolved_when_every_item_ends_resolved():
    d = date(2023, 5, 1)
    open_ = episodes([rep("equipment", d, "Chain", None, "no", "no"), rep("equipment", d, "Gears", None, "no", "yes")])
    done = episodes([rep("equipment", d, "Chain", None, "no", "no"), rep("equipment", date(2023, 5, 2), "Chain", None, "no", "yes")])
    assert open_[0].resolved is False
    assert done[0].resolved is True and done[0].peak is None


def test_build_health_counts_days_and_disruption():
    d = date(2023, 3, 1)
    reports = [rep("illness", d, "Fever", 5, "yes"), rep("illness", d, "Chills", 3, "no"), rep("injury", date(2023, 4, 1), "neck", 2, "yes")]
    h = build_health(2023, "with_team", (["A B"], []), reports, date(2024, 10, 18))
    assert h.counts["illness"].episodes == 1 and h.counts["illness"].days == 1
    assert h.counts["illness"].days_disrupted == 1
    assert h.days_disrupted == 2
    assert [c.kind for c in h.cells] == ["illness", "injury"]
    assert h.cells[0].items == ["Chills", "Fever"] and h.cells[0].severity == 5
