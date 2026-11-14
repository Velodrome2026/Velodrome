import pytest

from velodrome.db import ConfigError, DbConfig


@pytest.fixture(scope="session")
def db_config() -> DbConfig:
    """Config from the environment / .env; skips the test when no DB is configured."""
    try:
        return DbConfig.from_env()
    except ConfigError as exc:
        pytest.skip(f"no DB configured ({exc})")
