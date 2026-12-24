import logging

import pytest
from sqlalchemy.exc import OperationalError

from velodrome.db.config import ConfigError


def test_health_names_the_database_it_reads(make_client):
    response = make_client().get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "NewVelodromeDatabase"}


@pytest.mark.parametrize(
    ("error", "detail", "secret"),
    [
        (
            OperationalError("SELECT 1", {}, Exception("Login failed for user 'velodrome' pwd=hunter2")),
            "Database unavailable",
            "hunter2",
        ),
        (
            ConfigError(r"VELODROME_ENV_FILE points to 'C:\VelodromeApp\.env.prod', which is not a file."),
            "Server settings are incomplete",
            "VelodromeApp",
        ),
    ],
)
def test_errors_return_503_and_the_reason_stays_in_the_log(make_client, error, detail, secret, caplog):
    def broken():
        raise error

    with caplog.at_level(logging.ERROR, logger="velodrome.api.app"):
        response = make_client(broken).get("/api/health")
    assert response.status_code == 503
    assert response.json() == {"detail": detail}
    assert secret not in response.text
    assert secret in caplog.text
