"""The FastAPI application."""

from __future__ import annotations

import logging
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import SQLAlchemyError

from velodrome.api import analytics, compare, data_quality, health, power_curve, questionnaire, races, ride, rider, rider_health, riders, training_load, wellness
from velodrome.db.check import _one_line
from velodrome.db.config import ConfigError

log = logging.getLogger(__name__)

# Folder with the built web app (frontend/dist). Set on the VM; unset in development,
# where Vite serves the web app and passes /api on to this API.
WEB_DIST_VAR = "WEB_DIST_DIR"


def create_app(web_dist_dir: str | Path | None = None) -> FastAPI:
    """Build the app. ``web_dist_dir`` defaults to the WEB_DIST_DIR environment variable."""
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
    app.include_router(analytics.router)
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

    dist = web_dist_dir if web_dist_dir is not None else (os.environ.get(WEB_DIST_VAR) or "").strip()
    if dist:
        _serve_web_app(app, Path(dist))

    return app


def _serve_web_app(app: FastAPI, dist: Path) -> None:
    """Serve the built web app next to the API. Added last, so every API route wins.

    /assets/* are the hashed build files. Other files in the folder (favicon.svg) are served
    as they are. Any other path gets index.html, because the web app handles its own page
    addresses (/riders/12). Paths under /api never fall through to the web app.
    """
    dist = dist.resolve()
    index = dist / "index.html"
    if not index.is_file():
        raise RuntimeError(f"{WEB_DIST_VAR}={dist} has no index.html. Build the web app first (npm run build).")

    if (dist / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def web_app(path: str) -> FileResponse:
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status_code=404)
        file = (dist / path).resolve()
        if not (path and file.is_file() and file.is_relative_to(dist)):
            file = index
        # index.html must never be cached: after a release it points to new /assets/ file names.
        headers = {"Cache-Control": "no-cache"} if file == index else None
        return FileResponse(file, headers=headers)


app = create_app()
