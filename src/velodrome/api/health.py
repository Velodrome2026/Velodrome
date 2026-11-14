"""GET /api/health: is the API up, and can it read the database?"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import Connection, text

from velodrome.api.deps import get_connection

router = APIRouter(prefix="/api", tags=["health"])


class Health(BaseModel):
    status: str
    database: str
    latest_ride: datetime | None  # None when the database has no workouts table or no rides


def read_health(conn: Connection) -> Health:
    database = conn.execute(text("SELECT DB_NAME()")).scalar_one()
    has_workouts = conn.execute(text("SELECT OBJECT_ID(N'dbo.workouts')")).scalar() is not None
    latest = conn.execute(text("SELECT MAX(workout_datetime) FROM dbo.workouts")).scalar() if has_workouts else None
    return Health(status="ok", database=database, latest_ride=latest)


@router.get("/health", response_model=Health, summary="API and database status")
def health(conn: Annotated[Connection, Depends(get_connection)]) -> Health:
    return read_health(conn)
