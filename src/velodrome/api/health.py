"""GET /api/health: is the API up, and can it read the database?"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import Connection, text

from velodrome.api.deps import get_connection

router = APIRouter(prefix="/api", tags=["health"])


class Health(BaseModel):
    status: str
    database: str


DATABASE_SQL = text("SELECT DB_NAME()")


@router.get("/health", response_model=Health, summary="API and database status")
def health(conn: Annotated[Connection, Depends(get_connection)]) -> Health:
    return Health(status="ok", database=conn.execute(DATABASE_SQL).scalar_one())
