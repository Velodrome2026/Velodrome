"""Run log and token keeper against a real SQL Server.

These write committed rows (the code under test opens its own transactions), so they use negative
cyclist ids / a throwaway token and delete what they wrote.
"""

from datetime import date, datetime, timedelta

import httpx2 as httpx
import pytest
from sqlalchemy import text

from velodrome.importer import runlog
from velodrome.importer.plan import Chunk
from velodrome.importer.token import TokenError, TokenKeeper, set_refresh_token

pytestmark = pytest.mark.integration

RIDER = -9001


@pytest.fixture
def clean_chunks(importer_engine):
    def wipe():
        with importer_engine.begin() as conn:
            conn.execute(text("DELETE FROM dbo.import_chunks WHERE cyclist_id = :c"), {"c": RIDER})

    wipe()
    yield importer_engine
    wipe()


def test_chunks_sync_pick_and_mark(clean_chunks):
    engine = clean_chunks
    nov, oct_ = date(2026, 11, 1), date(2026, 10, 1)
    chunks = [Chunk(RIDER, 77, nov, nov, date(2026, 11, 10)), Chunk(RIDER, 77, oct_, oct_, date(2026, 10, 31))]
    assert runlog.sync_chunks(engine, chunks) == (2, 0)
    assert runlog.sync_chunks(engine, chunks) == (0, 0)

    todo = runlog.next_chunks(engine, cyclist_id=RIDER)
    assert [s.chunk.month for s in todo] == [nov, oct_]  # newest first

    first = todo[0]
    runlog.mark(engine, first.chunk_id, runlog.RUNNING)
    assert runlog.recover_interrupted(engine) >= 1  # a crash leaves 'running' behind
    runlog.mark(engine, first.chunk_id, runlog.DONE, rides_in_tp=5, rides_loaded=5, rides_skipped=0, metrics_loaded=9)
    assert [s.chunk.month for s in runlog.next_chunks(engine, cyclist_id=RIDER)] == [oct_]

    # the month went on: the done chunk's range grew, so it is pending again
    grown = [Chunk(RIDER, 77, nov, nov, date(2026, 11, 14)), chunks[1]]
    assert runlog.sync_chunks(engine, grown) == (0, 1)
    again = runlog.next_chunks(engine, cyclist_id=RIDER)
    assert again[0].chunk.end == date(2026, 11, 14) and again[0].attempts == 1


def test_run_rows(importer_engine):
    log = runlog.RunLog(importer_engine, "test", "pytest")
    run_id = log.start()
    try:
        log.counters.rides_loaded = 3
        log.error("load", "boom", athlete=77, workout=5)
        log.finish("done", "ok")
        with importer_engine.connect() as conn:
            run = conn.execute(text("SELECT status, rides_loaded, errors FROM dbo.import_runs WHERE run_id = :r"), {"r": run_id}).one()
            assert tuple(run) == ("done", 3, 1)
    finally:
        with importer_engine.begin() as conn:
            conn.execute(text("DELETE FROM dbo.import_errors WHERE run_id = :r"), {"r": run_id})
            conn.execute(text("DELETE FROM dbo.import_runs WHERE run_id = :r"), {"r": run_id})


@pytest.fixture
def empty_tp_auth(importer_engine):
    with importer_engine.connect() as conn:
        if conn.execute(text("SELECT COUNT(*) FROM dbo.tp_auth")).scalar():
            pytest.skip("dbo.tp_auth has a token: not touching it")
    yield importer_engine
    with importer_engine.begin() as conn:
        conn.execute(text("DELETE FROM dbo.tp_auth"))


def test_token_keeper_rotates_and_reuses(empty_tp_auth):
    engine = empty_tp_auth
    now = datetime(2026, 11, 14, 12, 0, 0)
    posts = []

    def oauth(request):
        posts.append(request.content.decode())
        n = len(posts)
        return httpx.Response(200, json={"access_token": f"acc-{n}", "refresh_token": f"ref-{n}", "expires_in": 3600})

    keeper = TokenKeeper(engine, client_id="cid", client_secret="sec", token_url="https://oauth.example/token",
                         transport=httpx.MockTransport(oauth), now=lambda: now)  # fmt: skip
    with pytest.raises(TokenError, match="set-token"):
        keeper()

    set_refresh_token(engine, "ref-0")
    assert keeper() == "acc-1"
    assert "refresh_token=ref-0" in posts[0]
    assert keeper() == "acc-1" and len(posts) == 1  # still valid: no new refresh
    with engine.connect() as conn:
        assert conn.execute(text("SELECT refresh_token FROM dbo.tp_auth")).scalar() == "ref-1"

    # a second process (new keeper) reuses the stored access token
    other = TokenKeeper(engine, client_id="cid", client_secret="sec", token_url="https://oauth.example/token",
                        transport=httpx.MockTransport(oauth), now=lambda: now + timedelta(minutes=10))  # fmt: skip
    assert other() == "acc-1" and len(posts) == 1

    # forced after a 401: refreshes with the rotated token
    assert keeper(force=True) == "acc-2"
    assert "refresh_token=ref-1" in posts[1]


def test_failed_refresh_says_what_to_do(empty_tp_auth):
    set_refresh_token(empty_tp_auth, "used-up")
    keeper = TokenKeeper(empty_tp_auth, client_id="c", client_secret="s", token_url="https://oauth.example/token",
                         transport=httpx.MockTransport(lambda r: httpx.Response(400, json={"error": "invalid_grant"})))  # fmt: skip
    with pytest.raises(TokenError, match="re-authorise"):
        keeper()
