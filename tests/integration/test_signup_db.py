"""Requests for an account on a real database: the sign-up form and the admin's command.

Every test runs in a transaction that is rolled back, except the race: two requests need two connections, so its row is
really saved, and deleted at the end.
"""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from sqlalchemy import text

from velodrome.accounts.passwords import verify_password
from velodrome.accounts.requests import add_request, approve, find_problem, list_requests, reject
from velodrome.accounts.seed import INSERT_USER_SQL
from velodrome.api import auth

pytestmark = pytest.mark.integration

EMAIL = "signup-test@velodrome.test"
PASSWORD = "Test-pass-1"


@pytest.fixture
def client(api_client, monkeypatch):
    monkeypatch.setattr(auth, "REFUSAL_SECONDS", 0)
    monkeypatch.setattr(auth, "SIGNUP_SECONDS", 0)
    return api_client


def sign_up(client, **over):
    return client.post("/api/auth/signup", json={"name": "Noa Bar", "email": EMAIL, "password": PASSWORD} | over)


def login(client, password=PASSWORD):
    return client.post("/api/auth/login", json={"email": EMAIL, "password": password})


def stored(conn, email=EMAIL):
    return [dict(r) for r in conn.execute(text("SELECT * FROM dbo.users WHERE email = :e"), {"e": email}).mappings()]


def add_active(conn):
    user = {"username": "Old Name", "email": EMAIL, "password": "old-hash", "role": "coach", "status": "active"}
    conn.execute(text(INSERT_USER_SQL), user)


def test_a_request_is_saved_as_a_pending_guest_whatever_role_it_asks_for(client, rollback_conn):
    assert sign_up(client, email="Signup-Test@velodrome.test", role="admin", status="active").status_code == 202
    (row,) = stored(rollback_conn)
    assert (row["username"], row["email"], row["role"], row["status"]) == ("Noa Bar", EMAIL, "guest", "pending")
    assert row["created_on"] is not None
    assert verify_password(row["password"], PASSWORD)
    assert login(client).status_code == 403


@pytest.mark.parametrize("status", ["active", "pending"])
def test_a_taken_email_gets_the_same_answer_and_changes_nothing(client, rollback_conn, status):
    if status == "active":
        add_active(rollback_conn)
    else:
        sign_up(client)
    before = stored(rollback_conn)
    taken = sign_up(client, name="Somebody Else", password="Another-pass-2")
    assert stored(rollback_conn) == before
    new = sign_up(client, email="signup-test-2@velodrome.test")
    assert (taken.status_code, taken.content, taken.headers) == (new.status_code, new.content, new.headers)


def test_approve_with_a_role_and_then_sign_in(client, rollback_conn):
    sign_up(client)
    assert EMAIL in [row["email"] for row in list_requests(rollback_conn)]
    assert approve(rollback_conn, EMAIL, "coach")
    assert login(client).json()["user"]["role"] == "coach"
    assert EMAIL not in [row["email"] for row in list_requests(rollback_conn)]


def test_a_rejected_person_can_ask_again(client, rollback_conn):
    sign_up(client)
    assert reject(rollback_conn, EMAIL)
    assert stored(rollback_conn) == []
    assert login(client).status_code == 401
    sign_up(client)
    assert len(stored(rollback_conn)) == 1


def test_the_command_never_touches_an_active_account(rollback_conn):
    add_active(rollback_conn)
    before = stored(rollback_conn)
    assert not approve(rollback_conn, EMAIL, "admin")
    assert not reject(rollback_conn, EMAIL)
    assert stored(rollback_conn) == before


def test_a_hebrew_name_is_stored_as_typed(client, rollback_conn):
    collation = "SELECT collation_name FROM sys.columns WHERE object_id = OBJECT_ID('dbo.users') AND name = 'username'"
    if not rollback_conn.execute(text(collation)).scalar().startswith("Hebrew"):
        pytest.skip("this database doesn't have the real one's Hebrew collation")
    name = "\u05e0\u05d5\u05e2\u05d4 \u05d1\u05e8-\u05dc\u05d1"
    assert sign_up(client, name=name).status_code == 202
    assert stored(rollback_conn)[0]["username"] == name
    approve(rollback_conn, EMAIL, "guest")
    assert login(client).json()["user"]["name"] == name


def test_every_character_a_name_may_have_survives_the_real_column_type(rollback_conn):
    allowed = [c for c in map(chr, range(0x10000)) if find_problem(f"a{c}a", EMAIL, PASSWORD) is None]
    assert {chr(c) for c in range(0x5D0, 0x5EB)} | set("azAZ09 -'.") <= set(allowed)
    survives = text("""
        SELECT CASE WHEN CAST(CAST(CAST(:name AS nvarchar(80)) COLLATE Hebrew_CI_AS AS varchar(80)) AS nvarchar(80))
                         COLLATE Latin1_General_BIN2 = CAST(:name AS nvarchar(80)) THEN 1 ELSE 0 END
    """)
    for start in range(0, len(allowed), 40):
        name = "".join(allowed[start : start + 40])
        assert rollback_conn.execute(survives, {"name": name}).scalar() == 1, ascii(name)


def test_the_documented_grant_is_needed_and_enough_to_sign_up(client, rollback_conn, acting_as_reader):
    with acting_as_reader():
        assert sign_up(client).status_code == 503
    assert stored(rollback_conn) == []
    rollback_conn.execute(text("GRANT INSERT ON dbo.users TO test_reader"))
    with acting_as_reader():
        assert sign_up(client).status_code == 202
        assert sign_up(client).status_code == 202  # taken
    assert len(stored(rollback_conn)) == 1


def test_two_requests_at_once_for_one_email_save_one_row(importer_engine):
    email = f"signup-race-{uuid4().hex}@velodrome.test"
    ready = Barrier(2)

    def ask(name):
        with importer_engine.begin() as conn:
            ready.wait(timeout=10)
            add_request(conn, name, email, f"hash of {name}")

    try:
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(ask, ["First", "Second"]))  # raises if either one failed
        with importer_engine.connect() as conn:
            (row,) = stored(conn, email)
        assert row["password"] == f"hash of {row['username']}"
    finally:
        with importer_engine.begin() as conn:
            conn.execute(text("DELETE FROM dbo.users WHERE email = :email"), {"email": email})
