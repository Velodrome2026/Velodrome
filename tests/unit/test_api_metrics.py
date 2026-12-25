from datetime import date, datetime

import pytest

from velodrome.api.contract import SAMPLE_HEADER
from velodrome.api.saved_items import GraphInput
from velodrome.data.last_days import LAST_ANSWERS_SQL, LAST_RIDES_SQL
from velodrome.data.metrics import METRICS
from velodrome.data.ride_values import RIDE_METRICS
from velodrome.data.weight import LAST_WEIGH_IN_SQL, PROFILES_SQL, WEIGH_INS_SQL

ADD_UP = {"distance_km", "elevation_gain_m", "duration_h", "tss", "calories", "energy_kj", "sleep_hours",
          "travel_hours"}
QUESTIONS = [key for key, metric in METRICS.items() if metric.group == "wellness"]
WATTS = {"metric": "power_5s_w", "day_summary": "sum"}
TIME = {"granularity": "week", "period_summary": "max"}


def last_rides(rider, **days):
    """One row of LAST_RIDES_SQL: the day in January 2027 of the rider's last value, per column."""
    row = dict.fromkeys(["last_ride", *RIDE_METRICS])
    return row | {"cyclist_id": rider} | {column: datetime(2027, 1, day, 9) for column, day in days.items()}


class FakeConnection:
    def __init__(self, rides=(), last_weigh_in=None, weigh_ins=(), answers=None):
        self.answers = {
            LAST_RIDES_SQL: list(rides), LAST_WEIGH_IN_SQL: last_weigh_in, WEIGH_INS_SQL: list(weigh_ins),
            PROFILES_SQL: [], LAST_ANSWERS_SQL: dict.fromkeys(QUESTIONS) | (answers or {}),
        }

    def execute(self, statement, params=None):
        self.found = self.answers[statement]
        return self

    def mappings(self):
        return self

    def all(self):
        return self.found

    one = scalar_one = all

    def __iter__(self):
        return iter(self.found)


@pytest.fixture
def ask(make_coach_client):
    def get(**database):
        response = make_coach_client(lambda: FakeConnection(**database)).get("/api/metrics")
        assert response.status_code == 200, response.text
        assert SAMPLE_HEADER not in response.headers
        return {metric["key"]: metric for metric in response.json()}

    return get


def test_only_metrics_that_add_up_offer_sum_and_all_offer_the_rest(ask):
    found = ask()
    assert {key for key, metric in found.items() if "sum" in metric["summaries"]} == ADD_UP
    assert all(metric["summaries"][-4:] == ["mean", "max", "min", "count"] for metric in found.values())


def test_every_metric_is_listed_also_without_any_data(ask):
    found = ask()
    assert list(found) == list(METRICS)
    assert {metric["data_until"] for metric in found.values()} == {None}


def test_the_last_day_is_the_latest_of_all_riders_per_metric(ask):
    found = ask(
        rides=[last_rides(1, last_ride=9, tss=9, energy_kj=3), last_rides(2, last_ride=6, tss=5, energy_kj=6)],
        last_weigh_in=datetime(2027, 1, 12, 7),
        answers={"sleep_hours": date(2024, 8, 14)},
    )
    assert {key: metric["data_until"] for key, metric in found.items() if metric["data_until"]} == {
        "tss": "2027-01-09", "energy_kj": "2027-01-06", "weight_kg": "2027-01-12", "sleep_hours": "2024-08-14",
    }


def test_w_per_kg_ends_with_the_last_rider_who_has_a_weight(ask):
    found = ask(
        rides=[last_rides(1, last_ride=9, power_5s_w=8), last_rides(2, last_ride=6, power_5s_w=5)],
        weigh_ins=[{"cyclist_id": 2, "date_time": datetime(2027, 1, 1, 7), "kg": 70.0}],
    )
    assert [found[key]["data_until"] for key in ("power_5s_w", "power_5s_wkg", "ride_weight_kg")] == [
        "2027-01-08", "2027-01-05", "2027-01-06",
    ]


@pytest.mark.parametrize("definition", [
    {"type": "line", "series": [WATTS], **TIME},
    {"type": "bar_total", "series": [{"metric": "power_5s_w", "summary": "sum"}]},
    {"type": "bar_time", "series": WATTS, **TIME},
    {"type": "scatter", "series": WATTS, **TIME},
], ids=lambda definition: definition["type"])
def test_a_graph_that_sums_watts_is_refused_with_the_metrics_name(make_coach_client, definition):
    response = make_coach_client().post("/api/graphs", json={"name": "G", "definition": definition})
    assert response.status_code == 422
    assert [problem["msg"] for problem in response.json()["detail"]] == [
        "Value error, Sum is not available for Best power 5 s"
    ]


BEST = {"metric": "power_5s_w", "day_summary": "max"}
WEEKLY_SUM = {"granularity": "week", "period_summary": "sum"}


@pytest.mark.parametrize("definition", [
    {"type": "line", "series": [BEST, {"metric": "temperature_c", "day_summary": "mean"}]},
    {"type": "bar_time", "series": BEST},
    {"type": "scatter", "series": BEST},
], ids=lambda definition: definition["type"])
def test_a_weekly_sum_is_refused_when_no_metric_adds_up(make_coach_client, definition):
    response = make_coach_client().post("/api/graphs", json={"name": "G", "definition": definition | WEEKLY_SUM})
    assert response.status_code == 422
    [problem] = response.json()["detail"]
    assert problem["msg"].startswith("Value error, Sum per period is not available for Best power 5 s")


@pytest.mark.parametrize("definition", [
    {"type": "line", "series": [BEST, {"metric": "distance_km", "day_summary": "sum"}]},
    {"type": "bar_time", "series": {"metric": "distance_km", "day_summary": "max"}},
    {"type": "scatter", "series": BEST | {"day_summary": "count"}},
], ids=["one of two metrics adds up", "the metric adds up", "counted rides"])
def test_a_weekly_sum_is_accepted_when_something_adds_up(definition):
    GraphInput.model_validate({"name": "G", "definition": definition | WEEKLY_SUM})
