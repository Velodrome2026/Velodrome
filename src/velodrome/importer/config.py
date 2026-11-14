"""Importer settings, read only from environment variables (and the settings file, as for the DB).

On the VM they live in C:\\VelodromeApp\\.env.importer (VELODROME_ENV_FILE points to it).
Every variable is listed with comments in .env.example.
"""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path

from velodrome.db.config import ConfigError, load_env_file

DEFAULT_API_BASE = "https://api.trainingpeaks.com"
DEFAULT_TOKEN_URL = "https://oauth.trainingpeaks.com/oauth/token"

_TRUE = {"1", "true", "yes", "y", "on"}


@dataclass(frozen=True)
class ImporterConfig:
    raw_dir: Path | None
    live_calls: bool = False
    client_id: str | None = None
    client_secret: str | None = field(default=None, repr=False)
    api_base: str = DEFAULT_API_BASE
    token_url: str = DEFAULT_TOKEN_URL
    request_interval: float = 1.0  # seconds between TP requests
    max_retries: int = 5

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None, *, load_dotenv_file: bool = True) -> ImporterConfig:
        if env is None:
            if load_dotenv_file:
                load_env_file()
            env = os.environ

        def get(key: str) -> str | None:
            value = (env.get(key) or "").strip()
            return value or None

        try:
            interval = float(get("TP_REQUEST_INTERVAL") or 1.0)
            retries = int(get("TP_MAX_RETRIES") or 5)
        except ValueError as exc:
            raise ConfigError(f"TP_REQUEST_INTERVAL / TP_MAX_RETRIES must be numbers ({exc}).") from None
        if interval < 0.5:
            raise ConfigError("TP_REQUEST_INTERVAL below 0.5 s is not allowed (be polite to TrainingPeaks).")

        raw_dir = get("TP_RAW_DIR")
        return cls(
            raw_dir=Path(raw_dir) if raw_dir else None,
            live_calls=(get("TP_LIVE_CALLS") or "").lower() in _TRUE,
            client_id=get("TP_CLIENT_ID"),
            client_secret=get("TP_CLIENT_SECRET"),
            api_base=(get("TP_API_BASE") or DEFAULT_API_BASE).rstrip("/"),
            token_url=get("TP_TOKEN_URL") or DEFAULT_TOKEN_URL,
            request_interval=interval,
            max_retries=retries,
        )

    def require_raw_dir(self) -> Path:
        if self.raw_dir is None:
            raise ConfigError("TP_RAW_DIR is not set: where raw TrainingPeaks responses are stored.")
        return self.raw_dir

    def require_live(self) -> None:
        """Stop unless this machine may call TrainingPeaks (only the VM: TP_LIVE_CALLS=yes).

        The refresh token rotates on every refresh; one call from a laptop breaks the VM's import.
        """
        if not self.live_calls:
            raise ConfigError(
                "Live TrainingPeaks calls are off (TP_LIVE_CALLS is not yes). They are allowed only on "
                "the VM. On a laptop, use recorded responses (tests/fixtures/tp) or --dry-run."
            )
        missing = [k for k, v in (("TP_CLIENT_ID", self.client_id), ("TP_CLIENT_SECRET", self.client_secret)) if not v]
        if missing:
            raise ConfigError(f"Missing environment variables: {', '.join(missing)}.")
