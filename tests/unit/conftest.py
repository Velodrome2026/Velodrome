import pytest
from fastapi.testclient import TestClient

from velodrome.api.app import create_app
from velodrome.api.deps import get_connection


class FakeResult:
    def scalar_one(self):
        return "NewVelodromeDatabase"


class FakeConnection:
    """Answers the health query without a database."""

    def execute(self, statement):
        assert str(statement) == "SELECT DB_NAME()"
        return FakeResult()


@pytest.fixture
def make_client():
    """Build a client for the API; `connection` stands in for `get_connection`."""

    def make(connection=FakeConnection, web_dist_dir=None) -> TestClient:
        app = create_app(web_dist_dir)
        app.dependency_overrides[get_connection] = connection
        return TestClient(app)

    return make
