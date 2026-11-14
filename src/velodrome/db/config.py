"""Database settings, read only from environment variables (optionally loaded from .env)."""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Literal

from dotenv import load_dotenv
from sqlalchemy import URL

DEFAULT_DRIVER = "ODBC Driver 18 for SQL Server"
AUTH_MODES = ("sql", "windows")
# Names the settings file to load instead of .env (the VM uses C:\VelodromeApp\.env.staging / .env.prod).
ENV_FILE_VAR = "VELODROME_ENV_FILE"

_TRUE = {"1", "true", "yes", "y", "on"}
_FALSE = {"0", "false", "no", "n", "off"}


class ConfigError(Exception):
    """The database settings are missing or invalid."""


@dataclass(frozen=True)
class DbConfig:
    host: str
    name: str
    auth: Literal["sql", "windows"]
    port: int | None = None
    user: str | None = None
    password: str | None = field(default=None, repr=False)
    driver: str = DEFAULT_DRIVER
    trust_cert: bool = True
    echo: bool = False

    @classmethod
    def from_env(
        cls, env: Mapping[str, str] | None = None, *, load_dotenv_file: bool = True
    ) -> DbConfig:
        """Build the config from DB_* variables.

        With ``env=None`` the variables come from ``os.environ`` after loading the settings
        file (see ``load_env_file``; existing environment variables win). Tests pass a dict instead.
        """
        if env is None:
            if load_dotenv_file:
                load_env_file()
            env = os.environ

        def get(key: str) -> str | None:
            value = env.get(key)
            if value is None:
                return None
            value = value.strip()
            return value or None

        missing = [k for k in ("DB_HOST", "DB_NAME", "DB_AUTH") if get(k) is None]

        auth = (get("DB_AUTH") or "").lower()
        if auth and auth not in AUTH_MODES:
            raise ConfigError(
                f"DB_AUTH must be one of {', '.join(AUTH_MODES)}, got {get('DB_AUTH')!r}."
            )
        if auth == "sql":
            missing += [k for k in ("DB_USER", "DB_PASSWORD") if get(k) is None]

        if missing:
            hint = " (DB_AUTH=sql)" if auth == "sql" and {"DB_USER", "DB_PASSWORD"} & set(missing) else ""
            raise ConfigError(
                f"Missing environment variables: {', '.join(missing)}{hint}. "
                "Copy .env.example to .env and fill it in."
            )

        return cls(
            host=get("DB_HOST"),
            name=get("DB_NAME"),
            auth=auth,
            port=_parse_port(get("DB_PORT")),
            user=get("DB_USER") if auth == "sql" else None,
            password=get("DB_PASSWORD") if auth == "sql" else None,
            driver=get("DB_DRIVER") or DEFAULT_DRIVER,
            trust_cert=_parse_bool("DB_TRUST_CERT", get("DB_TRUST_CERT"), default=True),
            echo=_parse_bool("DB_ECHO", get("DB_ECHO"), default=False),
        )

    def url(self) -> URL:
        """SQLAlchemy URL for mssql+pyodbc. Values are escaped by URL.create."""
        query = {
            "driver": self.driver,
            "Encrypt": "yes",
            "TrustServerCertificate": "yes" if self.trust_cert else "no",
        }
        # Windows auth: no username, so SQLAlchemy adds Trusted_Connection=Yes itself.
        return URL.create(
            "mssql+pyodbc",
            username=self.user if self.auth == "sql" else None,
            password=self.password if self.auth == "sql" else None,
            host=self.host,
            port=self.port,
            database=self.name,
            query=query,
        )

    def describe(self) -> str:
        """One line for logs and the check command. Never includes the password."""
        server = f"{self.host},{self.port}" if self.port else self.host
        who = f"sql login {self.user}" if self.auth == "sql" else "windows auth"
        return f"{server} / {self.name} ({who})"


def load_env_file() -> None:
    """Load the file named in VELODROME_ENV_FILE, or else the nearest .env as before.

    Variables already set in the environment win over the file.
    """
    path = (os.environ.get(ENV_FILE_VAR) or "").strip()
    if not path:
        load_dotenv()
        return
    if not os.path.isfile(path):
        raise ConfigError(f"{ENV_FILE_VAR} points to {path!r}, which is not a file.")
    load_dotenv(path)


def _parse_port(value: str | None) -> int | None:
    if value is None:
        return None
    try:
        port = int(value)
    except ValueError:
        raise ConfigError(f"DB_PORT must be a number, got {value!r}.") from None
    if not 0 < port < 65536:
        raise ConfigError(f"DB_PORT must be between 1 and 65535, got {port}.")
    return port


def _parse_bool(key: str, value: str | None, *, default: bool) -> bool:
    if value is None:
        return default
    lowered = value.lower()
    if lowered in _TRUE:
        return True
    if lowered in _FALSE:
        return False
    raise ConfigError(f"{key} must be yes or no, got {value!r}.")
