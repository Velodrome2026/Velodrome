"""/api/admin/users: an admin manages the accounts. `api/app.py` lets only admins in."""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from datetime import datetime

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlalchemy import Connection, RowMapping
from sqlalchemy.exc import IntegrityError

from velodrome.accounts import manage
from velodrome.accounts.manage import NoSuchAccountError, NotAdminError, NotAllowedError
from velodrome.accounts.requests import approve, find_email_problem, find_name_problem, reject
from velodrome.accounts.users import Account, Role, Status, normalize_email
from velodrome.api.contract import ErrorBody, ItemId
from velodrome.api.deps import CurrentUser, ReadConnection, Transaction

router = APIRouter(prefix="/api/admin/users", tags=["admin"])

REFUSALS = {
    404: {"model": ErrorBody, "description": "There is no such account"},
    409: {"model": ErrorBody, "description": "Not possible for this account now. Says why"},
}
INVALID = {422: {"model": ErrorBody, "description": "What to correct, as a sentence. A list for a wrong type or role"}}

# --- Models


class ManagedUser(BaseModel):
    user_id: int
    name: str | None  # some old accounts have none
    email: str
    role: Role
    status: Status
    created_on: datetime | None  # for a request, when it was sent


class ApproveRequest(BaseModel):
    role: Role


class UpdateUserRequest(BaseModel):
    """Only what changes. What is left out stays as it is and isn't checked: old accounts can break today's rules."""

    name: str | None = None
    email: str | None = None
    role: Role | None = None


# --- Endpoints


@router.get("", response_model=list[ManagedUser], summary="All accounts and requests")
def users(conn: ReadConnection) -> list[ManagedUser]:
    return build_users(manage.list_accounts(conn))


@router.post("/{user_id}/approve", status_code=204, summary="Approve a request", responses=REFUSALS)
def approve_request(user_id: ItemId, body: ApproveRequest, admin: CurrentUser, transaction: Transaction) -> None:
    with _changing(transaction, admin) as conn:
        if not approve(conn, manage.lock_account(conn, user_id).email, body.role):
            raise _already_decided()


@router.post("/{user_id}/reject", status_code=204, summary="Reject a request: it is deleted", responses=REFUSALS)
def reject_request(user_id: ItemId, admin: CurrentUser, transaction: Transaction) -> None:
    """The person can ask again."""
    with _changing(transaction, admin) as conn:
        email = manage.lock_account(conn, user_id).email
        try:
            is_deleted = reject(conn, email)
        except IntegrityError:  # rows in the old tables charts, views or pinned_cyclists, which the new app keeps
            raise NotAllowedError(
                "This person has saved items from the old site, so the request can't be deleted. "
                "Approve it as a guest and then deactivate the account."
            ) from None
        if not is_deleted:
            raise _already_decided()


@router.patch("/{user_id}", status_code=204, summary="Change a name, email or role", responses=REFUSALS | INVALID)
def update_user(user_id: ItemId, body: UpdateUserRequest, admin: CurrentUser, transaction: Transaction) -> None:
    name = None if body.name is None else body.name.strip()
    email = None if body.email is None else normalize_email(body.email)
    problem = (name is not None and find_name_problem(name)) or (email is not None and find_email_problem(email))
    if problem:
        raise HTTPException(status_code=422, detail=problem)
    with _changing(transaction, admin) as conn:
        manage.update_account(conn, user_id, name=name, email=email, role=body.role)


@router.post("/{user_id}/deactivate", status_code=204, summary="Block an account", responses=REFUSALS)
def deactivate_user(user_id: ItemId, admin: CurrentUser, transaction: Transaction) -> None:
    with _changing(transaction, admin) as conn:
        manage.deactivate(conn, user_id)


@router.post("/{user_id}/activate", status_code=204, summary="Let a blocked account in again", responses=REFUSALS)
def activate_user(user_id: ItemId, admin: CurrentUser, transaction: Transaction) -> None:
    with _changing(transaction, admin) as conn:
        manage.activate(conn, user_id)


def build_users(rows: Sequence[RowMapping]) -> list[ManagedUser]:
    return [
        ManagedUser(
            user_id=row["id"],
            name=row["name"],
            email=row["email"],
            role=row["role"],
            status=row["status"],
            created_on=row["created_on"],
        )
        for row in rows
    ]


@contextmanager
def _changing(transaction: Transaction, admin: Account) -> Iterator[Connection]:
    """A transaction in which a refusal becomes a 403, 404 or 409, and changes nothing."""
    try:
        with transaction() as conn:
            manage.check_still_admin(conn, admin.id)
            yield conn
    except NotAdminError:
        raise HTTPException(status_code=403, detail="Only admins can do this.") from None
    except NoSuchAccountError:
        raise HTTPException(status_code=404, detail="This account doesn't exist any more.") from None
    except NotAllowedError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None


def _already_decided() -> NotAllowedError:
    return NotAllowedError("This request was already approved.")
