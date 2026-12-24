import pytest
from fastapi.testclient import TestClient

from velodrome.accounts.users import Account
from velodrome.api.app import create_app
from velodrome.api.deps import get_connection, get_current_user

COACH = Account(id=7, email="coach@velodrome.test", name="Test Coach", role="coach", status="active")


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


@pytest.fixture
def make_coach_client(make_client):
    """Like `make_client`, already signed in as a coach."""

    def make(connection=FakeConnection) -> TestClient:
        client = make_client(connection)
        client.app.dependency_overrides[get_current_user] = lambda: COACH
        return client

    return make
