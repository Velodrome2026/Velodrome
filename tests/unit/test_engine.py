import pytest
from sqlalchemy import create_engine, text

from velodrome.db.config import DbConfig
from velodrome.db.engine import get_engine, get_session

CONFIG = DbConfig(host="localhost", port=1433, name="Test", auth="sql", user="u", password="p")


def test_engine_options():
    # create_engine is lazy: nothing connects here.
    engine = get_engine(CONFIG)
    assert engine.dialect.name == "mssql"
    assert engine.dialect.fast_executemany is True
    assert engine.pool._pre_ping is True
    assert engine.echo is False


def test_engine_is_cached_per_config():
    assert get_engine(CONFIG) is get_engine(CONFIG)
    other = DbConfig(host="other", name="Test", auth="windows")
    assert get_engine(other) is not get_engine(CONFIG)


@pytest.fixture
def sqlite_engine(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'test.db'}")
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE t (x INTEGER)"))
    yield engine
    engine.dispose()


def count(engine):
    with engine.connect() as conn:
        return conn.execute(text("SELECT COUNT(*) FROM t")).scalar_one()


def test_session_commits_on_success(sqlite_engine):
    with get_session(sqlite_engine) as session:
        session.execute(text("INSERT INTO t VALUES (1)"))
    assert count(sqlite_engine) == 1


def test_session_rolls_back_on_error(sqlite_engine):
    with pytest.raises(RuntimeError):
        with get_session(sqlite_engine) as session:
            session.execute(text("INSERT INTO t VALUES (1)"))
            raise RuntimeError("boom")
    assert count(sqlite_engine) == 0
