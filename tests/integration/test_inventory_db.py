import pytest

from velodrome.db import get_engine
from velodrome.db import inventory as inv

pytestmark = pytest.mark.integration


def test_collect_runs_read_only(db_config):
    """Scans whatever the configured database holds (the CI database is empty)."""
    with get_engine(db_config).connect() as conn:
        tables, empty = inv.collect(conn)
        conn.rollback()
    for t in tables:
        assert t.rows > 0
        assert t.name not in inv.SKIP_TABLES
        assert all(0 <= c.filled <= t.rows for c in t.columns)
    assert not set(empty) & {t.name for t in tables}


def test_scan_one_table_matches_count(db_config):
    with get_engine(db_config).connect() as conn:
        tables = inv.list_tables(conn)
        small = sorted((n for n, rows in tables.items() if 0 < rows < 10_000 and n not in inv.SKIP_TABLES))
        if not small:
            pytest.skip("no small table with data in this database")
        stats = inv.scan_table(conn, small[0])
        exact = conn.exec_driver_sql(f"SELECT COUNT_BIG(*) FROM dbo.{inv.quote(small[0])}").scalar_one()
        conn.rollback()
    assert stats.rows == exact
