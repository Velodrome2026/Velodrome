import pytest

from velodrome.accounts.config import AuthConfig
from velodrome.db import ConfigError

KEY = "k" * 32


def test_key_is_read_and_stays_out_of_repr():
    config = AuthConfig.from_env({"AUTH_SECRET_KEY": f" {KEY} "})
    assert config.secret_key == KEY
    assert KEY not in repr(config)


@pytest.mark.parametrize("env", [{}, {"AUTH_SECRET_KEY": ""}, {"AUTH_SECRET_KEY": "  "}])
def test_missing_key_is_a_config_error(env):
    with pytest.raises(ConfigError, match=r"AUTH_SECRET_KEY.*\.env\.example"):
        AuthConfig.from_env(env)


def test_short_key_is_refused_without_showing_it():
    with pytest.raises(ConfigError, match="at least 32") as error:
        AuthConfig.from_env({"AUTH_SECRET_KEY": "short-secret"})
    assert "short-secret" not in str(error.value)
