"""What an admin does with accounts on the Users page: list, edit, deactivate and activate them.

Requests for an account are decided in `requests.py`. Nothing here reads or changes a password, and nothing commits.
There is always an active admin: a change that could remove one first locks all of them, so two admins can't
demote each other at the same moment.
"""

from __future__ import annotations

from collections.abc import Sequence

from sqlalchemy import Connection, RowMapping, text
from sqlalchemy.exc import IntegrityError

from velodrome.accounts.users import Account, Role

ACCOUNTS_SQL = text("""
SELECT u.id, u.username AS name, u.email, u.role, u.status, u.created_on
FROM dbo.users AS u
ORDER BY CASE WHEN u.status = 'pending' THEN u.created_on END, COALESCE(u.username, u.email), u.id
""")

# UPDLOCK: nobody else can lock or change the row until this transaction ends.
LOCK_ACCOUNT_SQL = text("""
SELECT u.id, u.email, u.username AS name, u.role, u.status
FROM dbo.users AS u WITH (UPDLOCK)
WHERE u.id = :id
""")

LOCK_ADMINS_SQL = text("""
SELECT u.id
FROM dbo.users AS u WITH (UPDLOCK)
WHERE u.role = 'admin' AND u.status = 'active'
""")

UPDATE_ACCOUNT_SQL = text("""
UPDATE dbo.users
SET username = :name, email = :email, role = :role
WHERE id = :id
""")

SET_STATUS_SQL = text("UPDATE dbo.users SET status = :status WHERE id = :id")


class NoSuchAccountError(Exception):
    """There is no account with this id."""


class NotAdminError(Exception):
    """Who asks for the change isn't an active admin any more."""


class NotAllowedError(Exception):
    """The account can't be changed this way. The message can be shown to the admin."""


def list_accounts(conn: Connection) -> Sequence[RowMapping]:
    """Every account: by name, and the pending ones by date, oldest first."""
    return conn.execute(ACCOUNTS_SQL).mappings().all()


def check_still_admin(conn: Connection, acting_id: int) -> None:
    """First in every change: the route's own check was before the wait for another admin's change."""
    if acting_id not in _lock_active_admins(conn):
        raise NotAdminError


def lock_account(conn: Connection, account_id: int) -> Account:
    """The account, which nobody else can change until the transaction ends."""
    row = conn.execute(LOCK_ACCOUNT_SQL, {"id": account_id}).mappings().one_or_none()
    if row is None:
        raise NoSuchAccountError
    return Account(**row)


def update_account(
    conn: Connection, account_id: int, *, name: str | None = None, email: str | None = None, role: Role | None = None
) -> None:
    """Change what is given; None stays as it is. Expects a checked name and a normalized email."""
    admin_ids = _lock_active_admins(conn)
    account = _lock_decided_account(conn, account_id)
    if role not in (None, "admin"):
        _refuse_last_admin(account, admin_ids)
    values = {
        "id": account.id,
        "name": account.name if name is None else name,
        "email": account.email if email is None else email,
        "role": account.role if role is None else role,
    }
    try:
        conn.execute(UPDATE_ACCOUNT_SQL, values)
    except IntegrityError as exc:
        # SQL Server names the key in its message. The message also has the email, so it must not reach the log.
        if "UQ_users_email" not in str(exc.orig):
            raise
        raise NotAllowedError("Another account or request already uses this email.") from None


def deactivate(conn: Connection, account_id: int) -> None:
    """The user can't sign in any more, and is signed out at their next request."""
    admin_ids = _lock_active_admins(conn)
    account = _lock_decided_account(conn, account_id)
    _refuse_last_admin(account, admin_ids)
    conn.execute(SET_STATUS_SQL, {"id": account.id, "status": "inactive"})


def activate(conn: Connection, account_id: int) -> None:
    """Undo `deactivate`: the same role, password and saved items."""
    account = _lock_decided_account(conn, account_id)
    conn.execute(SET_STATUS_SQL, {"id": account.id, "status": "active"})


def _lock_active_admins(conn: Connection) -> list[int]:
    """Before locking any other account: always the same order, so two changes can't wait for each other."""
    return list(conn.execute(LOCK_ADMINS_SQL).scalars())


def _lock_decided_account(conn: Connection, account_id: int) -> Account:
    account = lock_account(conn, account_id)
    if account.status == "pending":
        raise NotAllowedError("This is still a request. Approve or reject it first.")
    return account


def _refuse_last_admin(account: Account, admin_ids: list[int]) -> None:
    if admin_ids == [account.id]:
        raise NotAllowedError("This is the last active admin. Make somebody else an admin first.")
