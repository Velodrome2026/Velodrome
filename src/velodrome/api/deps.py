"""Shared FastAPI dependencies."""

from __future__ import annotations

from collections.abc import Iterator

from sqlalchemy import Connection

from velodrome.db import get_engine


def get_connection() -> Iterator[Connection]:
    """A database connection for one request. Version 1 only reads, so it is always rolled back."""
    with get_engine().connect() as conn:
        try:
            yield conn
        finally:
            conn.rollback()
