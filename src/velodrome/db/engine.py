"""SQLAlchemy engine and session helpers."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from functools import cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker

from velodrome.db.config import DbConfig


@cache
def _default_config() -> DbConfig:
    return DbConfig.from_env()


@cache
def _engine_for(config: DbConfig) -> Engine:
    return create_engine(
        config.url(),
        pool_pre_ping=True,
        fast_executemany=True,
        echo=config.echo,
    )


def get_engine(config: DbConfig | None = None) -> Engine:
    """Engine for ``config`` (default: from the environment). One engine per config per process."""
    return _engine_for(config or _default_config())


@contextmanager
def get_session(engine: Engine | None = None) -> Iterator[Session]:
    """Session that commits on success, rolls back on error and is always closed.

    with get_session() as session:
        session.execute(...)
    """
    session = sessionmaker(bind=engine or get_engine())()
    try:
        yield session
        session.commit()
    except BaseException:
        session.rollback()
        raise
    finally:
        session.close()
