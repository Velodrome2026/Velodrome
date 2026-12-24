import pytest
from fastapi.testclient import TestClient

from velodrome.api.app import create_app

pytestmark = pytest.mark.integration


def test_health_reads_configured_database(db_config):
    response = TestClient(create_app()).get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["database"] == db_config.name
