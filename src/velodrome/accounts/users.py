"""Reads accounts from dbo.users, and replaces a password hash after a sign-in."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

from sqlalchemy import Connection, text

Role = Literal["admin", "coach", "guest"]
Status = Literal["pending", "active", "inactive"]


@dataclass(frozen=True)
class Account:
    """Who a user is. The password hash is not part of it, so no route can pass it on."""

    id: int
    email: str = field(repr=False)
    name: str | None = field(repr=False)
    role: Role
    status: Status

    @property
    def is_active(self) -> bool:
        return self.status == "active"

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    @property
    def is_staff(self) -> bool:
        return self.role in ("admin", "coach")


_ACCOUNT_COLUMNS = "u.id, u.email, u.username AS name, u.role, u.status"

ACCOUNT_BY_ID_SQL = text(f"""
SELECT {_ACCOUNT_COLUMNS}
FROM dbo.users AS u
WHERE u.id = :id
""")

LOGIN_SQL = text(f"""
SELECT {_ACCOUNT_COLUMNS}, u.password AS password_hash
FROM dbo.users AS u
WHERE u.email = :email
""")

# Only while the old hash is still there, so it never overwrites a password that was changed meanwhile.
REPLACE_HASH_SQL = text("""
UPDATE dbo.users
SET password = :new_hash
WHERE id = :id AND password = :old_hash
""")


def normalize_email(email: str) -> str:
    return email.strip().lower()


def find_account(conn: Connection, account_id: int) -> Account | None:
    row = conn.execute(ACCOUNT_BY_ID_SQL, {"id": account_id}).mappings().one_or_none()
    return None if row is None else Account(**row)


def find_login(conn: Connection, email: str) -> tuple[Account, str] | None:
    """The account with this normalized email and its password hash, or None."""
    row = conn.execute(LOGIN_SQL, {"email": email}).mappings().one_or_none()
    # SQL Server also matches full-width letters and hidden NULs, and each spelling would get its own attempt count.
    if row is None or normalize_email(row["email"]) != email:
        return None
    values = dict(row)
    password_hash = values.pop("password_hash")
    return Account(**values), password_hash


def replace_password_hash(conn: Connection, account_id: int, old_hash: str, new_hash: str) -> None:
    """Store a new hash of the same password. Does not commit."""
    conn.execute(REPLACE_HASH_SQL, {"id": account_id, "old_hash": old_hash, "new_hash": new_hash})
