"""GET /api/health: is the API up, and can it read the database?"""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import text

from velodrome.api.deps import ReadConnection

router = APIRouter(prefix="/api", tags=["health"])


class Health(BaseModel):
    status: str
    database: str


DATABASE_SQL = text("SELECT DB_NAME()")


@router.get("/health", response_model=Health, summary="API and database status")
def health(conn: ReadConnection) -> Health:
    return Health(status="ok", database=conn.execute(DATABASE_SQL).scalar_one())
