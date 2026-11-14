import pytest
from sqlalchemy import create_engine

from velodrome.db.config import DEFAULT_DRIVER, ConfigError, DbConfig

SQL_ENV = {
    "DB_HOST": "localhost",
    "DB_PORT": "1433",
    "DB_NAME": "NewVelodromeDatabase",
    "DB_AUTH": "sql",
    "DB_USER": "velodrome",
    "DB_PASSWORD": "s3cret",
}

WINDOWS_ENV = {
    "DB_HOST": r"ISE-NODEJS-W15\SQLEXPRESS",
    "DB_NAME": "NewVelodromeDatabase",
    "DB_AUTH": "windows",
}


def test_sql_auth():
    cfg = DbConfig.from_env(SQL_ENV)
    assert cfg.host == "localhost"
    assert cfg.port == 1433
    assert cfg.name == "NewVelodromeDatabase"
    assert cfg.auth == "sql"
    assert cfg.user == "velodrome"
    assert cfg.password == "s3cret"
    assert cfg.driver == DEFAULT_DRIVER
    assert cfg.trust_cert is True
    assert cfg.echo is False


def test_windows_auth_needs_no_user_or_password():
    cfg = DbConfig.from_env(WINDOWS_ENV)
    assert cfg.auth == "windows"
    assert cfg.user is None
    assert cfg.password is None


def test_windows_auth_ignores_user_and_password():
    cfg = DbConfig.from_env({**WINDOWS_ENV, "DB_USER": "x", "DB_PASSWORD": "y"})
    url = cfg.url()
    assert url.username is None
    assert url.password is None


def test_all_missing_vars_are_listed():
    with pytest.raises(ConfigError) as exc:
        DbConfig.from_env({})
    msg = str(exc.value)
    assert "DB_HOST" in msg and "DB_NAME" in msg and "DB_AUTH" in msg
    assert ".env.example" in msg


def test_sql_auth_requires_user_and_password():
    env = {k: v for k, v in SQL_ENV.items() if k not in ("DB_USER", "DB_PASSWORD")}
    with pytest.raises(ConfigError, match=r"DB_USER, DB_PASSWORD \(DB_AUTH=sql\)"):
        DbConfig.from_env(env)


def test_blank_value_counts_as_missing():
    with pytest.raises(ConfigError, match="DB_PASSWORD"):
        DbConfig.from_env({**SQL_ENV, "DB_PASSWORD": "  "})


def test_invalid_auth():
    with pytest.raises(ConfigError, match="DB_AUTH must be one of sql, windows"):
        DbConfig.from_env({**SQL_ENV, "DB_AUTH": "kerberos"})


def test_auth_is_case_insensitive():
    assert DbConfig.from_env({**WINDOWS_ENV, "DB_AUTH": "Windows"}).auth == "windows"


@pytest.mark.parametrize("port", ["abc", "0", "70000"])
def test_bad_port(port):
    with pytest.raises(ConfigError, match="DB_PORT"):
        DbConfig.from_env({**SQL_ENV, "DB_PORT": port})


def test_bad_bool():
    with pytest.raises(ConfigError, match="DB_TRUST_CERT"):
        DbConfig.from_env({**SQL_ENV, "DB_TRUST_CERT": "maybe"})


def test_named_instance_without_port():
    cfg = DbConfig.from_env(WINDOWS_ENV)
    assert cfg.port is None
    url = cfg.url()
    assert url.host == r"ISE-NODEJS-W15\SQLEXPRESS"
    assert url.port is None


def test_url_query_sql_auth():
    url = DbConfig.from_env(SQL_ENV).url()
    assert url.drivername == "mssql+pyodbc"
    assert url.database == "NewVelodromeDatabase"
    assert url.query["driver"] == DEFAULT_DRIVER
    assert url.query["Encrypt"] == "yes"
    assert url.query["TrustServerCertificate"] == "yes"
    assert "Trusted_Connection" not in url.query


def test_url_query_windows_auth():
    url = DbConfig.from_env(WINDOWS_ENV).url()
    assert url.username is None
    # SQLAlchemy's pyodbc dialect adds Trusted_Connection itself; it must appear exactly once.
    connect_str = create_engine(url).dialect.create_connect_args(url)[0][0]
    assert connect_str.lower().count("trusted_connection") == 1


def test_trust_cert_off():
    url = DbConfig.from_env({**SQL_ENV, "DB_TRUST_CERT": "no"}).url()
    assert url.query["TrustServerCertificate"] == "no"


def test_password_with_special_characters_is_escaped():
    password = "p@ss:w/rd;{}%"
    url = DbConfig.from_env({**SQL_ENV, "DB_PASSWORD": password}).url()
    assert url.password == password
    rendered = url.render_as_string(hide_password=False)
    assert password not in rendered  # escaped, so it can't break the URL
    assert "p%40ss%3Aw%2Frd" in rendered


def test_password_not_in_repr_or_describe():
    cfg = DbConfig.from_env(SQL_ENV)
    assert "s3cret" not in repr(cfg)
    assert "s3cret" not in cfg.describe()
    assert "s3cret" not in str(cfg.url())


def test_describe():
    assert DbConfig.from_env(SQL_ENV).describe() == (
        "localhost,1433 / NewVelodromeDatabase (sql login velodrome)"
    )
    assert DbConfig.from_env(WINDOWS_ENV).describe() == (
        r"ISE-NODEJS-W15\SQLEXPRESS / NewVelodromeDatabase (windows auth)"
    )


def test_from_env_reads_os_environ(monkeypatch):
    for key, value in SQL_ENV.items():
        monkeypatch.setenv(key, value)
    cfg = DbConfig.from_env(load_dotenv_file=False)
    assert cfg.user == "velodrome"


def _clear_db_vars(monkeypatch):
    # delenv on a missing variable still removes it again after the test,
    # so values loaded from the file don't leak into other tests.
    for key in SQL_ENV:
        monkeypatch.delenv(key, raising=False)


def test_env_file_variable_picks_the_settings_file(monkeypatch, tmp_path):
    _clear_db_vars(monkeypatch)
    env_file = tmp_path / ".env.prod"
    env_file.write_text("\n".join(f"{k}={v}" for k, v in SQL_ENV.items()) + "\nDB_NAME=FromProdFile\n")
    monkeypatch.setenv("VELODROME_ENV_FILE", str(env_file))
    cfg = DbConfig.from_env()
    assert cfg.name == "FromProdFile"
    assert cfg.user == "velodrome"


def test_environment_wins_over_env_file(monkeypatch, tmp_path):
    _clear_db_vars(monkeypatch)
    env_file = tmp_path / ".env.staging"
    env_file.write_text("\n".join(f"{k}={v}" for k, v in SQL_ENV.items()) + "\n")
    monkeypatch.setenv("VELODROME_ENV_FILE", str(env_file))
    monkeypatch.setenv("DB_HOST", "set-by-service")
    assert DbConfig.from_env().host == "set-by-service"


def test_missing_env_file_is_a_config_error(monkeypatch, tmp_path):
    monkeypatch.setenv("VELODROME_ENV_FILE", str(tmp_path / "nope.env"))
    with pytest.raises(ConfigError, match="VELODROME_ENV_FILE"):
        DbConfig.from_env()
