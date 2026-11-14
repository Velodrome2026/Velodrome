"""Jobs against a real SQL Server, with a fake TrainingPeaks (recorded fixtures behind MockTransport).

Ride loads run inside the rolled-back test transaction (savepoint per ride).
"""

import json
from contextlib import contextmanager
from datetime import date
from pathlib import Path

import httpx2 as httpx
import pytest
from sqlalchemy import text

from velodrome.importer import jobs
from velodrome.importer.plan import Chunk
from velodrome.importer.raw_store import RawStore
from velodrome.importer.token import app_lock
from velodrome.importer.tp_client import AthleteBlocked, TpClient

pytestmark = pytest.mark.integration

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "tp"
OCT = date(2026, 10, 1)


def fake_tp(status_for=None):
    calls = []

    def handler(request):
        path = request.url.path
        calls.append(path)
        if status_for and (code := status_for(path)):
            return httpx.Response(code)
        for suffix, name in (("/details", "details"), ("/meanmaxes", "meanmaxes"), ("/timeinzones", "timeinzones")):
            if path.endswith(suffix):
                return httpx.Response(200, content=(FIXTURES / f"{name}.json").read_bytes())
        if path.startswith("/v2/metrics/"):
            return httpx.Response(200, content=(FIXTURES / "metrics.json").read_bytes())
        if path.startswith("/v2/workouts/"):
            return httpx.Response(200, content=(FIXTURES / "workouts.json").read_bytes())
        return httpx.Response(404)

    client = TpClient("https://tp.example", lambda force=False: "t", transport=httpx.MockTransport(handler),
                      request_interval=0.5, sleep=lambda s: None)  # fmt: skip
    return client, calls


@pytest.fixture
def tx(rollback_conn):
    @contextmanager
    def factory():
        nested = rollback_conn.begin_nested()
        try:
            yield rollback_conn
            nested.commit()
        except BaseException:
            nested.rollback()
            raise

    return factory


def test_chunk_downloads_saves_and_loads_then_skips_on_rerun(tx, rollback_conn, test_cyclist, tmp_path):
    client, calls = fake_tp()
    store = RawStore(tmp_path)
    chunk = Chunk(test_cyclist, 900001, OCT, OCT, date(2026, 10, 31))
    errors = []
    res = jobs.process_chunk(chunk, jobs.LiveSource(client, store), tx, lambda *a, **k: errors.append((a, k)))
    assert errors == []
    assert (res.rides_in_tp, res.rides_loaded, res.rides_skipped, res.metrics_loaded) == (1, 1, 0, 2)
    assert res.unknown_metrics == {"SomethingNew"}
    # the planned ride and the run were neither downloaded nor loaded
    assert not any("3100000002" in c or "3100000003" in c for c in calls)
    assert (tmp_path / "900001" / "2026-10" / "3100000001.details.json.gz").exists()
    n = rollback_conn.execute(text("SELECT COUNT(*) FROM dbo.workouts WHERE cyclist_id = :c"), {"c": test_cyclist}).scalar()
    assert n == 1

    calls.clear()
    again = jobs.process_chunk(chunk, jobs.LiveSource(client, store), tx, lambda *a, **k: None)
    assert (again.rides_loaded, again.rides_skipped) == (0, 1)
    assert not any(c.endswith("/details") for c in calls)  # gap check: nothing downloaded twice

    # reload from the raw store: no TP at all, same result
    reloaded = jobs.process_chunk(chunk, jobs.StoredSource(store), tx, lambda *a, **k: None, refetch=True)
    assert (reloaded.rides_in_tp, reloaded.rides_loaded, reloaded.metrics_loaded) == (1, 1, 2)


def test_a_failing_ride_is_reported_and_the_chunk_goes_on(tx, test_cyclist, tmp_path):
    client, _ = fake_tp(lambda path: 500 if path.endswith("/details") else None)
    errors = []
    chunk = Chunk(test_cyclist, 900001, OCT, OCT, date(2026, 10, 31))
    res = jobs.process_chunk(chunk, jobs.LiveSource(client, RawStore(tmp_path)), tx,
                             lambda stage, msg, **k: errors.append((stage, k.get("workout"))), )  # fmt: skip
    assert res.rides_failed == 1 and res.rides_loaded == 0 and res.metrics_loaded == 2
    assert errors == [("download", 3100000001)]


def test_403_blocks_the_rider(tx, test_cyclist, tmp_path):
    client, _ = fake_tp(lambda path: 403)
    chunk = Chunk(test_cyclist, 900001, OCT, OCT, date(2026, 10, 31))
    with pytest.raises(AthleteBlocked):
        jobs.process_chunk(chunk, jobs.LiveSource(client, RawStore(tmp_path)), tx, lambda *a, **k: None)


def test_only_one_run_at_a_time(importer_engine):
    with importer_engine.connect() as conn, app_lock(conn, jobs.JOB_LOCK, 0):
        code = jobs.backfill(importer_engine, jobs.StoredSource(RawStore(Path("."))), jobs.RunOptions(cyclist_id=-1))
    assert code == jobs.LOCKED


def test_backfill_plumbing_with_no_chunks(importer_engine):
    """A run for a rider that isn't on the roster: plans nothing, logs a clean run."""
    code = jobs.backfill(importer_engine, jobs.StoredSource(RawStore(Path("."))), jobs.RunOptions(cyclist_id=-1, month=OCT), args="pytest")
    with importer_engine.begin() as conn:
        run = conn.execute(text("SELECT TOP 1 run_id, kind, status, chunks_done FROM dbo.import_runs WHERE args = 'pytest' ORDER BY run_id DESC")).one()
        conn.execute(text("DELETE FROM dbo.import_errors WHERE run_id = :r"), {"r": run.run_id})
        conn.execute(text("DELETE FROM dbo.import_runs WHERE run_id = :r"), {"r": run.run_id})
    assert run.kind == "backfill" and run.status == "done" and run.chunks_done == 0
    assert code in (jobs.OK, jobs.FINISHED_WITH_ERRORS)  # roster riders without tp_id are logged as errors


def test_saved_list_is_what_tp_sent(tmp_path):
    client, _ = fake_tp()
    store = RawStore(tmp_path)
    chunk = Chunk(1, 900001, OCT, OCT, date(2026, 10, 31))
    jobs.LiveSource(client, store).workouts(chunk)
    saved = store.load("workouts", 900001, OCT, start=OCT, end=date(2026, 10, 31))
    assert saved == json.loads((FIXTURES / "workouts.json").read_text(encoding="utf-8"))
