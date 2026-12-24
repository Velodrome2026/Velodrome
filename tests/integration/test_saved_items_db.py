"""Pins, views and graphs of two users on a real database, with real tokens.

Every test runs in a transaction that is rolled back.
"""

import pytest
from sqlalchemy import text

from velodrome.accounts.tokens import create_token
from velodrome.api.contract import SAMPLE_HEADER

pytestmark = pytest.mark.integration

TIME = {"granularity": "week", "period_summary": "max", "granularity_configurable": False}
TSS = {"metric": "tss", "day_summary": "sum"}
SCATTER = {"type": "scatter", "series": TSS, "threshold_pct": 30.0, "threshold_configurable": True, **TIME}
CLIMB = {"basic": "climb-trend", "graph_id": None}
POWER = {"basic": "power-5s", "graph_id": None}
OWN_GRAPH = {"basic": None, "graph_id": 3}

# One valid body per kind, and the same item after a change.
ITEMS = {
    "views": (
        {"name": "Power", "shown": [POWER], "available": [POWER, OWN_GRAPH]},
        {"name": "Climbing", "shown": [CLIMB, POWER], "available": [CLIMB, POWER]},
    ),
    "graphs": (
        {"name": "Power", "definition": SCATTER},
        {"name": "Climbing", "definition": SCATTER | {"threshold_pct": 5.0}},
    ),
}
both_kinds = pytest.mark.parametrize("kind", ITEMS)


class User:
    """A signed-in user. The token is the only thing that tells the API who is asking."""

    def __init__(self, client, user_id, key):
        self.client = client
        self.headers = {"Authorization": f"Bearer {create_token(user_id, key)}"}

    def send(self, method, path, body=None):
        return self.client.request(method, f"/api/{path}", json=body, headers=self.headers)

    def get(self, path):
        response = self.send("GET", path)
        assert response.status_code == 200, response.text
        assert SAMPLE_HEADER not in response.headers
        return response.json()

    def save(self, kind, body):
        """Save a new item and return its id."""
        response = self.send("POST", kind, body)
        assert response.status_code == 201, response.text
        item_id = response.json()[id_field(kind)]
        assert response.json() == body | {id_field(kind): item_id}
        return item_id


def id_field(kind):
    return f"{kind.removesuffix('s')}_id"


@pytest.fixture
def add_user(api_client, rollback_conn, auth_key):
    def add(label):
        insert = text(
            "INSERT INTO dbo.users (email, password, role) OUTPUT inserted.id VALUES (:email, 'x', 'coach')"
        )
        email = f"saved-items-{label}@velodrome.test"
        return User(api_client, rollback_conn.execute(insert, {"email": email}).scalar_one(), auth_key)

    return add


@pytest.fixture
def anna(add_user):
    return add_user("anna")


@pytest.fixture
def ben(add_user):
    return add_user("ben")


# --- Two users


@both_kinds
def test_a_user_sees_only_their_own_items(anna, ben, kind):
    body, _ = ITEMS[kind]
    item_id = ben.save(kind, body)
    assert anna.get(kind) == []
    assert ben.get(kind) == [body | {id_field(kind): item_id}]


@both_kinds
def test_another_users_item_can_not_be_changed_or_deleted_and_looks_missing(anna, ben, kind):
    body, changed = ITEMS[kind]
    bens = f"{kind}/{ben.save(kind, body)}"
    before = ben.get(kind)
    missing = anna.send("PUT", f"{kind}/{2**31 - 1}", changed)
    for response in (anna.send("PUT", bens, changed), anna.send("DELETE", bens)):
        assert response.status_code == missing.status_code == 404
        assert response.json() == missing.json()
    assert ben.get(kind) == before


@both_kinds
def test_two_users_can_use_the_same_name(anna, ben, kind):
    body, _ = ITEMS[kind]
    assert anna.save(kind, body) != ben.save(kind, body)


def test_pins_belong_to_one_user(anna, ben, test_cyclist):
    path = f"pins/{test_cyclist}"
    assert ben.send("PUT", path).status_code == 204
    assert anna.get("pins") == []
    assert anna.send("PUT", path).status_code == 204
    assert anna.send("DELETE", path).status_code == 204
    assert (anna.get("pins"), ben.get("pins")) == ([], [test_cyclist])


# --- Views and graphs


@both_kinds
def test_an_item_can_be_changed_and_deleted_and_the_order_stays(anna, kind):
    body, changed = ITEMS[kind]
    first, second = anna.save(kind, body), anna.save(kind, body | {"name": "Second"})
    response = anna.send("PUT", f"{kind}/{first}", changed)
    assert (response.status_code, response.json()) == (200, changed | {id_field(kind): first})
    assert [(i[id_field(kind)], i["name"]) for i in anna.get(kind)] == [(first, "Climbing"), (second, "Second")]
    assert anna.get(kind)[0] == response.json()

    assert anna.send("DELETE", f"{kind}/{first}").status_code == 204
    assert [i["name"] for i in anna.get(kind)] == ["Second"]
    assert anna.send("DELETE", f"{kind}/{first}").status_code == 404


@both_kinds
@pytest.mark.parametrize("same_name", ["Power", "POWER"])
def test_a_name_can_be_used_once_per_user_also_when_renaming(anna, kind, same_name):
    body, changed = ITEMS[kind]
    anna.save(kind, body)
    second = anna.save(kind, changed)
    before = anna.get(kind)
    taken = body | {"name": same_name}
    for response in (anna.send("POST", kind, taken), anna.send("PUT", f"{kind}/{second}", taken)):
        assert response.status_code == 409
        assert response.json() == {"detail": "You already use this name. Choose another one."}
    assert anna.get(kind) == before


@both_kinds
def test_saving_an_item_again_under_its_own_name_works(anna, kind):
    body, changed = ITEMS[kind]
    item = f"{kind}/{anna.save(kind, body)}"
    assert anna.send("PUT", item, changed | {"name": body["name"]}).status_code == 200


@both_kinds
def test_a_hebrew_name_comes_back_unchanged(anna, kind):
    body = ITEMS[kind][0] | {"name": "\u05d4\u05e1\u05e4\u05e7 '24"}
    anna.save(kind, body)
    assert anna.get(kind)[0]["name"] == body["name"]


@both_kinds
def test_a_name_that_does_not_fit_the_column_is_refused_and_not_a_database_error(anna, kind):
    body, _ = ITEMS[kind]
    bicycle = "\U0001f6b2"  # takes two of the column's 100 places
    assert anna.send("POST", kind, body | {"name": bicycle * 51}).status_code == 422
    anna.save(kind, body | {"name": bicycle * 50})


CLIMBED = {"metric": "elevation_gain_m", "day_summary": "max"}


@pytest.mark.parametrize(
    ("definition", "new_series"),
    [
        (
            {"type": "line", "series": [TSS | {"band": False}], "compare": [{"amount": 1, "unit": "year"}], **TIME},
            [CLIMBED | {"band": False}],
        ),
        (
            {"type": "bar_total", "series": [{"metric": "power_5s_w", "summary": "top3"}]},
            [{"metric": "tss", "summary": "sum"}],
        ),
        ({"type": "bar_time", "series": TSS, **TIME}, CLIMBED),
        (SCATTER, CLIMBED),
    ],
    ids=["line", "bar_total", "bar_time", "scatter"],
)
def test_each_graph_type_is_stored_and_keeps_its_type_when_edited(anna, definition, new_series):
    body = {"name": "G", "definition": definition}
    graph_id = anna.save("graphs", body)
    assert anna.get("graphs") == [body | {"graph_id": graph_id}]
    edited = {"name": "G", "definition": definition | {"series": new_series}}
    assert anna.send("PUT", f"graphs/{graph_id}", edited).status_code == 200
    assert anna.get("graphs") == [edited | {"graph_id": graph_id}]


# --- Pins


def test_pinning_twice_is_one_pin_and_unpinning_twice_is_fine(anna, test_cyclist):
    path = f"pins/{test_cyclist}"
    assert [anna.send("PUT", path).status_code for _ in range(2)] == [204, 204]
    assert anna.get("pins") == [test_cyclist]
    assert [anna.send("DELETE", path).status_code for _ in range(2)] == [204, 204]
    assert anna.get("pins") == []


def test_an_unknown_rider_can_not_be_pinned(anna):
    response = anna.send("PUT", f"pins/{2**31 - 1}")
    assert (response.status_code, response.json()) == (404, {"detail": "There is no such rider."})
    assert anna.send("PUT", f"pins/{2**31}").status_code == 422  # more than the column holds


# --- The VM's database login


def test_the_documented_grants_are_enough_to_save(anna, rollback_conn, acting_as_reader, test_cyclist):
    """The VM's login may only read (docs/operations/deploy.md). Without the grants saving is a 503."""

    def save_and_delete_everything():
        statuses = [anna.send(method, f"pins/{test_cyclist}").status_code for method in ("PUT", "DELETE")]
        for kind, (body, changed) in ITEMS.items():
            response = anna.send("POST", kind, body)
            item = f"{kind}/{response.json().get(id_field(kind), 1)}"
            statuses += [response.status_code, anna.send("PUT", item, changed).status_code]
            statuses.append(anna.send("DELETE", item).status_code)
        return statuses

    with acting_as_reader():
        assert save_and_delete_everything() == [503] * 8

    for grant in (
        "INSERT, UPDATE, DELETE ON dbo.user_views",
        "INSERT, UPDATE, DELETE ON dbo.user_charts",
        "INSERT, DELETE ON dbo.user_pinned_cyclists",
    ):
        rollback_conn.execute(text(f"GRANT {grant} TO test_reader"))
    with acting_as_reader():
        assert save_and_delete_everything() == [204, 204, 201, 200, 204, 201, 200, 204]
