"""Migration 0005 (accounts and saved items) and the seed users, on a real database.

Every test runs in a transaction that is rolled back.
"""

import importlib.util

import pytest
from alembic import command
from sqlalchemy import bindparam, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from velodrome.accounts.passwords import hash_password, verify_password
from velodrome.accounts.seed import SEED_USERS, seed_users
from velodrome.db.migrate import MIGRATIONS_DIR, alembic_config

pytestmark = pytest.mark.integration

BEFORE = "0004_roster_dev_2024_2026"


def _migrate(conn, direction, rev):
    """Run a migration on this connection, inside its transaction (rolled back by the test)."""
    config = alembic_config()
    config.attributes["connection"] = conn
    getattr(command, direction)(config, rev)


def _users_by_email(conn, emails):
    rows = conn.execute(
        text("SELECT email, role, status FROM dbo.users WHERE email IN :emails").bindparams(
            bindparam("emails", expanding=True)
        ),
        {"emails": emails},
    ).mappings().all()
    return {r["email"]: (r["role"], r["status"]) for r in rows}


def _migration_0005():
    path = MIGRATIONS_DIR / "versions" / "0005_accounts_saved_items.py"
    spec = importlib.util.spec_from_file_location("migration_0005", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _add_user(conn, email="accounts-test@velodrome.test", role="coach", **extra):
    columns = {"email": email, "password": "x", "role": role, **extra}
    names = ", ".join(columns)
    binds = ", ".join(f":{k}" for k in columns)
    return conn.execute(
        text(f"INSERT INTO dbo.users ({names}) OUTPUT inserted.id VALUES ({binds})"), columns
    ).scalar_one()


def test_existing_roles_are_cleaned_and_every_user_has_a_status(rollback_conn):
    rows = rollback_conn.execute(text("SELECT role, status FROM dbo.users")).mappings().all()
    assert {r["role"] for r in rows} <= {"admin", "coach", "guest"}
    assert {r["status"] for r in rows} <= {"pending", "active"}


def test_new_user_is_active_by_default(rollback_conn):
    user_id = _add_user(rollback_conn)
    status = rollback_conn.execute(text("SELECT status FROM dbo.users WHERE id = :id"), {"id": user_id}).scalar()
    assert status == "active"


@pytest.mark.parametrize("extra", [{"role": "gues"}, {"role": "pending"}, {"status": "disabled"}])
def test_unknown_role_or_status_is_refused(rollback_conn, extra):
    with pytest.raises(IntegrityError):
        _add_user(rollback_conn, **({"role": "coach"} | extra))


def test_email_holds_254_characters_and_stays_unique_ignoring_case(rollback_conn):
    long_email = "a" * 239 + "@velodrome.test"
    assert len(long_email) == 254
    _add_user(rollback_conn, email=long_email)
    _add_user(rollback_conn, email="Same@velodrome.test")
    with pytest.raises(IntegrityError):
        _add_user(rollback_conn, email="same@VELODROME.test")


def test_charts_are_one_row_each_with_a_unique_name_per_user(rollback_conn):
    user_id = _add_user(rollback_conn)
    insert = text("INSERT INTO dbo.user_charts (user_id, name, definition) VALUES (:u, :n, :d)")
    rollback_conn.execute(insert, {"u": user_id, "n": "Power 5min", "d": '{"type": "line"}'})
    rollback_conn.execute(insert, {"u": user_id, "n": "Climb", "d": '{"type": "bar"}'})
    with pytest.raises(IntegrityError):
        rollback_conn.execute(insert, {"u": user_id, "n": "Climb", "d": "{}"})


def test_view_definition_must_be_json(rollback_conn):
    user_id = _add_user(rollback_conn)
    with pytest.raises(IntegrityError):
        rollback_conn.execute(
            text("INSERT INTO dbo.user_views (user_id, name, definition) VALUES (:u, 'Main', 'not json')"),
            {"u": user_id},
        )


def test_deleting_a_user_deletes_their_saved_items(rollback_conn, test_cyclist):
    user_id = _add_user(rollback_conn)
    params = {"u": user_id, "c": test_cyclist}
    rollback_conn.execute(text("INSERT INTO dbo.user_charts (user_id, name, definition) VALUES (:u, 'a', '{}')"),
                          params)
    rollback_conn.execute(text("INSERT INTO dbo.user_views (user_id, name, definition) VALUES (:u, 'a', '[]')"), params)
    rollback_conn.execute(text("INSERT INTO dbo.user_pinned_cyclists (user_id, cyclist_id) VALUES (:u, :c)"), params)
    rollback_conn.execute(text("DELETE FROM dbo.users WHERE id = :u"), params)
    for table in ("user_charts", "user_views", "user_pinned_cyclists"):
        left = rollback_conn.execute(text(f"SELECT COUNT(*) FROM dbo.{table} WHERE user_id = :u"), params).scalar()
        assert left == 0, table


def test_old_pin_lists_become_one_row_per_existing_rider_and_rerunning_adds_nothing(rollback_conn, test_cyclist):
    user_id = _add_user(rollback_conn)
    rollback_conn.execute(
        text("INSERT INTO dbo.pinned_cyclists (user_id, pinned_ids) VALUES (:u, :ids)"),
        {"u": user_id, "ids": f'["{test_cyclist}", "{test_cyclist}", "999999999", "abc"]'},
    )
    rollback_conn.execute(  # a broken list is skipped, not fatal
        text("INSERT INTO dbo.pinned_cyclists (user_id, pinned_ids) VALUES (:u, '[1, 2')"), {"u": user_id}
    )
    carry_over = text(_migration_0005().CARRY_OVER_PINS_SQL)
    rollback_conn.execute(carry_over)
    rollback_conn.execute(carry_over)
    pins = rollback_conn.execute(
        text("SELECT cyclist_id FROM dbo.user_pinned_cyclists WHERE user_id = :u"), {"u": user_id}
    ).scalars().all()
    assert pins == [test_cyclist]


def test_seed_creates_one_user_per_role_and_resets_them_on_a_second_run(rollback_conn):
    seed_users(rollback_conn, hash_password("First-pass-1"))
    seed_users(rollback_conn, hash_password("Test-pass-1"))
    rows = rollback_conn.execute(
        text("SELECT email, role, status, password FROM dbo.users WHERE email LIKE 'seed-%@velodrome.test'")
    ).mappings().all()
    assert {(r["email"], r["role"], r["status"]) for r in rows} == {(u.email, u.role, u.status) for u in SEED_USERS}
    assert all(verify_password(r["password"], "Test-pass-1") for r in rows)


def test_downgrade_and_upgrade_again_clean_up_old_roles(rollback_conn):
    pending_id = _add_user(rollback_conn, email="was-pending@velodrome.test", role="guest", status="pending")
    _migrate(rollback_conn, "downgrade", BEFORE)
    assert rollback_conn.execute(text("SELECT COL_LENGTH(N'dbo.users', N'status')")).scalar() is None
    assert rollback_conn.execute(text("SELECT OBJECT_ID(N'dbo.user_charts', N'U')")).scalar() is None
    role = rollback_conn.execute(text("SELECT role FROM dbo.users WHERE id = :id"), {"id": pending_id}).scalar()
    assert role == "pending"  # what the old app expects
    _add_user(rollback_conn, email="typo@velodrome.test", role="gues")
    _add_user(rollback_conn, email="spaced@velodrome.test", role=" Admin ")

    _migrate(rollback_conn, "upgrade", "head")
    assert _users_by_email(
        rollback_conn, ["was-pending@velodrome.test", "typo@velodrome.test", "spaced@velodrome.test"]
    ) == {
        "was-pending@velodrome.test": ("guest", "pending"),
        "typo@velodrome.test": ("guest", "active"),
        "spaced@velodrome.test": ("admin", "active"),
    }


def test_role_check_is_exact_not_case_insensitive(rollback_conn):
    with pytest.raises(IntegrityError):
        _add_user(rollback_conn, role="Admin")


def test_downgrade_refuses_emails_the_old_column_cannot_hold(rollback_conn):
    _add_user(rollback_conn, email="a" * 30 + "@velodrome.test")  # 45 characters
    with pytest.raises(DBAPIError, match="50053"):
        _migrate(rollback_conn, "downgrade", BEFORE)
