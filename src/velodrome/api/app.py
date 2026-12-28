"""The FastAPI application."""

from __future__ import annotations

import logging
import os
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import SQLAlchemyError

from velodrome.accounts.limiter import LoginLimiter, SignupLimiter
from velodrome.api import admin_users, auth, health, maps, metrics, power_profile, roster, saved_items
from velodrome.api.deps import require_admin, require_staff
from velodrome.db.check import one_line
from velodrome.db.config import ConfigError

log = logging.getLogger(__name__)

# Folder with the built web app (frontend/dist). Set on the VM; unset in development, where Vite serves it.
WEB_DIST_VAR = "WEB_DIST_DIR"


def create_app(web_dist_dir: str | Path | None = None) -> FastAPI:
    """Build the app. `web_dist_dir` defaults to the WEB_DIST_DIR environment variable."""
    app = FastAPI(title="Velodrome API")
    app.state.login_limiter = LoginLimiter()
    app.state.signup_limiter = SignupLimiter()
    for module in (health, auth):  # open: `/api/auth/me` asks for the user itself
        app.include_router(module.router)
    for module in (roster, metrics, power_profile, saved_items, maps):
        app.include_router(module.router, dependencies=[Depends(require_staff)])
    app.include_router(admin_users.router, dependencies=[Depends(require_admin)])

    @app.exception_handler(ConfigError)
    async def config_error(request: Request, exc: ConfigError) -> JSONResponse:
        log.error("Config error on %s: %s", request.url.path, exc)
        return JSONResponse(status_code=503, content={"detail": "Server settings are incomplete"})

    @app.exception_handler(SQLAlchemyError)
    async def database_error(request: Request, exc: SQLAlchemyError) -> JSONResponse:
        log.error("Database error on %s: %s", request.url.path, one_line(exc))
        return JSONResponse(status_code=503, content={"detail": "Database unavailable"})

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request: Request, exc: RequestValidationError) -> JSONResponse:
        # FastAPI's own reply repeats the submitted input, which can hold a password.
        problems = [{"type": e["type"], "loc": e["loc"], "msg": e["msg"]} for e in exc.errors()]
        return JSONResponse(status_code=422, content={"detail": problems})

    dist = web_dist_dir if web_dist_dir is not None else (os.environ.get(WEB_DIST_VAR) or "").strip()
    if dist:
        _serve_web_app(app, Path(dist))

    return app


def _serve_web_app(app: FastAPI, dist: Path) -> None:
    """Serve the built web app next to the API. Added last, so every API route wins.

    /assets/* are the hashed build files, and other files in the folder (favicon.svg) are served
    as they are. Any other path gets index.html, because the web app handles its own page
    addresses. Paths under /api never fall through to the web app.
    """
    index = dist / "index.html"
    if not index.is_file():
        raise RuntimeError(f"{WEB_DIST_VAR}={dist} has no index.html. Build the web app first (npm run build).")

    # Listed up front: on Windows, joining a request path to the folder could reach a network share (\\server\share).
    files = {file.name: file for file in dist.iterdir() if file.is_file()}

    if (dist / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def web_app(path: str) -> FileResponse:
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status_code=404)
        file = files.get(path, index)
        # index.html must never be cached: after a release it points to new /assets/ file names.
        headers = {"Cache-Control": "no-cache"} if file == index else None
        return FileResponse(file, headers=headers)


app = create_app()
