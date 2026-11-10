from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from velodrome.api.app import create_app
from velodrome.api.deps import get_connection
from velodrome.db.config import ConfigError


class FakeResult:
    def __init__(self, value):
        self.value = value

    def scalar_one(self):
        return self.value

    def scalar(self):
        return self.value


class FakeConnection:
    """Answers the three health queries without a database."""

    def __init__(self, has_workouts=True, latest=datetime(2024, 12, 31, 17, 30)):
        self.has_workouts = has_workouts
        self.latest = latest
        self.sql = []

    def execute(self, statement):
        sql = str(statement)
        self.sql.append(sql)
        if "DB_NAME()" in sql:
            return FakeResult("NewVelodromeDatabase")
        if "OBJECT_ID" in sql:
            return FakeResult(123 if self.has_workouts else None)
        if "MAX(workout_datetime)" in sql:
            return FakeResult(self.latest)
        raise AssertionError(f"unexpected SQL: {sql}")


def client_with(dependency) -> TestClient:
    app = create_app()
    app.dependency_overrides[get_connection] = dependency
    return TestClient(app, raise_server_exceptions=False)


def test_health_ok():
    conn = FakeConnection()
    response = client_with(lambda: conn).get("/api/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "database": "NewVelodromeDatabase",
        "latest_ride": "2024-12-31T17:30:00",
    }
    assert all(s.lstrip().upper().startswith("SELECT") for s in conn.sql)  # read-only


def test_health_without_workouts_table():
    conn = FakeConnection(has_workouts=False)
    response = client_with(lambda: conn).get("/api/health")
    assert response.status_code == 200
    assert response.json()["latest_ride"] is None
    assert not any("MAX(workout_datetime)" in s for s in conn.sql)


@pytest.mark.parametrize(
    ("error", "detail"),
    [
        (OperationalError("SELECT 1", {}, Exception("Login failed for user 'velodrome' pwd=hunter2")),
         "Database unavailable"),
        (ConfigError("Missing environment variables: DB_HOST"), "Config error: Missing environment variables: DB_HOST"),
    ],
)
def test_errors_return_503_without_details(error, detail):
    def broken():
        raise error

    response = client_with(broken).get("/api/health")
    assert response.status_code == 503
    assert response.json() == {"status": "error", "detail": detail}
    assert "hunter2" not in response.text


def test_docs_page_lists_health():
    response = TestClient(create_app()).get("/openapi.json")
    assert response.status_code == 200
    assert "/api/health" in response.json()["paths"]
