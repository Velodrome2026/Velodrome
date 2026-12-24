from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from velodrome.api import deps
from velodrome.api.app import create_app
from velodrome.db import get_engine

pytestmark = pytest.mark.integration


def test_health_reads_configured_database(db_config):
    response = TestClient(create_app()).get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["database"] == db_config.name


@pytest.mark.parametrize("connect", [contextmanager(deps.get_connection), lambda: deps.get_transaction()()])
def test_a_blocked_query_is_stopped(db_config, monkeypatch, connect):
    get_engine().dispose()  # a fresh connection, so the limit can't come from an earlier request
    monkeypatch.setattr(deps, "QUERY_SECONDS", 1)
    # SQLAlchemy drops the connection after a timeout, so the short limit never goes back to the pool.
    with pytest.raises(OperationalError, match="timeout"), connect() as conn:
        conn.execute(text("WAITFOR DELAY '00:00:05'"))
