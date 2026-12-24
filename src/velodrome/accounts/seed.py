"""Test users for a local database: python -m velodrome.accounts.seed [--password PW]

The dev backup has no usable passwords, so nobody can sign in locally. This creates one user per role
and one pending user, or resets them if they exist:

    seed-admin@velodrome.test     admin  active
    seed-coach@velodrome.test     coach  active
    seed-guest@velodrome.test     guest  active
    seed-pending@velodrome.test   guest  pending

All four get the same password: --password, or a random one printed at the end.

Local only: refuses a server that isn't on this machine or doesn't run on Linux (the Docker and CI
servers do; the VM runs Windows). Needs migration 0005_accounts_saved_items.
"""

from __future__ import annotations

import argparse
import secrets
import sys
from dataclasses import dataclass

from sqlalchemy import Connection, text
from sqlalchemy.exc import SQLAlchemyError

from velodrome.accounts.passwords import hash_password
from velodrome.db import ConfigError, DbConfig, get_engine

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "(local)", "."}
EMAIL_DOMAIN = "velodrome.test"  # reserved for testing (RFC 2606), never a real mailbox


@dataclass(frozen=True)
class SeedUser:
    label: str
    role: str
    status: str

    @property
    def email(self) -> str:
        return f"seed-{self.label}@{EMAIL_DOMAIN}"

    @property
    def username(self) -> str:
        return f"Seed {self.label.capitalize()}"


SEED_USERS = (
    SeedUser("admin", "admin", "active"),
    SeedUser("coach", "coach", "active"),
    SeedUser("guest", "guest", "active"),
    SeedUser("pending", "guest", "pending"),
)

SERVER_PLATFORM_SQL = "SELECT host_platform FROM sys.dm_os_host_info"
HAS_STATUS_SQL = "SELECT COL_LENGTH(N'dbo.users', N'status')"

UPDATE_USER_SQL = """
UPDATE dbo.users
SET username = :username, password = :password, role = :role, status = :status
WHERE email = :email
"""

INSERT_USER_SQL = """
INSERT INTO dbo.users (username, email, password, created_on, role, status)
VALUES (:username, :email, :password, GETDATE(), :role, :status)
"""


class NotLocalError(Exception):
    """The configured database is not a local test server."""


def is_local_host(host: str) -> bool:
    """True for this machine, with or without a port or instance name (`localhost,1433`, `.\\SQLEXPRESS`)."""
    name = host.strip().lower().split("\\")[0].split(",")[0]
    return name in LOCAL_HOSTS


def check_local_host(config: DbConfig) -> None:
    """Raise NotLocalError unless DB_HOST is this machine. Runs before any connection is made."""
    if not is_local_host(config.host):
        raise NotLocalError(f"DB_HOST is {config.host!r}, not this machine. Seed users go only into a local database.")


def check_server_platform(conn: Connection) -> None:
    """Raise NotLocalError unless the server runs on Linux (Docker, CI), which the VM doesn't."""
    platform = conn.execute(text(SERVER_PLATFORM_SQL)).scalar()
    if platform != "Linux":
        raise NotLocalError(
            f"The server runs on {platform}, not Linux (Docker or CI). Seed users go only into a local database."
        )


def seed_users(conn: Connection, password_hash: str) -> list[SeedUser]:
    """Create or reset the seed users with the given hash. Does not commit."""
    if conn.execute(text(HAS_STATUS_SQL)).scalar() is None:
        raise ConfigError("dbo.users has no status column. Run: python -m velodrome.db.migrate upgrade")
    for user in SEED_USERS:
        params = {
            "username": user.username,
            "email": user.email,
            "password": password_hash,
            "role": user.role,
            "status": user.status,
        }
        if conn.execute(text(UPDATE_USER_SQL), params).rowcount == 0:
            conn.execute(text(INSERT_USER_SQL), params)
    return list(SEED_USERS)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m velodrome.accounts.seed", description=__doc__.splitlines()[0])
    parser.add_argument("--password", help="password for all seed users (default: a random one, printed)")
    args = parser.parse_args(argv)
    password = args.password or secrets.token_urlsafe(12)

    try:
        config = DbConfig.from_env()
        check_local_host(config)
        with get_engine(config).begin() as conn:
            check_server_platform(conn)
            users = seed_users(conn, hash_password(password))
    except (ConfigError, NotLocalError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    except SQLAlchemyError as exc:
        # The driver's message only: SQLAlchemy's own text lists the bound parameters (the password hash).
        message = " ".join(str(getattr(exc, "orig", None) or type(exc).__name__).split())
        print(f"Database error: {message[:300]}", file=sys.stderr)
        return 1

    for user in users:
        print(f"{user.email:<30} {user.role:<6} {user.status}")
    if not args.password:
        print(f"Password for all of them: {password}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
