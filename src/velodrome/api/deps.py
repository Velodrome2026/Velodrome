"""Shared FastAPI dependencies."""

from __future__ import annotations

from collections.abc import Iterator

from sqlalchemy import Connection

from velodrome.db import get_engine


def get_connection() -> Iterator[Connection]:
    """A read-only database connection for one request: closing it rolls back."""
    with get_engine().connect() as conn:
        yield conn
