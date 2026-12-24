"""What a user saves: pinned riders, views and graphs (tables from migration 0005).

Every function takes the user's id and reads or changes only that user's rows. None of them commits.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import Connection, RowMapping, TextClause, text
from sqlalchemy.exc import IntegrityError


class NameTakenError(Exception):
    """The user already has a view or graph with this name, as SQL Server compares it: case and emoji don't count."""


# --- Pinned riders

PINS_SQL = text("""
SELECT p.cyclist_id
FROM dbo.user_pinned_cyclists AS p
WHERE p.user_id = :user_id
ORDER BY p.pinned_at, p.cyclist_id
""")

PIN_SQL = text("INSERT INTO dbo.user_pinned_cyclists (user_id, cyclist_id) VALUES (:user_id, :rider_id)")

UNPIN_SQL = text("DELETE FROM dbo.user_pinned_cyclists WHERE user_id = :user_id AND cyclist_id = :rider_id")


def list_pins(conn: Connection, user_id: int) -> list[int]:
    """Rider ids, in the order they were pinned."""
    return list(conn.execute(PINS_SQL, {"user_id": user_id}).scalars())


def add_pin(conn: Connection, user_id: int, rider_id: int) -> bool:
    """False if there is no such rider. Pinning a pinned rider changes nothing."""
    try:
        conn.execute(PIN_SQL, {"user_id": user_id, "rider_id": rider_id})
    except IntegrityError as exc:
        if _broke(exc, "FK_user_pinned_cyclists_cyclist"):
            return False
        if not _broke(exc, "PK_user_pinned_cyclists"):
            raise
    return True


def remove_pin(conn: Connection, user_id: int, rider_id: int) -> None:
    conn.execute(UNPIN_SQL, {"user_id": user_id, "rider_id": rider_id})


# --- Views and graphs


@dataclass(frozen=True)
class ItemTable:
    """Views and graphs are stored alike; only these names differ."""

    table: str
    id_column: str
    name_key: str  # the unique key on (user_id, name)

    def sql(self, template: str) -> TextClause:
        return text(template.format(table=self.table, id_column=self.id_column))


VIEWS = ItemTable("dbo.user_views", "view_id", "UQ_user_views_name")
GRAPHS = ItemTable("dbo.user_charts", "chart_id", "UQ_user_charts_name")

ITEMS_SQL = """
SELECT i.{id_column} AS item_id, i.name, i.definition
FROM {table} AS i
WHERE i.user_id = :user_id
ORDER BY i.{id_column}
"""

ADD_ITEM_SQL = """
INSERT INTO {table} (user_id, name, definition)
OUTPUT inserted.{id_column}
VALUES (:user_id, :name, :definition)
"""

UPDATE_ITEM_SQL = """
UPDATE {table}
SET name = :name, definition = :definition, updated_at = SYSUTCDATETIME()
WHERE {id_column} = :item_id AND user_id = :user_id
"""

DELETE_ITEM_SQL = "DELETE FROM {table} WHERE {id_column} = :item_id AND user_id = :user_id"


def list_items(conn: Connection, items: ItemTable, user_id: int) -> Sequence[RowMapping]:
    """`item_id`, `name` and `definition` (JSON text) of each item, oldest first."""
    return conn.execute(items.sql(ITEMS_SQL), {"user_id": user_id}).mappings().all()


def add_item(conn: Connection, items: ItemTable, user_id: int, name: str, definition: str) -> int:
    """Return the new item's id. Raises NameTakenError."""
    params = {"user_id": user_id, "name": name, "definition": definition}
    try:
        return conn.execute(items.sql(ADD_ITEM_SQL), params).scalar_one()
    except IntegrityError as exc:
        raise _name_taken_or(exc, items) from None


def update_item(conn: Connection, items: ItemTable, user_id: int, item_id: int, name: str, definition: str) -> bool:
    """False if the user has no such item. Raises NameTakenError."""
    params = {"user_id": user_id, "item_id": item_id, "name": name, "definition": definition}
    try:
        return conn.execute(items.sql(UPDATE_ITEM_SQL), params).rowcount > 0
    except IntegrityError as exc:
        raise _name_taken_or(exc, items) from None


def delete_item(conn: Connection, items: ItemTable, user_id: int, item_id: int) -> bool:
    """False if the user has no such item."""
    return conn.execute(items.sql(DELETE_ITEM_SQL), {"user_id": user_id, "item_id": item_id}).rowcount > 0


def _name_taken_or(exc: IntegrityError, items: ItemTable) -> Exception:
    return NameTakenError() if _broke(exc, items.name_key) else exc


def _broke(exc: IntegrityError, constraint: str) -> bool:
    """SQL Server names the constraint in its message; the driver has no separate field for it."""
    return constraint in str(exc.orig)
