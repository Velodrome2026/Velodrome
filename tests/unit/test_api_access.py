"""Who may call what, checked on every route of the app, so a new one can't be left open by mistake."""

import re
from contextlib import contextmanager

import pytest
from fastapi.routing import iter_route_contexts
from sqlalchemy.exc import OperationalError

from velodrome.accounts.config import AuthConfig
from velodrome.accounts.tokens import create_token
from velodrome.accounts.users import ACCOUNT_BY_ID_SQL
from velodrome.api.contract import SAMPLE_HEADER
from velodrome.api.deps import get_auth_config, get_transaction

KEY = "unit-test-signing-key-0123456789abcdef"
OPEN = {("GET", "/api/health"), ("POST", "/api/auth/login"), ("POST", "/api/auth/signup")}
ANY_ROLE = {("GET", "/api/auth/me")}
ADMIN_ONLY = {
    ("GET", "/api/admin/users"),
    ("PATCH", "/api/admin/users/{user_id}"),
    ("POST", "/api/admin/users/{user_id}/approve"),
    ("POST", "/api/admin/users/{user_id}/reject"),
    ("POST", "/api/admin/users/{user_id}/deactivate"),
    ("POST", "/api/admin/users/{user_id}/activate"),
}
DOCS = {"/openapi.json", "/docs", "/docs/oauth2-redirect", "/redoc"}


class AccountsOnly:
    """A database that knows one account and fails on every other query (503), so no route returns real data."""

    def __init__(self, role):
        self.row = {"id": 7, "email": "a@velodrome.test", "name": "A", "role": role, "status": "active"}

    def execute(self, statement, params=None):
        if statement is not ACCOUNT_BY_ID_SQL:
            raise OperationalError(str(statement), params, Exception("not in this fake"))
        return self

    def mappings(self):
        return self

    def one_or_none(self):
        return self.row

    @contextmanager
    def begin(self):
        yield self


@pytest.fixture
def client(make_client):
    def make(role="coach"):
        db = AccountsOnly(role)
        client = make_client(lambda: db, web_dist_dir="")
        client.app.dependency_overrides[get_auth_config] = lambda: AuthConfig(secret_key=KEY)
        client.app.dependency_overrides[get_transaction] = lambda: db.begin
        return client

    return make


def all_routes(app):
    """(method, path) of every route, also those hidden from /docs. A mount has no methods and counts as GET."""
    return {(method, route.path) for route in iter_route_contexts(app.routes) for method in route.methods or {"GET"}}


def answers(client, headers=None):
    """The status of every /api route, called without a body and with 1 for each id."""
    return {
        (method, path): client.request(method, re.sub(r"\{[^}]+\}", "1", path), headers=headers).status_code
        for method, path in all_routes(client.app)
        if path.startswith("/api")
    }


def signed_in(client):
    return answers(client, {"Authorization": f"Bearer {create_token(7, KEY)}"})


def open_routes(client):
    return {route for route, status in answers(client).items() if status != 401}


def test_every_route_needs_a_login_except_login_signup_and_health(client):
    """If this fails for a new route: register its module in the protected group in api/app.py."""
    assert open_routes(client()) == OPEN


def test_nothing_but_the_docs_is_served_outside_api(client):
    assert {path for _, path in all_routes(client().app) if not path.startswith("/api")} == DOCS


def test_the_check_notices_an_open_route_that_is_hidden_from_the_docs(client):
    client = client()
    client.app.add_api_route("/api/new/{item_id}", lambda item_id: item_id, include_in_schema=False)
    assert open_routes(client) - OPEN == {("GET", "/api/new/{item_id}")}


def test_a_guest_is_signed_in_but_gets_no_data(client):
    client = client("guest")
    statuses = signed_in(client)
    assert {route for route, status in statuses.items() if status != 403} == OPEN | ANY_ROLE
    assert statuses["GET", "/api/auth/me"] == 200
    response = client.get("/api/riders", headers={"Authorization": f"Bearer {create_token(7, KEY)}"})
    assert response.json() == {"detail": "Your account has no access to rider data."}


@pytest.mark.parametrize(("role", "refused"), [("admin", set()), ("coach", ADMIN_ONLY)])
def test_an_admin_is_never_refused_and_a_coach_only_on_the_admin_routes(client, role, refused):
    assert {route for route, status in signed_in(client(role)).items() if status in (401, 403)} == refused


def test_a_coach_is_told_that_only_admins_can_do_it(client):
    response = client("coach").get("/api/admin/users", headers={"Authorization": f"Bearer {create_token(7, KEY)}"})
    assert response.json() == {"detail": "Only admins can do this."}


def test_a_refusal_comes_before_anything_else(client):
    client = client()
    assert client.put("/api/views/not-a-number").status_code == 401
    assert SAMPLE_HEADER not in client.get("/api/power-filter").headers
