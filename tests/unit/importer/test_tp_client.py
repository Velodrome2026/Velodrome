from datetime import date

import httpx2 as httpx
import pytest

from velodrome.importer.tp_client import AthleteBlocked, TpAuthError, TpClient, TpError


class FakeClock:
    def __init__(self):
        self.now = 0.0
        self.sleeps: list[float] = []

    def clock(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.now += seconds


class Tokens:
    def __init__(self):
        self.forced = 0

    def __call__(self, force: bool = False) -> str:
        if force:
            self.forced += 1
        return f"token-{self.forced}"


def make_client(handler, **kwargs):
    clock = FakeClock()
    tokens = Tokens()
    client = TpClient(
        "https://api.example",
        tokens,
        transport=httpx.MockTransport(handler),
        sleep=clock.sleep,
        clock=clock.clock,
        **kwargs,
    )
    return client, clock, tokens


def test_builds_the_documented_urls_and_sends_the_bearer_token():
    seen = []

    def handler(request):
        seen.append((request.url.path, request.headers["Authorization"]))
        return httpx.Response(200, json=[])

    client, _, _ = make_client(handler)
    client.workouts(123, date(2026, 10, 1), date(2026, 10, 31))
    client.details(123, 9)
    client.meanmaxes(123, 9)
    client.timeinzones(123, 9)
    client.metrics(123, date(2026, 10, 1), date(2026, 10, 31))
    client.athletes()
    assert [p for p, _ in seen] == [
        "/v2/workouts/123/2026-10-01/2026-10-31",
        "/v2/workouts/123/id/9/details",
        "/v2/workouts/123/id/9/meanmaxes",
        "/v2/workouts/123/id/9/timeinzones",
        "/v2/metrics/123/2026-10-01/2026-10-31",
        "/v1/coach/athletes",
    ]
    assert all(auth == "Bearer token-0" for _, auth in seen)
    assert client.calls == 6


def test_keeps_at_least_the_interval_between_requests():
    client, clock, _ = make_client(lambda r: httpx.Response(200, json={}), request_interval=1.0)
    for _ in range(3):
        client.athletes()
    assert clock.sleeps == [1.0, 1.0]


def test_refuses_more_than_45_days():
    client, _, _ = make_client(lambda r: httpx.Response(200, json=[]))
    with pytest.raises(ValueError):
        client.workouts(1, date(2026, 1, 1), date(2026, 3, 1))


def test_retries_429_honouring_retry_after_then_succeeds():
    answers = iter([httpx.Response(429, headers={"Retry-After": "7"}), httpx.Response(503), httpx.Response(200, json=[1])])
    client, clock, _ = make_client(lambda r: next(answers), request_interval=0.5)
    response = client.athletes()
    assert response.data == [1]
    assert 7.0 in clock.sleeps and 4.0 in clock.sleeps  # Retry-After, then backoff 2**2


def test_gives_up_after_max_retries():
    client, _, _ = make_client(lambda r: httpx.Response(503), max_retries=2)
    with pytest.raises(TpError) as err:
        client.athletes()
    assert err.value.status == 503
    assert client.calls == 3


def test_401_forces_one_token_refresh_then_retries():
    answers = iter([httpx.Response(401), httpx.Response(200, json={"ok": True})])
    client, _, tokens = make_client(lambda r: next(answers))
    assert client.athletes().data == {"ok": True}
    assert tokens.forced == 1


def test_second_401_is_an_auth_error():
    client, _, tokens = make_client(lambda r: httpx.Response(401))
    with pytest.raises(TpAuthError):
        client.athletes()
    assert tokens.forced == 1


def test_403_means_the_athlete_is_blocked():
    client, _, _ = make_client(lambda r: httpx.Response(403))
    with pytest.raises(AthleteBlocked):
        client.workouts(5, date(2026, 1, 1), date(2026, 1, 31))


def test_other_errors_and_non_json_bodies_are_errors_not_empty_data():
    client, _, _ = make_client(lambda r: httpx.Response(500, text="boom"))
    with pytest.raises(TpError):
        client.athletes()
    client, _, _ = make_client(lambda r: httpx.Response(200, text="<html>login</html>"))
    with pytest.raises(TpError):
        client.athletes()


def test_keeps_the_raw_body_bytes():
    client, _, _ = make_client(lambda r: httpx.Response(200, content=b'{"a": 1}'))
    response = client.athletes()
    assert response.body == b'{"a": 1}'
    assert response.data == {"a": 1}


def test_token_error_names_the_oauth_reason_only():
    from velodrome.importer.token import _oauth_reason

    req = httpx.Request("POST", "https://oauth.example/token")
    assert _oauth_reason(httpx.Response(400, json={"error": "invalid_grant", "x": "secret"}, request=req)) == " (invalid_grant)"
    assert _oauth_reason(httpx.Response(400, text="<html>", request=req)) == ""


def test_refresh_token_taken_from_an_oauth_json_answer():
    import pytest

    from velodrome.importer.token import TokenError, _refresh_from

    assert _refresh_from('  {"access_token": "a", "refresh_token": "r1", "expires_in": 3600} ') == "r1"
    assert _refresh_from(" r2 ") == "r2"
    with pytest.raises(TokenError):
        _refresh_from('{"access_token": "a"}')
