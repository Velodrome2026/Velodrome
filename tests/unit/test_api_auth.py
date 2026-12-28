import logging
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from threading import Lock
from types import SimpleNamespace

import pytest
import uvicorn
from argon2.exceptions import HashingError
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError, ProgrammingError

from velodrome.accounts.config import AuthConfig
from velodrome.accounts.passwords import hash_password, verify_password
from velodrome.accounts.tokens import TOKEN_SECONDS, create_token
from velodrome.accounts.users import ACCOUNT_BY_ID_SQL, LOGIN_SQL, REPLACE_HASH_SQL
from velodrome.api import __main__ as start_command
from velodrome.api import auth
from velodrome.api.contract import SAMPLE_HEADER
from velodrome.api.deps import MAX_READ_CONNECTIONS, get_auth_config, get_connection, get_transaction

KEY = "unit-test-signing-key-0123456789abcdef"
PASSWORD = "Test-pass-1"
ARGON2 = hash_password(PASSWORD)
# Made with werkzeug 2.2.3, as in test_passwords.py: the old app's format.
OLD_SHA256 = "sha256$B63R29jHvne44LcP$3807ee22c8e236e0880aa1885b29fc75615970395b04f09e04474824297c92ff"


def user_row(**over):
    base = {
        "id": 7,
        "email": "coach@velodrome.test",
        "name": "Test Coach",
        "role": "coach",
        "status": "active",
        "password_hash": ARGON2,
    }
    return base | over


class FakeResult:
    def __init__(self, row):
        self.row = row

    def mappings(self):
        return self

    def one_or_none(self):
        return self.row


class FakeDb:
    """dbo.users in memory; answers the three statements the sign-in uses. `can_write` False is the VM's login."""

    def __init__(self, *rows, can_write=True):
        self.rows = {row["id"]: row for row in rows}
        self.can_write = can_write
        self.committed = 0

    def execute(self, statement, params):
        if statement is LOGIN_SQL:
            return FakeResult(next((r for r in self.rows.values() if r["email"].lower() == params["email"]), None))
        if statement is ACCOUNT_BY_ID_SQL:
            row = self.rows.get(params["id"])
            return FakeResult(row and {k: v for k, v in row.items() if k != "password_hash"})
        assert statement is REPLACE_HASH_SQL
        if not self.can_write:
            raise ProgrammingError(str(statement), params, Exception("The UPDATE permission was denied"))
        row = self.rows[params["id"]]
        if row["password_hash"] == params["old_hash"]:
            row["password_hash"] = params["new_hash"]
        return None

    @contextmanager
    def begin(self):
        yield self
        self.committed += 1


@pytest.fixture
def sign_in(make_client, monkeypatch):
    """Build a client on a FakeDb. Refusals don't wait, to keep the tests fast."""
    monkeypatch.setattr(auth, "REFUSAL_SECONDS", 0)

    def make(db):
        client = make_client(lambda: db)
        client.app.dependency_overrides[get_transaction] = lambda: db.begin
        client.app.dependency_overrides[get_auth_config] = lambda: AuthConfig(secret_key=KEY)
        return client

    return make


def login(client, email="coach@velodrome.test", password=PASSWORD, **kwargs):
    return client.post("/api/auth/login", json={"email": email, "password": password}, **kwargs)


def me(client, token):
    return client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})


# --- Signing in


def test_login_returns_the_user_and_a_token_that_names_them(sign_in):
    client = sign_in(FakeDb(user_row()))
    response = login(client)
    assert response.status_code == 200
    body = response.json()
    user = {"user_id": 7, "name": "Test Coach", "email": "coach@velodrome.test", "role": "coach"}
    assert body == {"access_token": body["access_token"], "expires_in_seconds": TOKEN_SECONDS, "user": user}
    current = me(client, body["access_token"])
    assert current.status_code == 200
    assert current.json() == user
    assert SAMPLE_HEADER not in response.headers and SAMPLE_HEADER not in current.headers


def test_account_without_a_name_shows_its_email(sign_in):
    assert login(sign_in(FakeDb(user_row(name=None)))).json()["user"]["name"] == "coach@velodrome.test"


def test_email_ignores_upper_and_lower_case(sign_in):
    assert login(sign_in(FakeDb(user_row())), email="Coach@Velodrome.TEST").status_code == 200


def test_wrong_password_and_unknown_email_get_the_same_answer(sign_in):
    client = sign_in(FakeDb(user_row()))
    wrong, unknown = login(client, password="wrong"), login(client, email="nobody@velodrome.test")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json() == {"detail": "Wrong email or password."}
    assert set(wrong.headers) == set(unknown.headers)


@pytest.mark.parametrize("stored", [None, ARGON2, OLD_SHA256])
def test_a_refusal_is_never_quicker_whatever_the_account(sign_in, monkeypatch, stored):
    client = sign_in(FakeDb(*([user_row(password_hash=stored)] if stored else [])))
    monkeypatch.setattr(auth, "REFUSAL_SECONDS", 0.15)
    started = time.perf_counter()
    assert login(client, password="wrong").status_code == 401
    assert time.perf_counter() - started > 0.14


def test_pending_user_learns_it_only_with_the_right_password(sign_in):
    db = FakeDb(user_row(status="pending", password_hash=OLD_SHA256))
    client = sign_in(db)
    assert login(client, password="wrong").json() == {"detail": "Wrong email or password."}
    response = login(client)
    assert response.status_code == 403
    assert response.json() == {"detail": "Your account is waiting for an admin's approval."}
    assert db.rows[7]["password_hash"] == OLD_SHA256  # not signed in, so nothing is written


def test_deactivated_user_learns_it_only_with_the_right_password(sign_in):
    client = sign_in(FakeDb(user_row(status="inactive")))
    assert login(client, password="wrong").json() == {"detail": "Wrong email or password."}
    response = login(client)
    assert response.status_code == 403
    assert response.json() == {"detail": "Your account is deactivated. Ask an admin."}


# --- Replacing old hashes


def test_old_hash_is_replaced_at_sign_in_and_the_password_still_works(sign_in):
    db = FakeDb(user_row(password_hash=OLD_SHA256))
    client = sign_in(db)
    assert login(client).status_code == 200
    assert db.committed == 1
    assert db.rows[7]["password_hash"].startswith("$argon2id$")
    assert verify_password(db.rows[7]["password_hash"], PASSWORD)
    assert login(client).status_code == 200
    assert db.committed == 1  # a current hash is left alone


def test_a_failed_password_never_writes(sign_in):
    db = FakeDb(user_row(password_hash=OLD_SHA256))
    assert login(sign_in(db), password="wrong").status_code == 401
    assert db.committed == 0
    assert db.rows[7]["password_hash"] == OLD_SHA256


def test_read_only_database_does_not_stop_the_sign_in(sign_in, caplog):
    db = FakeDb(user_row(password_hash=OLD_SHA256), can_write=False)
    assert login(sign_in(db)).status_code == 200
    assert db.rows[7]["password_hash"] == OLD_SHA256
    assert "Could not store a new password hash for user 7" in caplog.text
    assert "permission was denied" in caplog.text


def test_a_hashing_failure_does_not_stop_the_sign_in(sign_in, monkeypatch, caplog):
    def out_of_memory(password):
        raise HashingError("Memory allocation error")

    monkeypatch.setattr(auth, "hash_password", out_of_memory)
    assert login(sign_in(FakeDb(user_row(password_hash=OLD_SHA256)))).status_code == 200
    assert "Could not store a new password hash for user 7" in caplog.text


# --- Too many attempts


def test_too_many_failures_are_refused_even_with_the_right_password(sign_in):
    client = sign_in(FakeDb(user_row()))
    assert [login(client, password="wrong").status_code for _ in range(5)] == [401] * 5
    response = login(client, email="COACH@velodrome.test")
    assert response.status_code == 429
    assert response.json() == {"detail": "Too many attempts, try again later."}
    assert 0 < int(response.headers["retry-after"]) <= 15 * 60


def test_too_many_attempts_takes_as_long_as_a_refusal(sign_in, monkeypatch):
    client = sign_in(FakeDb(user_row()))
    for _ in range(5):
        login(client, password="wrong")
    monkeypatch.setattr(auth, "REFUSAL_SECONDS", 0.15)
    started = time.perf_counter()
    assert login(client).status_code == 429
    assert time.perf_counter() - started > 0.14


def test_signing_in_often_is_not_a_failure(sign_in):
    client = sign_in(FakeDb(user_row()))
    assert [login(client).status_code for _ in range(7)] == [200] * 7


def test_unknown_emails_are_limited_like_real_ones(sign_in):
    client = sign_in(FakeDb())
    statuses = [login(client, email="nobody@velodrome.test").status_code for _ in range(6)]
    assert statuses == [401] * 5 + [429]


def test_a_database_error_is_not_counted_as_a_failure(sign_in, monkeypatch):
    db = FakeDb(user_row())
    client = sign_in(db)

    def lost(statement, params):
        raise OperationalError(str(statement), params, Exception("connection lost"))

    with monkeypatch.context() as outage:
        outage.setattr(db, "execute", lost)
        assert [login(client).status_code for _ in range(6)] == [503] * 6
    assert login(client).status_code == 200


def test_behind_apache_the_visitors_own_address_counts_and_a_made_up_one_does_not(sign_in, monkeypatch):
    options = {}
    monkeypatch.setattr(uvicorn, "run", lambda app, **kwargs: options.update(kwargs))
    start_command.main(["--no-reload"])  # the VM's command, with the real server options
    config = uvicorn.Config(sign_in(FakeDb(user_row())).app, **options, log_config=None)
    config.load()
    apache = TestClient(config.loaded_app, client=("127.0.0.1", 50000))

    def attempt(forwarded_for, password="wrong"):
        return login(apache, password=password, headers={"X-Forwarded-For": forwarded_for}).status_code

    # Apache adds the real address at the end of whatever the visitor sent.
    assert [attempt(f"10.0.0.{i}, 203.0.113.5") for i in range(6)] == [401] * 5 + [429]
    assert attempt("198.51.100.7", password=PASSWORD) == 200  # the coach, from elsewhere


# --- The current user


def test_expired_token_says_so(sign_in):
    old = create_token(7, KEY, now=time.time() - TOKEN_SECONDS - 1)
    response = me(sign_in(FakeDb(user_row())), old)
    assert response.status_code == 401
    assert response.json() == {"detail": "Session expired."}


@pytest.mark.parametrize("header", [None, "Bearer", "Bearer abc", "Basic dmVsb2Ryb21lOng=", create_token(7, KEY)])
def test_missing_or_unusable_token_is_not_signed_in(sign_in, header):
    headers = {} if header is None else {"Authorization": header}
    response = sign_in(FakeDb(user_row())).get("/api/auth/me", headers=headers)
    assert response.status_code == 401
    assert response.json() == {"detail": "Not signed in."}
    assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize("rows", [[], [user_row(status="pending")]])
def test_a_valid_token_stops_working_when_the_account_is_gone_or_pending(sign_in, rows):
    response = me(sign_in(FakeDb(*rows)), create_token(7, KEY))
    assert response.status_code == 401
    assert response.json() == {"detail": "Not signed in."}


def test_role_comes_from_the_database_not_from_the_token(sign_in):
    db = FakeDb(user_row())
    client = sign_in(db)
    token = login(client).json()["access_token"]
    db.rows[7]["role"] = "guest"
    assert me(client, token).json()["role"] == "guest"


# --- Secrets stay out of replies and logs


@pytest.mark.parametrize(
    "body",
    [
        b'{"password": "hunter2-secret"}',
        b'{"email": "a@b.test", "password": ["hunter2-secret"]}',
        b'{"email": "a@b.test", "password": "hunter2-secret"',
        b'{"email": "a@b.test", "password": "hunter2-secret\\ud800"}',
        b'"hunter2-secret"',
        b'{"email": "a@b.test", "password": "' + b"hunter2-secret" * 100 + b'"}',
    ],
)
def test_a_malformed_request_is_never_repeated_in_the_reply(sign_in, body, caplog):
    client = sign_in(FakeDb())
    response = client.post("/api/auth/login", content=body, headers={"Content-Type": "application/json"})
    assert response.status_code == 422
    assert all(set(problem) == {"type", "loc", "msg"} for problem in response.json()["detail"])
    assert "hunter2" not in response.text + caplog.text


def test_no_password_token_or_email_in_the_logs(sign_in, caplog):
    caplog.set_level(logging.DEBUG)
    db = FakeDb(user_row(password_hash=OLD_SHA256), can_write=False)
    client = sign_in(db)
    token = login(client).json()["access_token"]
    me(client, token)
    me(client, token + "x")
    db.rows[7]["status"] = "pending"
    login(client)
    for _ in range(6):
        login(client, password="wrong-Pass-2")
    assert "user 7" in caplog.text  # the log was really captured
    for secret in (PASSWORD, "wrong-Pass-2", token, "coach@velodrome.test", OLD_SHA256, "$argon2id$", KEY):
        assert secret not in caplog.text


@pytest.mark.parametrize("key", ["", "short-secret"])
def test_missing_or_short_signing_key_is_a_503_that_shows_nothing(sign_in, monkeypatch, tmp_path, caplog, key):
    empty_file = tmp_path / ".env.test"
    empty_file.touch()
    monkeypatch.setenv("VELODROME_ENV_FILE", str(empty_file))  # not the developer's own .env
    monkeypatch.setenv("AUTH_SECRET_KEY", key)
    client = sign_in(FakeDb(user_row()))
    del client.app.dependency_overrides[get_auth_config]
    get_auth_config.cache_clear()
    response = login(client)
    assert response.status_code == 503
    assert response.json() == {"detail": "Server settings are incomplete"}
    assert "AUTH_SECRET_KEY" in caplog.text
    assert "short-secret" not in caplog.text


# --- Many requests at once


def test_a_refusal_gives_its_connection_back_before_it_waits(sign_in, monkeypatch):
    client = sign_in(FakeDb())
    events = []

    def connection():
        try:
            yield FakeDb()
        finally:
            events.append("connection closed")

    async def sleep(seconds):
        events.append("waited")

    client.app.dependency_overrides[get_connection] = connection
    monkeypatch.setattr(auth, "asyncio", SimpleNamespace(sleep=sleep))
    assert login(client).status_code == 401
    assert events == ["connection closed", "waited"]


def test_a_bad_token_takes_no_connection(sign_in):
    client = sign_in(FakeDb())
    client.app.dependency_overrides[get_connection] = lambda: pytest.fail("opened a connection")
    assert me(client, "abc").status_code == 401


def test_a_burst_never_holds_more_connections_than_the_limit(sign_in):
    client = sign_in(FakeDb())
    lock, holding, most = Lock(), 0, 0

    def connection():
        nonlocal holding, most
        with lock:
            holding += 1
            most = max(most, holding)
        try:
            time.sleep(0.01)
            yield FakeDb()
        finally:  # a refused request raises through here
            with lock:
                holding -= 1

    client.app.dependency_overrides[get_connection] = connection
    token = create_token(7, KEY)
    with client, ThreadPoolExecutor(40) as pool:  # `with client`: one event loop, as in the real server
        calls = [lambda: login(client).status_code, lambda: me(client, token).status_code] * 30
        statuses = [call.result() for call in [pool.submit(c) for c in calls]]
    assert set(statuses) == {401, 429}
    assert holding == 0
    assert most == MAX_READ_CONNECTIONS  # one limit shared by all routes
