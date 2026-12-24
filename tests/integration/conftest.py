from contextlib import contextmanager
from pathlib import Path

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import text

from velodrome.accounts.config import AuthConfig
from velodrome.accounts.users import Account
from velodrome.api.app import create_app
from velodrome.api.deps import get_auth_config, get_connection, get_current_user, get_transaction
from velodrome.db import ConfigError, DbConfig, get_engine
from velodrome.db.migrate import alembic_config


@pytest.fixture(scope="session")
def db_config() -> DbConfig:
    """Config from the environment / .env; skips the test when no DB is configured."""
    try:
        return DbConfig.from_env()
    except ConfigError as exc:
        pytest.skip(f"no DB configured ({exc})")


# --- importer tests ---------------------------------------------------------------

LEGACY_SQL = Path(__file__).with_name("sql") / "legacy_tables.sql"


@pytest.fixture(scope="session")
def importer_engine(db_config):
    """Engine on a database that has the legacy tables and the importer tables.

    The empty CI database gets the legacy tables from a test-only DDL file, then the migrations.
    A local dev database already has the legacy tables; migrations are applied if it's behind.
    """
    engine = get_engine(db_config)
    with engine.begin() as conn:
        conn.execute(text(LEGACY_SQL.read_text(encoding="utf-8")))
        has_version = conn.execute(text("SELECT OBJECT_ID(N'dbo.alembic_version', N'U')")).scalar()
        has_tables = conn.execute(text("SELECT OBJECT_ID(N'dbo.workouts', N'U')")).scalar()
    config = alembic_config()
    if not has_version and has_tables:
        command.stamp(config, "0001_baseline")
    command.upgrade(config, "head")
    return engine


@pytest.fixture
def rollback_conn(importer_engine):
    """A connection whose work is rolled back at the end of the test."""
    with importer_engine.connect() as conn:
        tx = conn.begin()
        try:
            yield conn
        finally:
            tx.rollback()


@pytest.fixture
def test_cyclist(rollback_conn):
    return rollback_conn.execute(
        text("INSERT INTO dbo.cyclists (full_name, tp_id) OUTPUT inserted.cyclist_id VALUES ('Importer Test Rider', 900001)")
    ).scalar_one()


# --- API tests ----------------------------------------------------------------------


@pytest.fixture
def auth_key():
    return "integration-test-key-0123456789abcdef"


@pytest.fixture
def api_client(rollback_conn, auth_key):
    """The API on `rollback_conn`, with the real login check. A route's own transaction becomes a savepoint in it."""

    @contextmanager
    def transaction():
        with rollback_conn.begin_nested():
            yield rollback_conn

    app = create_app()
    app.dependency_overrides[get_connection] = lambda: rollback_conn
    app.dependency_overrides[get_transaction] = lambda: transaction
    app.dependency_overrides[get_auth_config] = lambda: AuthConfig(secret_key=auth_key)
    return TestClient(app)


@pytest.fixture
def coach_client(api_client):
    """`api_client`, already signed in as a coach."""
    coach = Account(id=1, email="coach@velodrome.test", name="Test Coach", role="coach", status="active")
    api_client.app.dependency_overrides[get_current_user] = lambda: coach
    return api_client


@pytest.fixture
def acting_as_reader(rollback_conn):
    """Run a block with the rights of the VM's login: read only, plus what the test grants to `test_reader`."""
    rollback_conn.execute(text("CREATE USER test_reader WITHOUT LOGIN"))
    rollback_conn.execute(text("ALTER ROLE db_datareader ADD MEMBER test_reader"))

    @contextmanager
    def acting():
        rollback_conn.execute(text("EXECUTE AS USER = 'test_reader'"))
        try:
            yield
        finally:
            rollback_conn.execute(text("REVERT"))

    return acting
