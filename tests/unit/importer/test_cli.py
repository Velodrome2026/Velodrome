from datetime import date, datetime

from velodrome.importer import __main__ as cli
from velodrome.importer import jobs
from velodrome.importer.coverage import gap


def test_live_commands_refuse_to_run_without_tp_live_calls(monkeypatch, capsys):
    monkeypatch.delenv("TP_LIVE_CALLS", raising=False)
    monkeypatch.setenv("DB_HOST", "127.0.0.1")
    monkeypatch.setenv("DB_NAME", "x")
    monkeypatch.setenv("DB_AUTH", "windows")
    monkeypatch.setattr(cli, "get_engine", lambda: object())  # never connects
    assert cli.main(["daily"]) == jobs.CANNOT_RUN
    assert "only on the VM" in capsys.readouterr().err


def test_month_and_until_parsing(monkeypatch):
    assert cli._month("2025-03") == date(2025, 3, 1)

    class Now(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 11, 14, 22, 0)

    monkeypatch.setattr(cli, "datetime", Now)
    assert cli._until("06:00") == datetime(2026, 11, 15, 6, 0)  # tomorrow morning
    assert cli._until("23:30") == datetime(2026, 11, 14, 23, 30)


def test_coverage_gap():
    assert gap(None, 3) is None
    assert gap(10, 7) == 3
    assert gap(5, 9) == 0  # more in the DB (old copies under other ids) is not a gap


def test_roster_check_is_live_only(monkeypatch, capsys, tmp_path):
    monkeypatch.delenv("TP_LIVE_CALLS", raising=False)
    monkeypatch.setenv("DB_HOST", "127.0.0.1")
    monkeypatch.setenv("DB_NAME", "x")
    monkeypatch.setenv("DB_AUTH", "windows")
    monkeypatch.setattr(cli, "get_engine", lambda: object())
    assert cli.main(["roster-check", "--csv", str(tmp_path / "x.csv")]) == jobs.CANNOT_RUN
    assert not (tmp_path / "x.csv").exists()
