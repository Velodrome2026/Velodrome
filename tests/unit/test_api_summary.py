from datetime import date, datetime

import pytest

from velodrome.api.contract import SAMPLE_HEADER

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
    """Returns the same rides for any query, and keeps the query's values."""

    def __init__(self, *rides):
        self.rides, self.params = rides, None

    def execute(self, statement, params):
        self.params = params
        return self

    def mappings(self):
        return self

    def all(self):
        return self.rides


def post(make_coach_client, conn, **over):
    response = make_coach_client(lambda: conn).post("/api/summary", json=BODY | over)
    assert response.status_code == 200, response.text
    return response


def test_results_follow_the_order_of_the_request_with_one_value_per_period(make_coach_client):
    response = post(make_coach_client, FakeConnection(ride(1, 5, 50.0, 80.0), ride(1, 6, 70.0, 90.0), ride(2, 11, 10.0)))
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


@pytest.mark.parametrize("metric", ["power_5s_wkg", "weight_kg", "profile_weight_kg", "sleep_hours"])
def test_a_metric_that_is_not_built_yet_is_refused_and_never_made_up(make_coach_client, metric):
    series = [BODY["series"][0], {"metric": metric, "day_summary": "mean"}]
    response = make_coach_client(lambda: FakeConnection()).post("/api/summary", json=BODY | {"series": series})
    assert (response.status_code, response.json()) == (501, {"detail": "This metric is not available yet."})
