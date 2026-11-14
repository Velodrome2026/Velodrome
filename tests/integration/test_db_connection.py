import pytest
from sqlalchemy import text

from velodrome.db import get_engine, get_session
from velodrome.db import check

pytestmark = pytest.mark.integration


def test_select_one(db_config):
    with get_engine(db_config).connect() as conn:
        assert conn.execute(text("SELECT 1")).scalar_one() == 1


def test_connected_to_configured_database(db_config):
    with get_engine(db_config).connect() as conn:
        assert conn.execute(text("SELECT DB_NAME()")).scalar_one() == db_config.name


def test_session_round_trip(db_config):
    with get_session(get_engine(db_config)) as session:
        assert session.execute(text("SELECT 42")).scalar_one() == 42


def test_check_command(db_config, capsys):
    assert check.main([]) == 0
    out = capsys.readouterr().out
    assert f"Database:         {db_config.name}" in out
    assert "Main tables" in out
