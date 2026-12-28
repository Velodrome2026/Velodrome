"""Shared FastAPI dependencies."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager, contextmanager
from functools import cache
from typing import Annotated

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import Connection

from velodrome.accounts.config import AuthConfig
from velodrome.accounts.tokens import ExpiredTokenError, InvalidTokenError, read_token
from velodrome.accounts.users import Account, find_account
from velodrome.db import get_engine

_bearer = HTTPBearer(auto_error=False, description="The access_token from POST /api/auth/login")


QUERY_SECONDS = 30  # then the query is stopped (503), so a blocked one can't keep its place for ever


def get_connection() -> Iterator[Connection]:
    """A read-only database connection for one request: closing it rolls back."""
    with get_engine().connect() as conn:
        conn.connection.driver_connection.timeout = QUERY_SECONDS
        yield conn


# Without a limit, a burst takes all 15 pooled connections while every worker thread waits for one: the API freezes.
MAX_READ_CONNECTIONS = 10
ReadConnection = Annotated[Connection, Depends(get_connection, max_concurrency=MAX_READ_CONNECTIONS)]


@contextmanager
def _transaction() -> Iterator[Connection]:
    with get_engine().begin() as conn:
        conn.connection.driver_connection.timeout = QUERY_SECONDS
        yield conn


def get_transaction() -> Callable[[], AbstractContextManager[Connection]]:
    """For the few routes that write: `with transaction() as conn` commits at the end, or rolls back on an error."""
    return _transaction


Transaction = Annotated[Callable[[], AbstractContextManager[Connection]], Depends(get_transaction)]


@cache
def get_auth_config() -> AuthConfig:
    return AuthConfig.from_env()


AuthSettings = Annotated[AuthConfig, Depends(get_auth_config)]


def get_token_account_id(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)], config: AuthSettings
) -> int:
    """The account id in the request's token. Needs no database, so a bad token never takes a connection."""
    if credentials is None:
        raise _unauthorized("Not signed in.")
    try:
        return read_token(credentials.credentials, config.secret_key)
    except ExpiredTokenError:
        raise _unauthorized("Session expired.") from None
    except InvalidTokenError:
        raise _unauthorized("Not signed in.") from None


def get_current_user(account_id: Annotated[int, Depends(get_token_account_id)], conn: ReadConnection) -> Account:
    """The active account the token belongs to, read from the database on every request. Otherwise 401."""
    account = find_account(conn, account_id)
    if account is None or not account.is_active:
        raise _unauthorized("Not signed in.")
    return account


CurrentUser = Annotated[Account, Depends(get_current_user)]


def require_staff(account: CurrentUser) -> None:
    """Admins and coaches only. A guest can sign in but gets no rider data (docs/acceptance-checklist.md, 1.11)."""
    if not account.is_staff:
        raise HTTPException(status_code=403, detail="Your account has no access to rider data.")


def require_admin(account: CurrentUser) -> None:
    if not account.is_admin:
        raise HTTPException(status_code=403, detail="Only admins can do this.")


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(status_code=401, detail=detail, headers={"WWW-Authenticate": "Bearer"})
