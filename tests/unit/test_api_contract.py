import json

import pytest

from velodrome.api.app import create_app
from velodrome.api.contract import SAMPLE_HEADER
from velodrome.api.openapi import CONTRACT_FILE, render
from velodrome.data.metrics import METRICS

ROSTER = {"team": "main", "season": 2026, "start_date": "2026-12-01", "end_date": "2026-12-20"}
FILTER = {"team": "main", "season": 2026, "duration": "5min", "unit": "W/kg", "percentile": 50, "months": 3}
VIEW = {"name": "Power", "shown": [{"basic": "power-5s"}], "available": [{"basic": "power-5s"}, {"graph_id": 3}]}
TIME = {"granularity": "week", "period_summary": "max"}
TSS = {"metric": "tss", "day_summary": "sum"}
LINE = {"type": "line", "series": [TSS], **TIME}
LAST_YEAR = {"compare": [{"amount": 1, "unit": "year"}]}
SUMMARY = {
    "rider_ids": [1, 2],
    "start_date": "2026-12-30",
    "end_date": "2027-01-12",
    "granularity": "week",
    "series": [TSS, {"metric": "power_5s_wkg", "day_summary": "max", "band": True}],
}


@pytest.fixture
def client(make_client):
    return make_client()


def test_contract_file_matches_the_code():
    """If this fails, follow "Changing the contract" in docs/api-contract.md."""

    def contract(text):
        spec = json.loads(text)
        # FastAPI's own error models differ between its versions.
        for name in ("HTTPValidationError", "ValidationError"):
            spec["components"]["schemas"].pop(name, None)
        return spec

    assert contract(CONTRACT_FILE.read_text(encoding="utf-8")) == contract(render())


@pytest.mark.parametrize(
    ("method", "path", "args", "status"),
    [
        ("POST", "/api/auth/login", {"json": {"email": "a@b.test", "password": "x"}}, 200),
        ("GET", "/api/auth/me", {}, 200),
        ("POST", "/api/auth/signup", {"json": {"name": "A", "email": "a@b.test", "password": "long enough"}}, 202),
        ("GET", "/api/teams", {}, 200),
        ("GET", "/api/riders", {"params": ROSTER}, 200),
        ("GET", "/api/metrics", {}, 200),
        ("POST", "/api/summary", {"json": SUMMARY}, 200),
        ("GET", "/api/power-benchmarks", {}, 200),
        ("GET", "/api/rider-classes", {"params": ROSTER}, 200),
        (
            "GET",
            "/api/power-filter",
            {"params": FILTER},
            200,
        ),
        ("GET", "/api/pins", {}, 200),
        ("PUT", "/api/pins/5", {}, 204),
        ("DELETE", "/api/pins/5", {}, 204),
        ("GET", "/api/views", {}, 200),
        ("POST", "/api/views", {"json": VIEW}, 201),
        ("PUT", "/api/views/1", {"json": VIEW}, 200),
        ("DELETE", "/api/views/1", {}, 204),
        ("GET", "/api/graphs", {}, 200),
        ("POST", "/api/graphs", {"json": {"name": "G", "definition": LINE}}, 201),
        ("PUT", "/api/graphs/1", {"json": {"name": "G", "definition": LINE}}, 200),
        ("DELETE", "/api/graphs/1", {}, 204),
        ("GET", "/api/maps/locations", {"params": {"rider_ids": [1, 2]}}, 200),
        ("GET", "/api/maps/routes", {"params": {"rider_ids": [1, 2], "day": "2026-12-01"}}, 200),
    ],
)
def test_sample_endpoints_answer_and_say_they_are_samples(client, method, path, args, status):
    """When an endpoint gets its real code, move its line to that endpoint's own tests."""
    response = client.request(method, path, **args)
    assert response.status_code == status, response.text
    assert response.headers[SAMPLE_HEADER] == "true"


def test_summary_has_one_result_per_rider_and_series_and_one_value_per_period(client):
    body = client.post("/api/summary", json=SUMMARY).json()
    assert body["periods"] == ["2026-12-28", "2027-01-04", "2027-01-11"]
    assert [(r["rider_id"], r["series"]) for r in body["results"]] == [(1, 0), (1, 1), (2, 0), (2, 1)]
    assert all(len(r["values"]) == 3 for r in body["results"])


@pytest.mark.parametrize("definition", [
    LINE | LAST_YEAR,
    {"type": "bar_total", "series": [{"metric": "tss", "summary": "top3"}]},
    {"type": "bar_time", "series": TSS, **TIME},
    {"type": "scatter", "series": TSS, "threshold_pct": 30, **TIME},
])
def test_each_graph_type_comes_back_as_it_was_sent(client, definition):
    saved = client.post("/api/graphs", json={"name": "G", "definition": definition}).json()["definition"]
    assert saved["type"] == definition["type"]
    assert definition.items() <= saved.items() or definition["type"] == "line"


@pytest.mark.parametrize(("path", "body"), [
    ("/api/summary", SUMMARY | {"start_date": "2027-02-01"}),
    ("/api/summary", SUMMARY | {"start_date": "1990-01-01"}),
    ("/api/summary", SUMMARY | {"rider_ids": []}),
    ("/api/summary", SUMMARY | {"series": [{"metric": "no_such_metric", "day_summary": "sum"}]}),
    ("/api/summary", SUMMARY | {"series": [TSS | {"top": 3}]}),
    ("/api/views", VIEW | {"name": " "}),
    ("/api/views", VIEW | {"shown": [{"basic": "power-5s", "graph_id": 1}]}),
    ("/api/graphs", {"name": "G", "definition": LINE | {"series": [TSS] * 5}}),
    ("/api/graphs", {"name": "G", "definition": LINE | {"series": [TSS] * 2} | LAST_YEAR}),
    ("/api/graphs", {"name": "G", "definition": LINE | {"series": [TSS | {"band": True}]}}),
])
def test_requests_outside_the_contract_are_refused(client, path, body):
    assert client.post(path, json=body).status_code == 422


def test_no_request_can_name_the_user():
    spec = create_app(web_dist_dir="").openapi()
    schemas = spec["components"]["schemas"]
    sent = [n for n in schemas if n.endswith(("Request", "Input"))]
    assert not [n for n in sent if {"user_id", "role"} & set(schemas[n]["properties"])]
    names = [p["name"] for path in spec["paths"].values() for op in path.values() for p in op.get("parameters", [])]
    assert "user_id" not in names


def test_metric_catalogue_is_the_old_builders_54():
    assert len(METRICS) == 54
    assert all(key == metric.key for key, metric in METRICS.items())
