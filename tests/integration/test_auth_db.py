"""Signing in against a real database, with made-up users.

Every test runs in a transaction that is rolled back; the route's own transaction becomes a savepoint in it.
"""

from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from velodrome.accounts.config import AuthConfig
from velodrome.accounts.passwords import hash_password
from velodrome.accounts.seed import INSERT_USER_SQL
from velodrome.accounts.users import find_login, replace_password_hash
from velodrome.api import auth
from velodrome.api.app import create_app
from velodrome.api.deps import get_auth_config, get_connection, get_transaction

pytestmark = pytest.mark.integration

EMAIL = "login-test@velodrome.test"
PASSWORD = "Test-pass-1"
# Made with werkzeug 2.2.3, generate_password_hash(method="sha256"): the old app's format.
OLD_SHA256 = "sha256$B63R29jHvne44LcP$3807ee22c8e236e0880aa1885b29fc75615970395b04f09e04474824297c92ff"


@pytest.fixture
def client(rollback_conn, monkeypatch):
    monkeypatch.setattr(auth, "REFUSAL_SECONDS", 0)

    @contextmanager
    def transaction():
        with rollback_conn.begin_nested():
            yield rollback_conn

    app = create_app()
    app.dependency_overrides[get_connection] = lambda: rollback_conn
    app.dependency_overrides[get_transaction] = lambda: transaction
    app.dependency_overrides[get_auth_config] = lambda: AuthConfig(secret_key="integration-test-key-0123456789abcdef")
    return TestClient(app)


def add_user(conn, password, status="active"):
    user = {"username": "Login Test", "email": EMAIL, "password": password, "role": "coach", "status": status}
    conn.execute(text(INSERT_USER_SQL), user)


def stored_hash(conn):
    return conn.execute(text("SELECT password FROM dbo.users WHERE email = :email"), {"email": EMAIL}).scalar_one()


def login(client, email=EMAIL, password=PASSWORD):
    return client.post("/api/auth/login", json={"email": email, "password": password})


@contextmanager
def acting_as_reader(conn):
    conn.execute(text("EXECUTE AS USER = 'login_test_reader'"))
    try:
        yield
    finally:
        conn.execute(text("REVERT"))


def test_coach_with_an_old_hash_signs_in_and_gets_a_new_hash(client, rollback_conn):
    add_user(rollback_conn, OLD_SHA256)
    response = login(client)
    assert response.status_code == 200
    assert stored_hash(rollback_conn).startswith("$argon2id$")

    headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
    user = client.get("/api/auth/me", headers=headers).json()
    assert user == response.json()["user"]
    assert (user["name"], user["email"], user["role"]) == ("Login Test", EMAIL, "coach")
    assert login(client).status_code == 200


def test_a_password_changed_meanwhile_is_not_overwritten(rollback_conn):
    add_user(rollback_conn, OLD_SHA256)
    account, old_hash = find_login(rollback_conn, EMAIL)
    changed = hash_password("Another-pass-2")
    rollback_conn.execute(
        text("UPDATE dbo.users SET password = :new WHERE email = :email"), {"new": changed, "email": EMAIL}
    )
    replace_password_hash(rollback_conn, account.id, old_hash, hash_password(PASSWORD))
    assert stored_hash(rollback_conn) == changed


def test_pending_account_is_refused(client, rollback_conn):
    add_user(rollback_conn, hash_password(PASSWORD), status="pending")
    assert login(client).status_code == 403


@pytest.mark.parametrize("other_spelling", ["login\x00-test@velodrome.test", "\uff4cogin-test@velodrome.test"])
def test_an_email_that_only_sql_server_finds_equal_is_unknown(client, rollback_conn, other_spelling):
    add_user(rollback_conn, hash_password(PASSWORD))
    same = text("SELECT COUNT(*) FROM dbo.users WHERE email = :email")
    assert rollback_conn.execute(same, {"email": other_spelling}).scalar() == 1  # why the exact check exists
    assert login(client, email=other_spelling).status_code == 401
    assert login(client, email=EMAIL.upper()).status_code == 200


def test_read_only_login_signs_in_and_the_documented_grant_is_enough_to_store_the_hash(client, rollback_conn):
    add_user(rollback_conn, OLD_SHA256)
    rollback_conn.execute(text("CREATE USER login_test_reader WITHOUT LOGIN"))
    rollback_conn.execute(text("ALTER ROLE db_datareader ADD MEMBER login_test_reader"))  # the VM login's rights
    with acting_as_reader(rollback_conn):
        assert login(client).status_code == 200
    assert stored_hash(rollback_conn) == OLD_SHA256

    rollback_conn.execute(text("GRANT UPDATE ON dbo.users (password) TO login_test_reader"))
    with acting_as_reader(rollback_conn):
        assert login(client).status_code == 200
    assert stored_hash(rollback_conn).startswith("$argon2id$")
