import pytest

from velodrome.accounts import seed
from velodrome.accounts.seed import SEED_USERS, NotLocalError, check_local_host, check_server_platform, is_local_host
from velodrome.db import DbConfig


class FakeResult:
    def __init__(self, value):
        self.value = value

    def scalar(self):
        return self.value


class FakeConn:
    """Answers the server-platform query like sys.dm_os_host_info does."""

    def __init__(self, platform):
        self.platform = platform

    def execute(self, statement, params=None):
        return FakeResult(self.platform)


def config(host: str) -> DbConfig:
    return DbConfig(host=host, name="NewVelodromeDatabase", auth="sql", user="u", password="p")


@pytest.mark.parametrize("host", ["localhost", "127.0.0.1", "LOCALHOST", "localhost,1433", r".\SQLEXPRESS", "(local)"])
def test_this_machine_counts_as_local(host):
    assert is_local_host(host)


@pytest.mark.parametrize("host", [r"ISE-NODEJS-W15\SQLEXPRESS", "10.0.0.5", "velodrome.cs.bgu.ac.il", ""])
def test_other_machines_are_not_local(host):
    assert not is_local_host(host)
    with pytest.raises(NotLocalError, match="not this machine"):
        check_local_host(config(host))


def test_seed_refuses_a_remote_host_before_connecting(monkeypatch, capsys):
    monkeypatch.setattr(seed.DbConfig, "from_env", classmethod(lambda cls: config(r"ISE-NODEJS-W15\SQLEXPRESS")))

    def no_engine(*args, **kwargs):
        raise AssertionError("connected to a remote server")

    monkeypatch.setattr(seed, "get_engine", no_engine)
    assert seed.main([]) == 1
    assert "not this machine" in capsys.readouterr().err


def test_seed_refuses_a_windows_server_like_the_vm():
    with pytest.raises(NotLocalError, match="Windows"):
        check_server_platform(FakeConn("Windows"))


def test_seed_accepts_the_local_docker_server():
    check_local_host(config("127.0.0.1"))
    check_server_platform(FakeConn("Linux"))


def test_one_seed_user_per_role_plus_a_pending_one():
    assert {(u.role, u.status) for u in SEED_USERS} == {
        ("admin", "active"),
        ("coach", "active"),
        ("guest", "active"),
        ("guest", "pending"),
    }
    assert all(u.email.endswith("@velodrome.test") for u in SEED_USERS)
