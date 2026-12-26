"""POST /api/auth/signup on a fake database. The real one is in tests/integration/test_signup_db.py."""

import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from threading import Lock

import pytest
from argon2.exceptions import HashingError
from sqlalchemy.exc import IntegrityError, OperationalError

from velodrome.accounts.limiter import MAX_PER_EMAIL_AND_ADDRESS, MAX_SIGNUPS_PER_ADDRESS, MAX_SIGNUPS_PER_EMAIL
from velodrome.accounts.passwords import verify_password
from velodrome.accounts.requests import ADD_REQUEST_SQL
from velodrome.accounts.users import LOGIN_SQL
from velodrome.api import auth
from velodrome.api.contract import SAMPLE_HEADER
from velodrome.api.deps import get_auth_config, get_transaction

PASSWORD = "Test-pass-1"
NEW = {"name": "Noa Bar", "email": "noa@velodrome.test", "password": PASSWORD}


class FakeUsers:
    """dbo.users as far as sign-up uses it: an insert that the unique email can refuse."""

    def __init__(self, *emails):
        self.rows = [{"email": email, "name": "Old", "password_hash": "old"} for email in emails]
        self.fails_with = None  # an error when inserting
        self.commit_fails = False

    def execute(self, statement, params):
        if statement is LOGIN_SQL:
            return self
        assert statement is ADD_REQUEST_SQL
        if self.fails_with:
            raise self.fails_with
        if params["email"] in [row["email"] for row in self.rows]:
            message = f"Violation of UNIQUE KEY key 'UQ_users_email'. The duplicate value is ({params['email']})."
            raise IntegrityError(str(statement), params, Exception(message))
        self.rows.append(dict(params))

    def mappings(self):
        return self

    def one_or_none(self):
        return None

    @contextmanager
    def begin(self):
        yield self
        if self.commit_fails:
            raise OperationalError("COMMIT", None, Exception("connection lost"))


@pytest.fixture
def open_client(make_client, monkeypatch):
    """Build a client on a FakeUsers. Answers don't wait, to keep the tests fast."""
    monkeypatch.setattr(auth, "REFUSAL_SECONDS", 0)
    monkeypatch.setattr(auth, "SIGNUP_SECONDS", 0)

    def make(db):
        client = make_client(lambda: db)
        client.app.dependency_overrides[get_transaction] = lambda: db.begin
        client.app.dependency_overrides[get_auth_config] = lambda: None
        return client

    return make


def sign_up(client, **over):
    body = json.dumps(NEW | over)  # escapes everything outside ASCII, so half a character can be sent too
    return client.post("/api/auth/signup", content=body, headers={"Content-Type": "application/json"})


def test_a_request_is_saved_with_a_trimmed_name_a_normalized_email_and_a_hash(open_client):
    db = FakeUsers()
    response = sign_up(open_client(db), name="  Noa Bar ", email=" Noa@Velodrome.TEST ")
    assert (response.status_code, response.json()) == (202, None)
    assert SAMPLE_HEADER not in response.headers
    (row,) = db.rows
    assert (row["name"], row["email"]) == ("Noa Bar", "noa@velodrome.test")
    assert verify_password(row["password_hash"], PASSWORD)


def test_a_taken_email_gets_exactly_the_same_answer_and_changes_nothing(open_client):
    db = FakeUsers("taken@velodrome.test")
    before = [dict(row) for row in db.rows]
    client = open_client(db)
    taken = sign_up(client, email="Taken@velodrome.test")
    assert db.rows == before
    new = sign_up(client)
    assert (taken.status_code, taken.content, taken.headers) == (new.status_code, new.content, new.headers)


@pytest.mark.parametrize("email", ["taken@velodrome.test", "new@velodrome.test"])
def test_the_password_is_hashed_and_the_answer_held_back_for_every_email(open_client, monkeypatch, email):
    hashed = []
    monkeypatch.setattr(auth, "hash_password", lambda password: hashed.append(password) or "hash")
    client = open_client(FakeUsers("taken@velodrome.test"))
    monkeypatch.setattr(auth, "SIGNUP_SECONDS", 0.15)
    started = time.perf_counter()
    assert sign_up(client, email=email).status_code == 202
    assert time.perf_counter() - started > 0.14
    assert hashed == [PASSWORD]


def test_a_role_status_or_id_in_the_request_has_no_effect(open_client):
    db = FakeUsers()
    assert sign_up(open_client(db), role="admin", status="active", id=1).status_code == 202
    assert set(db.rows[0]) == {"name", "email", "password_hash"}
    assert "'guest', 'pending'" in str(ADD_REQUEST_SQL)


@pytest.mark.parametrize("method", ["GET", "PUT", "DELETE"])
def test_nothing_can_be_listed_or_changed_here(open_client, method):
    assert open_client(FakeUsers()).request(method, "/api/auth/signup").status_code in (404, 405)


# --- What can't be saved


@pytest.mark.parametrize(
    ("over", "message"),
    [
        ({"name": "  "}, "Enter your name."),
        ({"name": "a" * 81}, "name is too long"),
        ({"name": "Ren\u00e9"}, "can't be saved"),
        ({"name": "\u05e0\u05d5\u05e2\u05d4 \U0001f6b4"}, "can't be saved"),
        ({"name": "Noa\x00Bar"}, "can't be saved"),
        ({"email": ""}, "valid email"),
        ({"email": "noa"}, "valid email"),
        ({"email": "noa bar@velodrome.test"}, "valid email"),
        ({"email": "\u05e0\u05d5\u05e2\u05d4@velodrome.test"}, "valid email"),
        ({"email": "\uff4eoa@velodrome.test"}, "valid email"),
        ({"email": "noa@velodrome.test\x00"}, "valid email"),
        # What a shell would run, or read as an option, when an admin pastes the address.
        ({"email": "a$(calc)@velodrome.test"}, "valid email"),
        ({"email": "a;calc@velodrome.test"}, "valid email"),
        ({"email": "a`calc`@velodrome.test"}, "valid email"),
        ({"email": "a|calc@velodrome.test"}, "valid email"),
        ({"email": "a&calc@velodrome.test"}, "valid email"),
        ({"email": "a'b@velodrome.test"}, "valid email"),
        ({"email": "-x@velodrome.test"}, "valid email"),
        ({"email": "noa@$(calc).test"}, "valid email"),
        ({"email": "noa@-velodrome.test"}, "valid email"),
        ({"email": "noa@velodrome.test@x.test"}, "valid email"),
        ({"email": "a" * 240 + "@velodrome.test"}, "email address is too long"),
        ({"password": "1234567"}, "at least 8"),
        ({"password": "a" * 201}, "up to 200"),
        ({"password": "\ud800aaaaaaaaa"}, "can't be used"),
    ],
)
def test_a_mistake_is_explained_in_a_sentence_and_nothing_is_saved(open_client, over, message):
    db = FakeUsers()
    response = sign_up(open_client(db), **over)
    assert response.status_code == 422
    assert message in response.json()["detail"]
    assert db.rows == []


@pytest.mark.parametrize("over", [
    {"name": "\u05e0\u05d5\u05e2\u05d4 \u05d1\u05e8-\u05dc\u05d1"}, {"name": "a" * 80}, {"password": "a" * 200},
    {"password": "12345678"}, {"password": "\u05e1\u05d9\u05e1\u05de\u05d4 \U0001f6b4 1"},
    {"email": "a" * 239 + "@velodrome.test"}, {"email": "noa.bar-lev_1@velodrome.test"},
    {"email": "Noa+team@Cycling-Team.co.test"}, {"email": "_noa@velodrome.test"}, {"email": "7noa@7velodrome.test"},
])
def test_hebrew_names_any_password_and_the_longest_values_are_accepted(open_client, over):
    assert sign_up(open_client(FakeUsers()), **over).status_code == 202


# --- Failures


def test_a_database_failure_is_a_503_and_never_a_success(open_client):
    db = FakeUsers()
    client = open_client(db)
    db.fails_with = OperationalError("INSERT", None, Exception("connection lost"))
    assert sign_up(client).status_code == 503
    db.fails_with = IntegrityError("INSERT", None, Exception("conflicted with the CHECK constraint 'CK_users_role'"))
    assert sign_up(client).status_code == 503


def test_a_hashing_failure_is_a_503_and_saves_and_logs_nothing_secret(open_client, monkeypatch, caplog):
    def out_of_memory(password):
        raise HashingError("Memory allocation error")

    db = FakeUsers()
    client = open_client(db)
    monkeypatch.setattr(auth, "hash_password", out_of_memory)
    response = sign_up(client)
    assert (response.status_code, response.json()) == (503, {"detail": "The server is busy, try again later."})
    assert db.rows == []
    assert "Memory allocation error" in caplog.text
    assert PASSWORD not in caplog.text and NEW["email"] not in caplog.text


def test_the_answer_waits_for_the_commit(open_client):
    db = FakeUsers()
    db.commit_fails = True
    response = sign_up(open_client(db))
    assert (response.status_code, response.json()) == (503, {"detail": "Database unavailable"})


def test_no_name_email_password_or_hash_in_the_logs(open_client, caplog):
    caplog.set_level(logging.DEBUG)
    db = FakeUsers("taken@velodrome.test")
    client = open_client(db)
    sign_up(client)
    sign_up(client, email="taken@velodrome.test")
    db.fails_with = OperationalError("INSERT", dict(NEW), Exception("connection lost"))
    sign_up(client)
    assert "connection lost" in caplog.text  # the log was really captured
    for secret in (PASSWORD, "$argon2id$", "noa@velodrome.test", "taken@velodrome.test", "Noa Bar"):
        assert secret not in caplog.text


# --- Too many requests


@pytest.mark.parametrize("email", ["taken@velodrome.test", "new@velodrome.test"])
def test_too_many_requests_for_one_email_are_refused_whether_or_not_it_is_known(open_client, email):
    client = open_client(FakeUsers("taken@velodrome.test"))
    assert [sign_up(client, email=email).status_code for _ in range(MAX_SIGNUPS_PER_EMAIL)] == [202] * 5
    response = sign_up(client, email=email.upper())
    assert (response.status_code, response.json()) == (429, {"detail": "Too many requests, try again later."})
    assert 0 < int(response.headers["retry-after"]) <= 15 * 60


def test_mistakes_do_not_count_as_requests(open_client):
    client = open_client(FakeUsers())
    assert {sign_up(client, password="short").status_code for _ in range(6)} == {422}
    assert sign_up(client).status_code == 202


def test_sign_ups_and_sign_ins_have_separate_limits(open_client, monkeypatch):
    monkeypatch.setattr(auth, "hash_password", lambda password: "hash")
    client = open_client(FakeUsers())

    def fail_to_sign_in():
        return client.post("/api/auth/login", json={"email": NEW["email"], "password": PASSWORD}).status_code

    for i in range(MAX_SIGNUPS_PER_ADDRESS):
        assert sign_up(client, email=f"user{i}@velodrome.test").status_code == 202
    assert sign_up(client).status_code == 429
    assert [fail_to_sign_in() for _ in range(MAX_PER_EMAIL_AND_ADDRESS + 1)] == [401] * 5 + [429]

    client = open_client(FakeUsers())
    assert [fail_to_sign_in() for _ in range(6)] == [401] * 5 + [429]
    assert sign_up(client).status_code == 202


def test_a_burst_never_hashes_more_than_the_limit_and_waits_without_a_turn(open_client, monkeypatch):
    lock, hashing, most = Lock(), 0, 0

    def hash_slowly(password):
        nonlocal hashing, most
        with lock:
            hashing += 1
            most = max(most, hashing)
        time.sleep(0.02)
        with lock:
            hashing -= 1
        return "hash"

    client = open_client(FakeUsers())
    monkeypatch.setattr(auth, "hash_password", hash_slowly)
    monkeypatch.setattr(auth, "SIGNUP_SECONDS", 0.5)
    started = time.perf_counter()
    with client, ThreadPoolExecutor(20) as pool:  # `with client`: one event loop, as in the real server
        calls = [pool.submit(sign_up, client, email=f"user{i}@velodrome.test") for i in range(20)]
        assert {call.result().status_code for call in calls} == {202}
    assert most == auth.MAX_SIGNUPS_AT_ONCE
    assert time.perf_counter() - started < 1.5  # 2.5 s if each kept its turn while it waits
