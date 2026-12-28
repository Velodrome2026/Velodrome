"""Requests for an account: saved by the sign-up form, decided by an admin on the Users page or with this command.

    python -m velodrome.accounts.requests list
    python -m velodrome.accounts.requests approve <email> --role <admin|coach|guest>
    python -m velodrome.accounts.requests reject <email>

A request is a row in dbo.users with status `pending`. Rejecting deletes it, so the person can ask again.
The command never touches an active account. Anybody can send a request with somebody else's email and a password of
their own, so before approving, let the person try to sign in: docs/operations/deploy.md, "Requests for an account".

Found in the data (2026-12-26): `username` is varchar(80) and `email` varchar(254), both Hebrew_CI_AS, so they hold
Hebrew and English letters, and SQL Server would silently store most others as `?` or as a similar letter.
"""

from __future__ import annotations

import argparse
import re
import sys
from collections.abc import Sequence
from typing import get_args

from sqlalchemy import Connection, RowMapping, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from velodrome.accounts.users import Role, normalize_email
from velodrome.db import ConfigError, DbConfig, get_engine
from velodrome.db.check import one_line

NAME_MAX = 80  # users.username, one byte per character
NAME_ENCODING = "cp1255"  # what a varchar column holds under Hebrew_CI_AS
EMAIL_MAX = 254
# Plain addresses only: an admin pastes them into a shell, where `$(...)`, `;` or a leading `-` would do harm.
EMAIL_PATTERN = re.compile(r"[a-z0-9_][a-z0-9._+-]*@[a-z0-9][a-z0-9.-]*")
PASSWORD_MIN, PASSWORD_MAX = 8, 200  # characters; the login accepts no more than 200

ADD_REQUEST_SQL = text("""
INSERT INTO dbo.users (username, email, password, created_on, role, status)
VALUES (:name, :email, :password_hash, GETDATE(), 'guest', 'pending')
""")

REQUESTS_SQL = text("""
SELECT u.created_on, u.email, u.username AS name
FROM dbo.users AS u
WHERE u.status = 'pending'
ORDER BY u.created_on, u.id
""")

APPROVE_SQL = text("""
UPDATE dbo.users
SET role = :role, status = 'active'
WHERE email = :email AND status = 'pending'
""")

REJECT_SQL = text("DELETE FROM dbo.users WHERE email = :email AND status = 'pending'")


def find_problem(name: str, email: str, password: str) -> str | None:
    """Why a request can't be saved, as a sentence for the visitor. Expects a trimmed name and a normalized email."""
    problem = find_name_problem(name) or find_email_problem(email)
    if problem:
        return problem
    if len(password) < PASSWORD_MIN:
        return f"The password is too short. Use at least {PASSWORD_MIN} characters."
    if len(password) > PASSWORD_MAX:
        return f"The password is too long. Use up to {PASSWORD_MAX} characters."
    if any("\ud800" <= c <= "\udfff" for c in password):  # half of a character: it can't be hashed
        return "The password has a character that can't be used. Choose another one."
    return None


def find_name_problem(name: str) -> str | None:
    """Expects a trimmed name."""
    if not name:
        return "Enter a name."
    if len(name) > NAME_MAX:
        return f"The name is too long. Use up to {NAME_MAX} characters."
    if not _fits_the_name_column(name):
        return "The name has a character that can't be saved. Use Hebrew letters, or English letters without accents."
    return None


def find_email_problem(email: str) -> str | None:
    """Expects a normalized email."""
    if not EMAIL_PATTERN.fullmatch(email):
        return "Enter a valid email address, with only English letters, digits and . _ + - around the @."
    if len(email) > EMAIL_MAX:
        return f"The email address is too long. Use up to {EMAIL_MAX} characters."
    return None


def _fits_the_name_column(name: str) -> bool:
    try:
        name.encode(NAME_ENCODING)
    except UnicodeEncodeError:
        return False
    return name.isprintable()


def add_request(conn: Connection, name: str, email: str, password_hash: str) -> None:
    """Save a pending guest. An email that already has an account or a request changes nothing. Does not commit."""
    try:
        conn.execute(ADD_REQUEST_SQL, {"name": name, "email": email, "password_hash": password_hash})
    except IntegrityError as exc:
        # SQL Server names the key in its message. The message also has the email, so it must not reach the log.
        if "UQ_users_email" not in str(exc.orig):
            raise


def list_requests(conn: Connection) -> Sequence[RowMapping]:
    """`created_on`, `email` and `name` of each request, oldest first."""
    return conn.execute(REQUESTS_SQL).mappings().all()


def approve(conn: Connection, email: str, role: Role) -> bool:
    """False if this email has no pending request. Does not commit."""
    return conn.execute(APPROVE_SQL, {"email": email, "role": role}).rowcount > 0


def reject(conn: Connection, email: str) -> bool:
    """Delete the request. False if this email has none. Does not commit."""
    return conn.execute(REJECT_SQL, {"email": email}).rowcount > 0


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)
    try:
        config = DbConfig.from_env()
        print(f"Database: {config.describe()}", file=sys.stderr)
        engine = get_engine(config)
        if args.action == "list":
            with engine.connect() as conn:
                rows = list_requests(conn)
                conn.rollback()
            _print_requests(rows)
            return 0
        email = normalize_email(args.email)
        with engine.begin() as conn:
            found = approve(conn, email, args.role) if args.action == "approve" else reject(conn, email)
    except ConfigError as exc:
        print(f"Config error: {exc}", file=sys.stderr)
        return 1
    except SQLAlchemyError as exc:
        print(f"Database error: {one_line(exc)}", file=sys.stderr)
        return 1

    if not found:
        print(f"No pending request for {email}. Nothing was changed.", file=sys.stderr)
        return 1
    print(f"Approved {email} as {args.role}." if args.action == "approve" else f"Rejected {email}: request deleted.")
    return 0


def _parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="python -m velodrome.accounts.requests", description="Approve or reject requests for an account."
    )
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("list", help="show the pending requests, oldest first")
    approving = actions.add_parser("approve", help="let this person sign in")
    approving.add_argument("email")
    approving.add_argument("--role", required=True, choices=get_args(Role))
    rejecting = actions.add_parser("reject", help="delete the request; the person can ask again")
    rejecting.add_argument("email")
    return parser.parse_args(argv)


def _print_requests(rows: Sequence[RowMapping]) -> None:
    if not rows:
        print("No pending requests.")
        return
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")  # a console or file without Hebrew must not stop the list
    for row in rows:
        asked = f"{row['created_on']:%Y-%m-%d %H:%M}" if row["created_on"] else "no date"
        print(f"{asked:<16}  {row['email']}  {row['name'] or '(no name)'}")


if __name__ == "__main__":
    sys.exit(main())
