from pathlib import Path

import pytest

from velodrome.db.config import ConfigError
from velodrome.importer.config import DEFAULT_API_BASE, ImporterConfig


def test_defaults_are_safe_no_live_calls():
    config = ImporterConfig.from_env({})
    assert config.live_calls is False
    assert config.api_base == DEFAULT_API_BASE
    assert config.request_interval == 1.0
    with pytest.raises(ConfigError, match="only on the VM"):
        config.require_live()
    with pytest.raises(ConfigError, match="TP_RAW_DIR"):
        config.require_raw_dir()


def test_live_needs_client_credentials():
    config = ImporterConfig.from_env({"TP_LIVE_CALLS": "yes"})
    with pytest.raises(ConfigError, match="TP_CLIENT_ID, TP_CLIENT_SECRET"):
        config.require_live()
    ok = ImporterConfig.from_env({"TP_LIVE_CALLS": "yes", "TP_CLIENT_ID": "a", "TP_CLIENT_SECRET": "s3cr3t-value", "TP_RAW_DIR": "D:\\raw"})
    ok.require_live()
    assert ok.require_raw_dir() == Path("D:\\raw")
    assert "s3cr3t-value" not in repr(ok)


def test_refuses_a_too_fast_request_interval():
    with pytest.raises(ConfigError, match="polite"):
        ImporterConfig.from_env({"TP_REQUEST_INTERVAL": "0.1"})
    with pytest.raises(ConfigError):
        ImporterConfig.from_env({"TP_REQUEST_INTERVAL": "fast"})
