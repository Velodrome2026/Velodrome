"""An admin manages accounts, on a real database.

Every test runs in a transaction that is rolled back, except the race: it needs two connections, so its rows are
really saved, and deleted at the end.
"""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from alembic import command
from sqlalchemy import text

from velodrome.accounts import manage
from velodrome.accounts.manage import NotAllowedError
from velodrome.accounts.passwords import hash_password
from velodrome.accounts.tokens import create_token
from velodrome.accounts.users import Account
from velodrome.api import auth
from velodrome.api.deps import get_current_user
from velodrome.db.migrate import alembic_config

pytestmark = pytest.mark.integration

PASSWORD = "Test-pass-1"
HASH = hash_password(PASSWORD)
ADMIN, USER = "manage-admin@velodrome.test", "manage-user@velodrome.test"

ADD_SQL = text("""
INSERT INTO dbo.users (username, email, password, created_on, role, status)
OUTPUT inserted.id
VALUES (:name, :email, :password, GETDATE(), :role, :status)
""")


def add(conn, email, role="coach", status="active", name="Test User"):
    values = {"name": name, "email": email, "password": HASH, "role": role, "status": status}
    return conn.execute(ADD_SQL, values).scalar_one()


def stored(conn, user_id):
    row = conn.execute(text("SELECT * FROM dbo.users WHERE id = :id"), {"id": user_id}).mappings().one_or_none()
    return row and dict(row)


@pytest.fixture
def api(api_client, auth_key, rollback_conn, monkeypatch):
    """Send a request as somebody: `api(user_id, "POST", "/5/activate")`. Without a path it asks who is signed in."""
    monkeypatch.setattr(auth, "REFUSAL_SECONDS", 0)
    monkeypatch.setattr(auth, "SIGNUP_SECONDS", 0)

    def send(user_id, method="GET", path=None, **body):
        address = "/api/auth/me" if path is None else f"/api/admin/users{path}"
        headers = {"Authorization": f"Bearer {create_token(user_id, auth_key)}"}
        return api_client.request(method, address, headers=headers, json=body or None)

    send.client = api_client
    return send


@pytest.fixture
def admin(rollback_conn):
    return add(rollback_conn, ADMIN, role="admin")


def login(api, email=USER):
    return api.client.post("/api/auth/login", json={"email": email, "password": PASSWORD})


def test_the_list_has_every_account_and_no_password(api, admin, rollback_conn):
    waiting = add(rollback_conn, USER, role="guest", status="pending", name=None)
    response = api(admin, path="")
    users = {user["user_id"]: user for user in response.json()}
    assert len(users) == rollback_conn.execute(text("SELECT COUNT(*) FROM dbo.users")).scalar()
    assert set(users[waiting]) == {"user_id", "name", "email", "role", "status", "created_on"}
    assert (users[waiting]["name"], users[waiting]["status"]) == (None, "pending")
    assert "argon2" not in response.text


def test_approve_with_a_role_and_then_sign_in(api, admin, rollback_conn):
    waiting = add(rollback_conn, USER, role="guest", status="pending")
    assert login(api).status_code == 403
    assert api(admin, "POST", f"/{waiting}/approve", role="coach").status_code == 204
    assert login(api).json()["user"]["role"] == "coach"
    assert api(admin, "POST", f"/{waiting}/approve", role="admin").status_code == 409
    assert api(admin, "POST", f"/{waiting}/reject").status_code == 409
    assert stored(rollback_conn, waiting)["role"] == "coach"


def test_a_rejected_person_can_ask_again(api, admin, rollback_conn):
    waiting = add(rollback_conn, USER, role="guest", status="pending")
    assert api(admin, "POST", f"/{waiting}/reject").status_code == 204
    assert stored(rollback_conn, waiting) is None
    assert api(admin, "POST", f"/{waiting}/reject").status_code == 404
    request = {"name": "Noa Bar", "email": USER, "password": PASSWORD}
    assert api.client.post("/api/auth/signup", json=request).status_code == 202
    assert login(api).status_code == 403


def test_a_deactivated_user_is_out_at_the_next_request_and_comes_back_unchanged(api, admin, rollback_conn):
    user = add(rollback_conn, USER)
    before = stored(rollback_conn, user)
    assert api(user).status_code == 200
    assert api(admin, "POST", f"/{user}/deactivate").status_code == 204
    assert api(user).status_code == 401
    refused = login(api)
    assert (refused.status_code, refused.json()["detail"]) == (403, "Your account is deactivated. Ask an admin.")
    assert api(admin, "POST", f"/{user}/activate").status_code == 204
    assert stored(rollback_conn, user) == before
    assert login(api).status_code == 200


def test_signing_up_does_not_bring_a_deactivated_account_back(api, admin, rollback_conn):
    user = add(rollback_conn, USER, status="inactive")
    before = stored(rollback_conn, user)
    request = {"name": "Noa Bar", "email": USER, "password": "Another-pass-2"}
    assert api.client.post("/api/auth/signup", json=request).status_code == 202
    assert stored(rollback_conn, user) == before


def test_a_role_change_works_on_the_next_request(api, admin, rollback_conn):
    other = add(rollback_conn, USER, role="admin")
    assert api(other, path="").status_code == 200
    assert api(admin, "PATCH", f"/{other}", role="coach").status_code == 204
    assert api(other, path="").status_code == 403
    assert api(other).json()["role"] == "coach"


def test_an_edit_changes_only_what_was_sent(api, admin, rollback_conn):
    user = add(rollback_conn, USER, name=None)
    before = stored(rollback_conn, user)
    assert api(admin, "PATCH", f"/{user}", role="guest").status_code == 204
    assert stored(rollback_conn, user) == before | {"role": "guest"}
    new = "manage-new@velodrome.test"
    assert api(admin, "PATCH", f"/{user}", name="Noa Bar", email=new).status_code == 204
    assert stored(rollback_conn, user) == before | {"role": "guest", "username": "Noa Bar", "email": new}
    assert login(api, new).status_code == 200


def test_a_taken_email_changes_nothing(api, admin, rollback_conn):
    user = add(rollback_conn, USER)
    before = stored(rollback_conn, user)
    response = api(admin, "PATCH", f"/{user}", name="New Name", email=ADMIN.upper())
    assert response.status_code == 409
    assert stored(rollback_conn, user) == before


def test_the_last_active_admin_stays(api, admin, rollback_conn):
    others = text("UPDATE dbo.users SET status = 'inactive' WHERE role = 'admin' AND id <> :id")
    rollback_conn.execute(others, {"id": admin})
    before = stored(rollback_conn, admin)
    assert api(admin, "PATCH", f"/{admin}", role="coach").status_code == 409
    assert api(admin, "POST", f"/{admin}/deactivate").status_code == 409
    assert stored(rollback_conn, admin) == before
    second = add(rollback_conn, USER, role="admin")
    assert api(admin, "POST", f"/{admin}/deactivate").status_code == 204
    assert api(second, "PATCH", f"/{second}", role="guest").status_code == 409


def test_a_stale_admin_check_is_repeated_in_the_transaction(api, admin, rollback_conn):
    """As when another admin demotes this one while their change waits for its turn."""
    actor = add(rollback_conn, USER, role="coach")
    stale = Account(id=actor, email=USER, name="Test User", role="admin", status="active")
    api.client.app.dependency_overrides[get_current_user] = lambda: stale
    before = stored(rollback_conn, admin)
    assert api(actor, "PATCH", f"/{admin}", role="coach").status_code == 403
    assert api(actor, "POST", f"/{admin}/deactivate").status_code == 403
    assert stored(rollback_conn, admin) == before


def test_a_request_with_items_from_the_old_site_says_why_it_cannot_be_rejected(api, admin, rollback_conn):
    waiting = add(rollback_conn, USER, role="guest", status="pending")
    old_pin = text("INSERT INTO dbo.pinned_cyclists (user_id, pinned_ids) VALUES (:id, '[]')")
    rollback_conn.execute(old_pin, {"id": waiting})
    response = api(admin, "POST", f"/{waiting}/reject")
    assert response.status_code == 409
    assert "old site" in response.json()["detail"]
    assert stored(rollback_conn, waiting)["status"] == "pending"


def test_the_documented_grants_are_needed_and_enough(api, admin, rollback_conn, acting_as_reader):
    user = add(rollback_conn, USER)
    waiting = [add(rollback_conn, f"manage-{n}@velodrome.test", role="guest", status="pending") for n in range(2)]
    changes = [
        ("PATCH", f"/{user}", {"name": "New", "email": "manage-new@velodrome.test", "role": "guest"}),
        ("POST", f"/{user}/deactivate", {}),
        ("POST", f"/{user}/activate", {}),
        ("POST", f"/{waiting[0]}/approve", {"role": "coach"}),
        ("POST", f"/{waiting[1]}/reject", {}),
    ]

    def statuses():
        with acting_as_reader():
            assert api(admin, path="").status_code == 200
            return [api(admin, method, path, **body).status_code for method, path, body in changes]

    assert statuses() == [503] * 5
    rollback_conn.execute(text("GRANT UPDATE ON dbo.users (username, email, role, status) TO test_reader"))
    rollback_conn.execute(text("GRANT DELETE ON dbo.users TO test_reader"))
    assert statuses() == [204] * 5


def test_downgrading_keeps_inactive_accounts_out_and_upgrading_allows_them_again(rollback_conn):
    user = add(rollback_conn, USER, status="inactive")
    config = alembic_config()
    config.attributes["connection"] = rollback_conn
    command.downgrade(config, "0005_accounts_saved_items")
    assert stored(rollback_conn, user)["status"] == "pending"
    command.upgrade(config, "0006_inactive_accounts")
    rollback_conn.execute(text("UPDATE dbo.users SET status = 'inactive' WHERE id = :id"), {"id": user})


def test_two_admins_who_demote_each_other_at_once_leave_one(importer_engine, monkeypatch):
    """The other admins of the database are left out of the count, not changed."""
    emails = [f"manage-race-{uuid4().hex}@velodrome.test" for _ in range(2)]
    only_these = text(f"{manage.LOCK_ADMINS_SQL.text} AND u.email LIKE 'manage-race-%'")
    monkeypatch.setattr(manage, "LOCK_ADMINS_SQL", only_these)
    ready = Barrier(2)

    def demote(user_id):
        with importer_engine.begin() as conn:
            ready.wait(timeout=10)
            try:
                manage.update_account(conn, user_id, role="coach")
            except NotAllowedError:
                return False
            return True

    try:
        with importer_engine.begin() as conn:
            ids = [add(conn, email, role="admin") for email in emails]
        with ThreadPoolExecutor(2) as pool:
            assert sorted(pool.map(demote, ids)) == [False, True]
        with importer_engine.connect() as conn:
            assert sorted(stored(conn, user_id)["role"] for user_id in ids) == ["admin", "coach"]
    finally:
        with importer_engine.begin() as conn:
            for email in emails:
                conn.execute(text("DELETE FROM dbo.users WHERE email = :email"), {"email": email})
