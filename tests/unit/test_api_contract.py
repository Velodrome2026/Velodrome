import json

import pytest

from velodrome.api.app import create_app
from velodrome.api.openapi import CONTRACT_FILE, render
from velodrome.data.metrics import METRICS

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
def client(make_coach_client):
    return make_coach_client()


def test_contract_file_matches_the_code():
    """If this fails, follow "Changing the contract" in docs/api-contract.md."""

    def contract(text):
        spec = json.loads(text)
        # FastAPI's own error models differ between its versions.
        for name in ("HTTPValidationError", "ValidationError"):
            spec["components"]["schemas"].pop(name, None)
        return spec

    assert contract(CONTRACT_FILE.read_text(encoding="utf-8")) == contract(render())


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
    naming = {n for n in sent if {"user_id", "role"} & set(schemas[n]["properties"])}
    assert naming == {"ApproveRequest", "UpdateUserRequest"}  # an admin sets somebody's role
    naming_paths = {
        path
        for path, operations in spec["paths"].items()
        for operation in operations.values()
        if "user_id" in [p["name"] for p in operation.get("parameters", [])]
    }
    assert naming_paths and all(path.startswith("/api/admin/") for path in naming_paths)


def test_metric_catalogue_is_the_old_builders_54():
    assert len(METRICS) == 54
    assert all(key == metric.key for key, metric in METRICS.items())
