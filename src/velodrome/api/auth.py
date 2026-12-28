"""/api/auth: sign in, who is signed in, and requests for an account."""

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

from velodrome.accounts.limiter import LoginLimiter, SignupLimiter
from velodrome.accounts.passwords import hash_password, needs_rehash, verify_password
from velodrome.accounts.requests import add_request, find_problem
from velodrome.accounts.tokens import TOKEN_SECONDS, create_token
from velodrome.accounts.users import Account, Role, find_login, normalize_email, replace_password_hash
from velodrome.api.contract import ErrorBody
from velodrome.api.deps import AuthSettings, CurrentUser, ReadConnection, Transaction
from velodrome.db.check import one_line

log = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["auth"])

# Shortest time for a refusal. Checking takes 0 to 45 ms depending on the hash format, which would reveal accounts.
REFUSAL_SECONDS = 0.5

# Shortest time for a saved sign-up. Hashing and saving take less, and a taken email is a bit quicker than a new one.
SIGNUP_SECONDS = 0.5

# Each sign-up needs 64 MiB for its hash, then a connection. With MAX_READ_CONNECTIONS this stays under the pool's 15.
MAX_SIGNUPS_AT_ONCE = 4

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
    """No role: an admin decides it when approving the account. The limits are in `accounts/requests.py`."""

    name: str
    email: str
    password: str = Field(repr=False)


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


async def steady_signup() -> AsyncIterator[None]:
    """Holds back the answer to a saved sign-up. An error raises through here and is answered at once."""
    started = time.monotonic()
    yield
    await asyncio.sleep(started + SIGNUP_SECONDS - time.monotonic())


async def signup_turn() -> AsyncIterator[None]:
    """Held while a sign-up hashes and saves, so a burst can't use up the memory, threads or connections."""
    yield


@router.post(
    "/login",
    response_model=LoginResult,
    summary="Sign in",
    responses={
        401: {"model": ErrorBody, "description": "Unknown email or wrong password: the same message for both"},
        403: {"model": ErrorBody, "description": "Right password, but the account is still pending, or deactivated"},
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
    if account.status == "inactive":
        raise HTTPException(status_code=403, detail="Your account is deactivated. Ask an admin.")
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
def me(account: CurrentUser) -> User:
    return build_user(account)


@router.post(
    "/signup",
    status_code=202,
    summary="Ask for an account (saved as pending)",
    responses={
        422: {"model": ErrorBody, "description": "What to correct, as a sentence. A list if a field is missing"},
        429: {"model": ErrorBody, "description": "Too many requests from this address or for this email"},
    },
    # `function`: both end before the answer is sent, and the wait comes last, when the turn is already free.
    dependencies=[
        Depends(steady_signup, scope="function"),
        Depends(signup_turn, scope="function", max_concurrency=MAX_SIGNUPS_AT_ONCE),
    ],
)
def signup(body: SignupRequest, request: Request, transaction: Transaction) -> None:
    """The answer is the same when the email already has an account or a request; then nothing changes."""
    name, email = body.name.strip(), normalize_email(body.email)
    problem = find_problem(name, email, body.password)
    if problem:
        raise HTTPException(status_code=422, detail=problem)
    limiter: SignupLimiter = request.app.state.signup_limiter
    wait = limiter.start(email, request.client.host if request.client else "")
    if wait:
        raise HTTPException(
            status_code=429, detail="Too many requests, try again later.", headers={"Retry-After": str(wait)}
        )
    try:
        password_hash = hash_password(body.password)  # also for a taken email, and before a connection is taken
    except HashingError as exc:  # no memory left for Argon2
        log.error("Could not hash the password of a sign-up: %s", one_line(exc))
        raise HTTPException(status_code=503, detail="The server is busy, try again later.") from None
    with transaction() as conn:
        add_request(conn, name, email, password_hash)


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
