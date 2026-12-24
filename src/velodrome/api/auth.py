"""/api/auth: sign in, who is signed in, and requests for an account (sign-up is still a sample: #50)."""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import AsyncIterator
from typing import Annotated

from argon2.exceptions import HashingError
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.exc import SQLAlchemyError

from velodrome.accounts.limiter import LoginLimiter
from velodrome.accounts.passwords import hash_password, needs_rehash, verify_password
from velodrome.accounts.tokens import TOKEN_SECONDS, create_token
from velodrome.accounts.users import Account, Role, find_login, normalize_email, replace_password_hash
from velodrome.api.contract import ErrorBody, sample_data
from velodrome.api.deps import AuthSettings, ReadConnection, Transaction, get_current_user
from velodrome.db.check import one_line

log = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["auth"])

# Shortest time for a refusal. Checking takes 0 to 45 ms depending on the hash format, which would reveal accounts.
REFUSAL_SECONDS = 0.5

# --- Models

Email = Annotated[str, Field(min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+$")]


class LoginRequest(BaseModel):
    email: Email
    password: str = Field(min_length=1, max_length=200, repr=False)


class User(BaseModel):
    user_id: int
    name: str
    email: str
    role: Role


class LoginResult(BaseModel):
    access_token: str  # send it as `Authorization: Bearer <token>`
    expires_in_seconds: int
    user: User


class SignupRequest(BaseModel):
    """No role: an admin decides it when approving the account."""

    name: str = Field(min_length=1, max_length=100)
    email: Email
    password: str = Field(min_length=8, max_length=200)


# --- Endpoints


async def slow_refusal() -> AsyncIterator[None]:
    """Holds back a 401 and a 429. Route-level dependencies end last, so the wait takes no connection and no thread."""
    started = time.monotonic()
    try:
        yield
    except HTTPException as exc:
        if exc.status_code in (401, 429):
            await asyncio.sleep(started + REFUSAL_SECONDS - time.monotonic())
        raise


@router.post(
    "/login",
    response_model=LoginResult,
    summary="Sign in",
    responses={
        401: {"model": ErrorBody, "description": "Unknown email or wrong password: the same message for both"},
        403: {"model": ErrorBody, "description": "Right password, but the account is still pending"},
        429: {"model": ErrorBody, "description": "Too many failed attempts"},
    },
    dependencies=[Depends(slow_refusal)],
)
def login(
    body: LoginRequest, request: Request, conn: ReadConnection, transaction: Transaction, config: AuthSettings
) -> LoginResult:
    email = normalize_email(body.email)
    found = find_login(conn, email)  # before counting, so a database error is not a failed attempt
    # Behind Apache this is the visitor's address: uvicorn reads X-Forwarded-For from a proxy on this machine.
    address = request.client.host if request.client else ""
    limiter: LoginLimiter = request.app.state.login_limiter
    wait = limiter.start(email, address)
    if wait:
        raise HTTPException(
            status_code=429, detail="Too many attempts, try again later.", headers={"Retry-After": str(wait)}
        )

    if found is None or not verify_password(found[1], body.password):
        raise HTTPException(status_code=401, detail="Wrong email or password.")
    account, password_hash = found
    limiter.succeeded(email, address)
    if not account.is_active:
        raise HTTPException(status_code=403, detail="Your account is waiting for an admin's approval.")
    if needs_rehash(password_hash):
        _store_new_hash(transaction, account.id, password_hash, body.password)
    return LoginResult(
        access_token=create_token(account.id, config.secret_key),
        expires_in_seconds=TOKEN_SECONDS,
        user=build_user(account),
    )


@router.get("/me", response_model=User, summary="The signed-in user")
def me(account: Annotated[Account, Depends(get_current_user)]) -> User:
    return build_user(account)


@router.post(
    "/signup",
    status_code=202,
    summary="Ask for an account (saved as pending)",
    dependencies=[Depends(sample_data)],
)
def signup(body: SignupRequest) -> None:
    """The answer is the same when the email already has an account."""


def build_user(account: Account) -> User:
    """The reply for an account. An account without a name shows its email."""
    return User(user_id=account.id, name=account.name or account.email, email=account.email, role=account.role)


def _store_new_hash(transaction: Transaction, account_id: int, old_hash: str, password: str) -> None:
    """Replace an old-format hash. A failure (the VM's login may only read) must not stop the sign-in."""
    try:
        new_hash = hash_password(password)
        with transaction() as conn:
            replace_password_hash(conn, account_id, old_hash, new_hash)
    except (SQLAlchemyError, HashingError) as exc:  # HashingError: no memory left for Argon2
        log.warning("Could not store a new password hash for user %s: %s", account_id, one_line(exc))
