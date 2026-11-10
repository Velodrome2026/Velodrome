"""The FastAPI application."""

from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from velodrome.api import compare, data_quality, health, power_curve, questionnaire, races, ride, rider, rider_health, riders, training_load, wellness
from velodrome.db.check import _one_line
from velodrome.db.config import ConfigError

log = logging.getLogger(__name__)


def create_app() -> FastAPI:
    app = FastAPI(
        title="Velodrome API",
        version="0.1.0",
        description="Read-only API over NewVelodromeDatabase for the Velodrome web app.",
    )
    app.include_router(health.router)
    app.include_router(riders.router)
    app.include_router(rider.router)
    app.include_router(ride.router)
    app.include_router(power_curve.router)
    app.include_router(training_load.router)
    app.include_router(wellness.router)
    app.include_router(questionnaire.router)
    app.include_router(rider_health.router)
    app.include_router(races.router)
    app.include_router(compare.router)
    app.include_router(data_quality.router)

    @app.exception_handler(ConfigError)
    async def config_error(request: Request, exc: ConfigError) -> JSONResponse:
        log.error("Database config error: %s", exc)
        return JSONResponse(status_code=503, content={"status": "error", "detail": f"Config error: {exc}"})

    @app.exception_handler(SQLAlchemyError)
    async def database_error(request: Request, exc: SQLAlchemyError) -> JSONResponse:
        # One line, no traceback or connection string in the response.
        log.error("Database error on %s: %s", request.url.path, _one_line(exc))
        return JSONResponse(status_code=503, content={"status": "error", "detail": "Database unavailable"})

    return app


app = create_app()
