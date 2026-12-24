"""Sign-in settings, read only from environment variables (and the settings file, as for the DB)."""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass, field

from velodrome.db.config import ConfigError, load_env_file

SECRET_KEY_VAR = "AUTH_SECRET_KEY"
MIN_KEY_LENGTH = 32  # characters; HMAC-SHA256 needs at least 32 bytes


@dataclass(frozen=True)
class AuthConfig:
    secret_key: str = field(repr=False)

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> AuthConfig:
        """Read the signing key. Tests pass a dict instead of the environment."""
        if env is None:
            load_env_file()
            env = os.environ
        key = (env.get(SECRET_KEY_VAR) or "").strip()
        if not key:
            raise ConfigError(f"Missing environment variables: {SECRET_KEY_VAR}. See .env.example.")
        if len(key) < MIN_KEY_LENGTH:
            raise ConfigError(f"{SECRET_KEY_VAR} must have at least {MIN_KEY_LENGTH} characters. See .env.example.")
        return cls(secret_key=key)
