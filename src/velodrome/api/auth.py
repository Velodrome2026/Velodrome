"""/api/auth: sign in, who is signed in, and requests for an account. Real code: #23, #24, #50."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from velodrome.api.contract import ErrorBody, sample_data

router = APIRouter(prefix="/api/auth", tags=["auth"], dependencies=[Depends(sample_data)])

# --- Models

Email = Annotated[str, Field(min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+$")]


class LoginRequest(BaseModel):
    email: Email
    password: str = Field(min_length=1, max_length=200)


class User(BaseModel):
    user_id: int
    name: str
    email: str
    role: Literal["admin", "coach", "guest"]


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

SAMPLE_USER = User(user_id=1, name="Sample Coach", email="coach@velodrome.test", role="coach")


@router.post(
    "/login",
    response_model=LoginResult,
    summary="Sign in",
    responses={
        401: {"model": ErrorBody, "description": "Unknown email or wrong password: the same message for both"},
        403: {"model": ErrorBody, "description": "Right password, but the account is still pending"},
        429: {"model": ErrorBody, "description": "Too many failed attempts"},
    },
)
def login(body: LoginRequest) -> LoginResult:
    return LoginResult(access_token="sample-token", expires_in_seconds=4 * 7 * 24 * 3600, user=SAMPLE_USER)


@router.get("/me", response_model=User, summary="The signed-in user")
def me() -> User:
    return SAMPLE_USER


@router.post("/signup", status_code=202, summary="Ask for an account (saved as pending)")
def signup(body: SignupRequest) -> None:
    """The answer is the same when the email already has an account."""
