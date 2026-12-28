"""The admin's routes without a database: what they answer and what they never do. The SQL is tested on a real one."""

import logging
from contextlib import contextmanager
from datetime import datetime

import pytest
from sqlalchemy.exc import IntegrityError, OperationalError

from velodrome.accounts import manage
from velodrome.accounts.requests import APPROVE_SQL, REJECT_SQL
from velodrome.accounts.users import Account
from velodrome.api.deps import get_current_user, get_transaction

ADMIN = Account(id=1, email="dana@velodrome.test", name="Dana Levi", role="admin", status="active")
HASH = "$argon2id$secret-hash"


def user_row(**over):
    return {"id": 7, "email": "noa@velodrome.test", "name": "Noa Bar", "role": "coach", "status": "active"} | over


class FakeDb:
    """One account, `row`, next to the active admins. Notes what is changed and whether it was committed."""

    def __init__(self, row=None, admin_ids=(1,), error=None):
        self.row, self.admin_ids, self.error = row, admin_ids, error
        self.changes = []
        self.committed = False
        self.rowcount = 0

    def execute(self, statement, params=None):
        if statement in (manage.LOCK_ACCOUNT_SQL, manage.ACCOUNTS_SQL, manage.LOCK_ADMINS_SQL):
            self.answer = list(self.admin_ids) if statement is manage.LOCK_ADMINS_SQL else [self.row]
            return self
        if self.error:
            raise self.error
        self.changes.append((statement, params))
        self.rowcount = int(self.row["status"] == "pending" or statement not in (APPROVE_SQL, REJECT_SQL))
        return self

    def mappings(self):
        return self

    def scalars(self):
        return self.answer

    def all(self):
        return self.answer

    def one_or_none(self):
        return self.answer[0]

    @contextmanager
    def begin(self):
        yield self
        self.committed = True


@pytest.fixture
def admin_client(make_client):
    def make(db):
        client = make_client(lambda: db)
        client.app.dependency_overrides[get_current_user] = lambda: ADMIN
        client.app.dependency_overrides[get_transaction] = lambda: db.begin
        return client

    return make


def test_the_list_has_no_password_even_if_a_query_returned_one(admin_client):
    row = user_row(name=None, created_on=datetime(2026, 12, 26, 9, 5), password=HASH)
    response = admin_client(FakeDb(row)).get("/api/admin/users")
    assert response.json() == [
        {
            "user_id": 7,
            "name": None,
            "email": "noa@velodrome.test",
            "role": "coach",
            "status": "active",
            "created_on": "2026-12-26T09:05:00",
        }
    ]


def test_no_query_of_the_admin_asks_for_a_password():
    statements = [str(value) for name, value in vars(manage).items() if name.endswith("_SQL")]
    assert len(statements) == 5
    assert not [s for s in statements if "password" in s.lower() or "*" in s]


def test_approve_and_reject_run_the_same_statements_as_the_command(admin_client):
    db = FakeDb(user_row(status="pending", role="guest"))
    client = admin_client(db)
    assert client.post("/api/admin/users/7/approve", json={"role": "coach"}).status_code == 204
    assert client.post("/api/admin/users/7/reject").status_code == 204
    email = "noa@velodrome.test"
    assert db.changes == [(APPROVE_SQL, {"email": email, "role": "coach"}), (REJECT_SQL, {"email": email})]
    assert db.committed


@pytest.mark.parametrize("body", [{}, {"role": "owner"}])
def test_approving_needs_a_known_role(admin_client, body):
    db = FakeDb(user_row(status="pending"))
    assert admin_client(db).post("/api/admin/users/7/approve", json=body).status_code == 422
    assert db.changes == []


def test_only_what_is_sent_changes_and_it_is_trimmed(admin_client):
    db = FakeDb(user_row(name=None))
    client = admin_client(db)
    assert client.patch("/api/admin/users/7", json={"role": "guest"}).status_code == 204
    body = {"name": " Noa ", "email": " Noa.B@Velodrome.TEST"}
    assert client.patch("/api/admin/users/7", json=body).status_code == 204
    assert [params for _, params in db.changes] == [
        {"id": 7, "name": None, "email": "noa@velodrome.test", "role": "guest"},
        {"id": 7, "name": "Noa", "email": "noa.b@velodrome.test", "role": "coach"},
    ]


@pytest.mark.parametrize("body", [{"name": "  "}, {"name": "x" * 81}, {"email": "noa"}, {"email": ""}])
def test_a_bad_name_or_email_is_answered_with_a_sentence(admin_client, body):
    db = FakeDb(user_row())
    response = admin_client(db).patch("/api/admin/users/7", json=body)
    assert response.status_code == 422
    assert isinstance(response.json()["detail"], str)
    assert db.changes == []


ACTIONS = [
    ("PATCH", "", {"role": "guest"}),
    ("POST", "/approve", {"role": "coach"}),
    ("POST", "/reject", None),
    ("POST", "/deactivate", None),
    ("POST", "/activate", None),
]


@pytest.mark.parametrize(("method", "action", "body"), ACTIONS)
def test_an_account_that_is_gone_is_a_404(admin_client, method, action, body):
    db = FakeDb(None)
    response = admin_client(db).request(method, f"/api/admin/users/7{action}", json=body)
    assert response.status_code == 404
    assert response.json() == {"detail": "This account doesn't exist any more."}
    assert not db.committed


@pytest.mark.parametrize(("method", "action", "body"), ACTIONS)
def test_a_request_is_only_decided_and_an_account_is_never_decided_again(admin_client, method, action, body):
    is_decision = action in ("/approve", "/reject")
    db = FakeDb(user_row(status="active" if is_decision else "pending"))
    assert admin_client(db).request(method, f"/api/admin/users/7{action}", json=body).status_code == 409
    assert not db.committed


@pytest.mark.parametrize(("method", "action", "body"), [ACTIONS[0], ACTIONS[3]])
def test_the_last_active_admin_stays(admin_client, method, action, body):
    row = user_row(id=ADMIN.id, role="admin")
    db = FakeDb(row, admin_ids=[ADMIN.id])
    response = admin_client(db).request(method, f"/api/admin/users/{ADMIN.id}{action}", json=body)
    assert response.status_code == 409
    assert "last active admin" in response.json()["detail"]
    assert not db.committed
    assert admin_client(FakeDb(row, admin_ids=[ADMIN.id, 7])).request(
        method, f"/api/admin/users/{ADMIN.id}{action}", json=body
    ).status_code == 204


def test_the_last_active_admin_can_still_be_renamed(admin_client):
    db = FakeDb(user_row(id=ADMIN.id, role="admin"), admin_ids=[ADMIN.id])
    body = {"name": "Noa Bar-Lev", "role": "admin"}
    assert admin_client(db).patch(f"/api/admin/users/{ADMIN.id}", json=body).status_code == 204


def test_a_taken_email_is_a_409_and_never_logged(admin_client, caplog):
    caplog.set_level(logging.DEBUG)
    error = IntegrityError("UPDATE", {}, Exception("UQ_users_email: the duplicate key value is (dana@velodrome.test)"))
    db = FakeDb(user_row(), error=error)
    response = admin_client(db).patch("/api/admin/users/7", json={"email": "dana@velodrome.test"})
    assert response.status_code == 409
    assert response.json() == {"detail": "Another account or request already uses this email."}
    assert "dana@velodrome.test" not in caplog.text
    assert not db.committed


def test_without_the_right_to_write_it_is_a_503(admin_client):
    error = OperationalError("UPDATE", {}, Exception("The UPDATE permission was denied"))
    assert admin_client(FakeDb(user_row(), error=error)).post("/api/admin/users/7/deactivate").status_code == 503


@pytest.mark.parametrize(("method", "action", "body"), ACTIONS)
def test_an_admin_who_lost_the_role_after_the_first_check_changes_nothing(admin_client, method, action, body):
    status = "pending" if action in ("/approve", "/reject") else "active"
    db = FakeDb(user_row(status=status), admin_ids=[2, 3])
    response = admin_client(db).request(method, f"/api/admin/users/7{action}", json=body)
    assert (response.status_code, response.json()) == (403, {"detail": "Only admins can do this."})
    assert db.changes == [] and not db.committed
