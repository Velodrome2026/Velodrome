from contextlib import contextmanager
from datetime import datetime

import pytest
from sqlalchemy.exc import OperationalError

from velodrome.accounts import requests
from velodrome.accounts.requests import APPROVE_SQL, REJECT_SQL, REQUESTS_SQL
from velodrome.db import DbConfig

EMAIL = "noa@velodrome.test"


class FakeEngine:
    """Has one pending request, for EMAIL. Notes the changes and whether they were committed."""

    def __init__(self, rows=()):
        self.rows = rows
        self.calls = []
        self.committed = False
        self.rowcount = 0

    @contextmanager
    def connect(self):
        yield self

    @contextmanager
    def begin(self):
        yield self
        self.committed = True

    def rollback(self):
        pass

    def execute(self, statement, params=None):
        self.calls.append((statement, params))
        self.rowcount = int(bool(params) and params["email"] == EMAIL)
        return self

    def mappings(self):
        return self

    def all(self):
        return self.rows


@pytest.fixture
def run(monkeypatch):
    config = DbConfig(host="db.test", name="NewVelodromeDatabase", auth="sql", user="admin", password="db-secret")
    monkeypatch.setattr(requests.DbConfig, "from_env", classmethod(lambda cls: config))

    def run(engine, *args):
        monkeypatch.setattr(requests, "get_engine", lambda config: engine)
        return requests.main(list(args))

    return run


def test_list_shows_when_who_and_which_database(run, capsys):
    rows = [
        {"created_on": datetime(2026, 12, 26, 9, 5), "email": EMAIL, "name": "Noa Bar"},
        {"created_on": None, "email": "old@velodrome.test", "name": None},
    ]
    engine = FakeEngine(rows)
    assert run(engine, "list") == 0
    out, err = capsys.readouterr()
    assert [line.split("  ") for line in out.splitlines()][0] == ["2026-12-26 09:05", EMAIL, "Noa Bar"]
    assert "old@velodrome.test  (no name)" in out
    assert "db.test / NewVelodromeDatabase (sql login admin)" in err and "db-secret" not in err
    assert [statement for statement, _ in engine.calls] == [REQUESTS_SQL]


def test_an_empty_list_says_so(run, capsys):
    assert run(FakeEngine(), "list") == 0
    assert capsys.readouterr().out == "No pending requests.\n"


def test_approve_sets_the_role_and_finds_the_email_in_any_case(run, capsys):
    engine = FakeEngine()
    assert run(engine, "approve", " Noa@Velodrome.TEST", "--role", "coach") == 0
    assert engine.calls == [(APPROVE_SQL, {"email": EMAIL, "role": "coach"})]
    assert engine.committed
    assert capsys.readouterr().out == f"Approved {EMAIL} as coach.\n"


def test_reject_deletes_the_request(run, capsys):
    engine = FakeEngine()
    assert run(engine, "reject", EMAIL) == 0
    assert engine.calls == [(REJECT_SQL, {"email": EMAIL})]
    assert "Rejected" in capsys.readouterr().out


@pytest.mark.parametrize("args", [["approve", "x@velodrome.test", "--role", "guest"], ["reject", "x@velodrome.test"]])
def test_an_email_without_a_request_is_an_error(run, capsys, args):
    assert run(FakeEngine(), *args) == 1
    out, err = capsys.readouterr()
    assert out == "" and "No pending request for x@velodrome.test" in err


@pytest.mark.parametrize("args", [[], ["approve", EMAIL], ["approve", EMAIL, "--role", "owner"], ["reject"]])
def test_an_incomplete_command_changes_nothing(run, args):
    engine = FakeEngine()
    with pytest.raises(SystemExit):
        run(engine, *args)
    assert engine.calls == []


def test_a_database_error_is_one_line_and_exit_code_1(run, monkeypatch, capsys):
    engine = FakeEngine()

    def lost(statement, params=None):
        raise OperationalError(str(statement), params, Exception("connection lost"))

    monkeypatch.setattr(engine, "execute", lost)
    assert run(engine, "list") == 1
    assert "Database error: Exception: connection lost" in capsys.readouterr().err
