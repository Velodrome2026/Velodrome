"""Token keeper: the TrainingPeaks refresh token lives in dbo.tp_auth and rotates on every refresh.

Rules (docs/data/tp-ingestion-spec.md, section 6):
- The access token lives 3600 s; it's refreshed when less than 5 minutes are left.
- A refresh runs under a DB lock (sp_getapplock 'velodrome_tp_token'), so two processes never
  refresh at once with the same refresh token (the second one would get an error and the chain
  would break).
- The new refresh token is written to tp_auth right after TP returns it. If that write fails, it is
  written to a rescue file next to the raw store, so a person can put it back with set-token.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx2 as httpx
from sqlalchemy import Connection, Engine, text

log = logging.getLogger(__name__)

TOKEN_LOCK = "velodrome_tp_token"
REFRESH_MARGIN = timedelta(minutes=5)


class TokenError(Exception):
    """No usable TrainingPeaks token: a person has to re-authorise (see set-token)."""


class LockTimeout(Exception):
    """Another process holds the lock."""


def utcnow() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None, microsecond=0)


@contextmanager
def app_lock(conn: Connection, resource: str, timeout_ms: int) -> Iterator[None]:
    """Exclusive SQL Server application lock owned by this connection's session."""
    result = conn.execute(
        text(
            "SET NOCOUNT ON; DECLARE @r int; "
            "EXEC @r = sp_getapplock @Resource = :res, @LockMode = 'Exclusive', "
            "@LockOwner = 'Session', @LockTimeout = :ms; SELECT @r;"
        ),
        {"res": resource, "ms": timeout_ms},
    ).scalar()
    conn.commit()
    if result is None or result < 0:
        raise LockTimeout(f"lock {resource!r} is held by another process (code {result})")
    try:
        yield
    finally:
        try:
            conn.execute(
                text("EXEC sp_releaseapplock @Resource = :res, @LockOwner = 'Session';"), {"res": resource}
            )
            conn.commit()
        except Exception:  # the session ends with the connection anyway
            log.warning("could not release lock %s", resource, exc_info=True)


class TokenKeeper:
    """Hands out a valid access token. Use as the TpClient's token provider."""

    def __init__(
        self,
        engine: Engine,
        *,
        client_id: str,
        client_secret: str,
        token_url: str,
        rescue_dir: Path | None = None,
        transport: httpx.BaseTransport | None = None,
        now: Callable[[], datetime] = utcnow,
        lock_timeout_ms: int = 120_000,
    ):
        self._engine = engine
        self._client_id = client_id
        self._client_secret = client_secret
        self._token_url = token_url
        self._rescue_dir = rescue_dir
        self._transport = transport
        self._now = now
        self._lock_timeout_ms = lock_timeout_ms
        self._access: str | None = None
        self._expires: datetime | None = None
        self.refreshes = 0

    def __call__(self, force: bool = False) -> str:
        if not force and self._valid():
            return self._access  # type: ignore[return-value]
        stale = self._access if force else None
        with self._engine.connect() as conn, app_lock(conn, TOKEN_LOCK, self._lock_timeout_ms):
            row = _read(conn)
            if row is None:
                raise TokenError("No TrainingPeaks token in dbo.tp_auth. Run: python -m velodrome.importer set-token")
            self._access, self._expires = row["access_token"], row["access_expires_at"]
            # Another process may have refreshed while we waited for the lock.
            if self._valid() and self._access != stale:
                return self._access  # type: ignore[return-value]
            return self._refresh(conn, row["refresh_token"])

    def _valid(self) -> bool:
        return bool(self._access) and self._expires is not None and self._expires - self._now() > REFRESH_MARGIN

    def _refresh(self, conn: Connection, refresh_token: str) -> str:
        with httpx.Client(transport=self._transport, timeout=60.0) as http:
            response = http.post(
                self._token_url,
                data={
                    "grant_type": "refresh_token",
                    "refresh_token": refresh_token,
                    "client_id": self._client_id,
                    "client_secret": self._client_secret,
                },
            )
        if response.status_code != 200:
            raise TokenError(
                f"Token refresh failed: HTTP {response.status_code}{_oauth_reason(response)}. The refresh token "
                "may be used up or revoked; re-authorise and run set-token (docs/data/tp-ingestion-spec.md, section 12)."
            )
        try:
            body = response.json()
            access = body["access_token"]
            expires_in = int(body.get("expires_in", 3600))
        except (ValueError, KeyError) as exc:
            raise TokenError(f"Token refresh answer has no access_token ({exc})") from None
        new_refresh = body.get("refresh_token") or refresh_token
        expires = self._now() + timedelta(seconds=expires_in)
        try:
            conn.execute(
                text(
                    "UPDATE dbo.tp_auth SET refresh_token = :rt, access_token = :at, access_expires_at = :exp, "
                    "rotated_at = CASE WHEN refresh_token = :rt THEN rotated_at ELSE :now END WHERE id = 1"
                ),
                {"rt": new_refresh, "at": access, "exp": expires, "now": self._now()},
            )
            conn.commit()
        except Exception:
            self._rescue(new_refresh)
            raise
        self.refreshes += 1
        self._access, self._expires = access, expires
        log.info("TrainingPeaks token refreshed, valid until %s UTC", expires)
        return access

    def _rescue(self, refresh_token: str) -> None:
        if self._rescue_dir is None:
            log.critical("Could not save the rotated TP refresh token and no TP_RAW_DIR to rescue it to.")
            return
        path = self._rescue_dir / "tp_token_rescue.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"refresh_token": refresh_token, "saved_at": self._now().isoformat()}))
        log.critical("Could not save the rotated TP refresh token to the DB. It is in %s: run set-token "
                     "with it, then delete the file.", path)


def _read(conn: Connection):
    return (
        conn.execute(text("SELECT refresh_token, access_token, access_expires_at FROM dbo.tp_auth WHERE id = 1"))
        .mappings()
        .first()
    )


def set_refresh_token(engine: Engine, refresh_token: str, *, now: Callable[[], datetime] = utcnow) -> None:
    """Store a refresh token from a new authorisation (replaces the old one, forgets the access token).

    Also accepts a whole OAuth token answer as JSON ({"access_token": ..., "refresh_token": ...}), the
    form the old Velodrome kept in its .env, and takes the refresh_token from it.
    """
    refresh_token = _refresh_from(refresh_token)
    if not refresh_token:
        raise TokenError("empty refresh token")
    with engine.begin() as conn:
        conn.execute(
            text(
                "MERGE dbo.tp_auth AS t USING (SELECT 1 AS id) AS s ON t.id = s.id "
                "WHEN MATCHED THEN UPDATE SET refresh_token = :rt, access_token = NULL, access_expires_at = NULL, rotated_at = :now "
                "WHEN NOT MATCHED THEN INSERT (id, refresh_token, rotated_at) VALUES (1, :rt, :now);"
            ),
            {"rt": refresh_token, "now": now()},
        )


def _oauth_reason(response: httpx.Response) -> str:
    """The OAuth error code TP returned (e.g. invalid_grant), never the request or any token."""
    try:
        body = response.json()
    except ValueError:
        return ""
    code = body.get("error") if isinstance(body, dict) else None
    return f" ({str(code)[:60]})" if code else ""


def _refresh_from(value: str) -> str:
    value = value.strip()
    if value.startswith("{"):
        try:
            body = json.loads(value)
        except ValueError:
            raise TokenError("the token looks like JSON but cannot be read") from None
        inner = body.get("refresh_token") if isinstance(body, dict) else None
        if not inner:
            raise TokenError("the JSON has no refresh_token")
        return str(inner).strip()
    return value
