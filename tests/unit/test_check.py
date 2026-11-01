import pytest

from velodrome.db import check, config

DB_VARS = ("DB_HOST", "DB_PORT", "DB_NAME", "DB_AUTH", "DB_USER", "DB_PASSWORD",
           "DB_DRIVER", "DB_TRUST_CERT", "DB_ECHO")


@pytest.fixture
def clean_env(monkeypatch):
    """No DB_* variables and no .env loading, whatever the developer has locally."""
    for key in DB_VARS:
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setattr(config, "load_dotenv", lambda *a, **k: False)
    return monkeypatch


def test_missing_config_exits_1(clean_env, capsys):
    assert check.main([]) == 1
    err = capsys.readouterr().err
    assert err.startswith("Config error: Missing environment variables: DB_HOST")
    assert "Traceback" not in err


def test_db_error_is_one_line(clean_env, capsys):
    for key, value in {
        "DB_HOST": "localhost", "DB_NAME": "x", "DB_AUTH": "sql",
        "DB_USER": "u", "DB_PASSWORD": "hunter2",
        "DB_DRIVER": "No Such ODBC Driver",  # fails at once, no network needed
    }.items():
        clean_env.setenv(key, value)
    assert check.main([]) == 1
    err = capsys.readouterr().err
    assert err.startswith("Database error: ")
    assert len(err.strip().splitlines()) == 1
    assert "hunter2" not in err
