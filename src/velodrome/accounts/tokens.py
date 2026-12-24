"""Signed login tokens (JWT, HMAC-SHA256). They hold the user id and the times, nothing personal."""

from __future__ import annotations

import time

import jwt

TOKEN_SECONDS = 12 * 60 * 60  # one working day; a token can't be cancelled before it ends
_ALGORITHM = "HS256"


class InvalidTokenError(Exception):
    """The token is malformed, or wasn't signed with our key."""


class ExpiredTokenError(InvalidTokenError):
    """The token was ours, but its time is over."""


def create_token(user_id: int, secret_key: str, now: float | None = None) -> str:
    """Return a token for the user, valid for TOKEN_SECONDS from `now` (default: the current time)."""
    issued = int(time.time() if now is None else now)
    claims = {"sub": str(user_id), "iat": issued, "exp": issued + TOKEN_SECONDS}
    return jwt.encode(claims, secret_key, algorithm=_ALGORITHM)


def read_token(token: str, secret_key: str) -> int:
    """Return the user id of a valid token. Raises ExpiredTokenError or InvalidTokenError."""
    try:
        claims = jwt.decode(token, secret_key, algorithms=[_ALGORITHM], options={"require": ["sub", "exp"]})
        return int(claims["sub"])
    except jwt.ExpiredSignatureError:
        raise ExpiredTokenError("token expired") from None
    except (jwt.InvalidTokenError, ValueError):
        raise InvalidTokenError("token not valid") from None
