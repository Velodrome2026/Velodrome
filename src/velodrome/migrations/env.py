"""Alembic environment: connects with the same DB_* settings as the rest of the package.

Online mode uses velodrome.db.get_engine() (settings from .env or VELODROME_ENV_FILE).
Offline mode (--sql) prints T-SQL for the mssql dialect without connecting.
"""

from __future__ import annotations

from alembic import context

from velodrome.db import get_engine

# No SQLAlchemy models: every migration writes its DDL explicitly, so autogenerate is not used.
target_metadata = None


def run_offline() -> None:
    context.configure(
        dialect_name="mssql",
        target_metadata=target_metadata,
        literal_binds=True,
        transactional_ddl=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_online() -> None:
    connection = context.config.attributes.get("connection")
    if connection is not None:  # tests pass an open connection
        _run_with(connection)
        return
    with get_engine().connect() as connection:
        _run_with(connection)
        connection.commit()


def _run_with(connection) -> None:
    # SQL Server DDL is transactional: a failing migration leaves the schema as it was.
    context.configure(connection=connection, target_metadata=target_metadata, transactional_ddl=True)
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    run_offline()
else:
    run_online()
