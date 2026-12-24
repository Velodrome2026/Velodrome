from datetime import date, datetime

import pytest

from velodrome.api.contract import SAMPLE_HEADER
from velodrome.data.weight import PROFILES_SQL, WEIGH_INS_SQL

BODY = {
    "rider_ids": [2, 1],
    "start_date": "2026-12-30",
    "end_date": "2027-01-12",
    "granularity": "week",
    "series": [{"metric": "tss", "day_summary": "sum"}, {"metric": "distance_km", "day_summary": "max"}],
}


def ride(rider, day, tss=None, km=None):
    return {"workout_id": 1, "cyclist_id": rider, "workout_datetime": datetime(2027, 1, day, 9), "tss": tss,
            "distance_km": km}


class FakeConnection:
    """Answers the weight queries, and returns the same rides for any other; keeps the query's values."""

    def __init__(self, *rides, weigh_ins=(), profiles=()):
        self.answers = {WEIGH_INS_SQL: weigh_ins, PROFILES_SQL: profiles}
        self.rides, self.params = rides, None

    def execute(self, statement, params):
        self.params = params
        self.rows = self.answers.get(statement, self.rides)
        return self

    def mappings(self):
        return self

    def all(self):
        return self.rows

    def __iter__(self):
        return iter(self.rows)


def post(make_coach_client, conn, **over):
    response = make_coach_client(lambda: conn).post("/api/summary", json=BODY | over)
    assert response.status_code == 200, response.text
    return response


def test_results_follow_the_order_of_the_request_with_one_value_per_period(make_coach_client):
    conn = FakeConnection(ride(1, 5, 50.0, 80.0), ride(1, 6, 70.0, 90.0), ride(2, 11, 10.0))
    response = post(make_coach_client, conn)
    body = response.json()
    assert body["periods"] == ["2026-12-28", "2027-01-04", "2027-01-11"]
    assert [(r["rider_id"], r["series"], r["values"]) for r in body["results"]] == [
        (2, 0, [None, None, 10.0]), (2, 1, [None, None, None]), (1, 0, [None, 120.0, None]), (1, 1, [None, 90.0, None]),
    ]
    assert all(r[k] is None for r in body["results"] for k in ("low", "high", "top", "uses_profile_weight"))
    assert SAMPLE_HEADER not in response.headers


def test_the_query_covers_both_end_days(make_coach_client):
    conn = FakeConnection()
    post(make_coach_client, conn)
    assert conn.params == {
        "rider_ids": [2, 1], "start": datetime(2026, 12, 30), "end": datetime(2027, 1, 13)
    }


def test_the_last_possible_day_is_accepted(make_coach_client):
    post(make_coach_client, FakeConnection(), start_date=str(date.max), end_date=str(date.max))


@pytest.mark.parametrize(("series", "expected"), [
    ({"day_summary": "mean"}, 70.0),  # days of 60 and 80
    ({"day_summary": "count"}, 3),
    ({"day_summary": "sum", "period_summary": "max"}, 120.0),
])
def test_days_are_combined_by_the_given_or_the_default_period_summary(make_coach_client, series, expected):
    conn = FakeConnection(ride(1, 5, 50.0), ride(1, 5, 70.0), ride(1, 6, 80.0))
    body = post(make_coach_client, conn, rider_ids=[1], granularity="range", series=[{"metric": "tss"} | series]).json()
    assert body["results"][0]["values"] == [expected]


def test_band_and_top_come_back_when_asked_for(make_coach_client):
    conn = FakeConnection(ride(1, 5, 50.0), ride(1, 6, 80.0))
    series = [{"metric": "tss", "day_summary": "max", "band": True, "top": 3}]
    result = post(make_coach_client, conn, rider_ids=[1], granularity="range", series=series).json()["results"][0]
    assert (result["low"], result["high"]) == ([50.0], [80.0])
    assert result["top"] == [{"day": "2027-01-06", "value": 80.0}, {"day": "2027-01-05", "value": 50.0}]


@pytest.mark.parametrize("metric", ["sleep_hours", "mood_feeling"])
def test_a_metric_that_is_not_built_yet_is_refused_and_never_made_up(make_coach_client, metric):
    series = [BODY["series"][0], {"metric": metric, "day_summary": "mean"}]
    response = make_coach_client(lambda: FakeConnection()).post("/api/summary", json=BODY | {"series": series})
    assert (response.status_code, response.json()) == (501, {"detail": "This metric is not available yet."})


def power_ride(day, watts):
    return {"workout_id": day, "cyclist_id": 1, "workout_datetime": datetime(2027, 1, day, 9), "power_5s_w": watts}


def weigh_in(day, kg, hour=7):
    return {"cyclist_id": 1, "date_time": datetime(2027, 1, day, hour), "kg": kg}


def ask(make_coach_client, conn, *metrics, day_summary="max", granularity="range"):
    series = [{"metric": m, "day_summary": day_summary} for m in metrics]
    return post(make_coach_client, conn, rider_ids=[1], granularity=granularity, series=series).json()["results"]


def test_the_best_w_per_kg_can_be_another_ride_than_the_best_watts(make_coach_client):
    # 5 Jan: 1000 W at 80 kg. 6 Jan: 960 W at 75 kg, the mean of the weigh-ins of 80 and 70 kg.
    conn = FakeConnection(power_ride(5, 1000.0), power_ride(6, 960.0), weigh_ins=[weigh_in(5, 80.0), weigh_in(6, 70.0)])
    watts, per_kg, used = ask(make_coach_client, conn, "power_5s_w", "power_5s_wkg", "ride_weight_kg")
    assert (watts["values"], per_kg["values"], used["values"]) == ([1000.0], [12.8], [80.0])
    assert [r["uses_profile_weight"] for r in (watts, per_kg, used)] == [None, False, None]


def test_the_answer_says_when_a_profile_weight_was_used(make_coach_client):
    conn = FakeConnection(power_ride(5, 800.0), power_ride(6, 700.0), weigh_ins=[weigh_in(6, 70.0)],
                          profiles=[{"cyclist_id": 1, "kg": 64.0}])
    [result] = ask(make_coach_client, conn, "power_5s_wkg")
    assert (result["values"], result["uses_profile_weight"]) == ([12.5], True)


def test_a_rider_without_a_weight_has_watts_but_no_w_per_kg(make_coach_client):
    watts, per_kg = ask(make_coach_client, FakeConnection(power_ride(5, 800.0)), "power_5s_w", "power_5s_wkg")
    assert (watts["values"], per_kg["values"], per_kg["uses_profile_weight"]) == ([800.0], [None], False)


def test_weigh_ins_show_on_days_without_a_ride_and_only_inside_the_range(make_coach_client):
    conn = FakeConnection(weigh_ins=[weigh_in(1, 60.0), weigh_in(4, 70.0), weigh_in(4, 71.0, 20), weigh_in(20, 90.0)])
    series = [{"metric": "weight_kg", "day_summary": "mean"}]
    dates = {"start_date": "2027-01-03", "end_date": "2027-01-05"}
    body = post(make_coach_client, conn, rider_ids=[1], granularity="day", series=series, **dates).json()
    assert body["results"][0]["values"] == [None, 70.5, None]
