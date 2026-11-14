"""HTTP calls to the TrainingPeaks API.

- One request at a time, at least `request_interval` seconds apart (about 1 per second).
- 429 / 503 / 502 / 504 and network errors: wait (Retry-After if given, else 2, 4, 8, 16, 32 s) and retry.
- 401: ask the token provider for a fresh token once, then give up.
- 403: the coach account can't see this athlete -> AthleteBlocked (the job marks the rider blocked).
- Any other non-200, or a body that isn't JSON: TpError. Nothing is silently treated as "no data".

The client returns the raw body bytes as well as the parsed JSON, so the raw store saves exactly
what TP sent.
"""

from __future__ import annotations

import json
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from typing import Any

import httpx2 as httpx

RETRY_STATUSES = {429, 502, 503, 504}


class TpError(Exception):
    """A TrainingPeaks call failed."""

    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


class AthleteBlocked(TpError):
    """HTTP 403: the coach account has no access to this athlete."""


class TpAuthError(TpError):
    """HTTP 401 even after a token refresh."""


@dataclass(frozen=True)
class TpResponse:
    endpoint: str  # workouts / details / meanmaxes / timeinzones / metrics / athletes
    url: str
    status: int
    body: bytes
    data: Any


# Token provider: called with force=True after a 401 to get a newly refreshed token.
TokenProvider = Callable[..., str]


class TpClient:
    def __init__(
        self,
        api_base: str,
        token_provider: TokenProvider,
        *,
        request_interval: float = 1.0,
        max_retries: int = 5,
        transport: httpx.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
        timeout: float = 120.0,
    ):
        self._token = token_provider
        self._interval = request_interval
        self._retries = max_retries
        self._sleep = sleep
        self._clock = clock
        self._last_request: float | None = None
        self.calls = 0  # requests sent, for the run log
        self._http = httpx.Client(base_url=api_base, transport=transport, timeout=timeout)

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> TpClient:
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    # --- endpoints -------------------------------------------------------------------------

    def athletes(self) -> TpResponse:
        return self._get("athletes", "/v1/coach/athletes")

    def workouts(self, athlete: int, start: date, end: date) -> TpResponse:
        if (end - start).days > 45:
            raise ValueError("TP lists at most 45 days of workouts per call")
        return self._get("workouts", f"/v2/workouts/{athlete}/{start:%Y-%m-%d}/{end:%Y-%m-%d}")

    def details(self, athlete: int, workout: int) -> TpResponse:
        return self._get("details", f"/v2/workouts/{athlete}/id/{workout}/details")

    def meanmaxes(self, athlete: int, workout: int) -> TpResponse:
        return self._get("meanmaxes", f"/v2/workouts/{athlete}/id/{workout}/meanmaxes")

    def timeinzones(self, athlete: int, workout: int) -> TpResponse:
        return self._get("timeinzones", f"/v2/workouts/{athlete}/id/{workout}/timeinzones")

    def metrics(self, athlete: int, start: date, end: date) -> TpResponse:
        return self._get("metrics", f"/v2/metrics/{athlete}/{start:%Y-%m-%d}/{end:%Y-%m-%d}")

    # --- transport -------------------------------------------------------------------------

    def _get(self, endpoint: str, path: str) -> TpResponse:
        refreshed = False
        attempt = 0
        while True:
            self._wait_turn()
            headers = {"Authorization": f"Bearer {self._token(force=False)}", "Accept": "application/json"}
            try:
                response = self._http.get(path, headers=headers)
            except httpx.TransportError as exc:
                attempt += 1
                if attempt > self._retries:
                    raise TpError(f"{endpoint}: network error after {self._retries} retries: {exc}") from exc
                self._sleep(_backoff(attempt, None))
                continue
            finally:
                self.calls += 1

            status = response.status_code
            if status == 200:
                return TpResponse(endpoint, path, status, response.content, _json(endpoint, response.content))
            if status == 401 and not refreshed:
                refreshed = True
                self._token(force=True)
                continue
            if status == 401:
                raise TpAuthError(f"{endpoint}: 401 Unauthorized after a token refresh", status)
            if status == 403:
                raise AthleteBlocked(f"{endpoint}: 403 Forbidden (no access to this athlete)", status)
            if status in RETRY_STATUSES:
                attempt += 1
                if attempt > self._retries:
                    raise TpError(f"{endpoint}: HTTP {status} after {self._retries} retries", status)
                self._sleep(_backoff(attempt, response.headers.get("Retry-After")))
                continue
            raise TpError(f"{endpoint}: HTTP {status}: {response.text[:300]}", status)

    def _wait_turn(self) -> None:
        now = self._clock()
        if self._last_request is not None:
            wait = self._interval - (now - self._last_request)
            if wait > 0:
                self._sleep(wait)
                now = self._clock()
        self._last_request = now


def _backoff(attempt: int, retry_after: str | None) -> float:
    if retry_after:
        try:
            return min(max(float(retry_after), 1.0), 300.0)
        except ValueError:
            pass
    return float(2**attempt)  # 2, 4, 8, 16, 32


def _json(endpoint: str, body: bytes) -> Any:
    if not body.strip():
        return None
    try:
        return json.loads(body)
    except ValueError as exc:
        raise TpError(f"{endpoint}: response is not JSON ({exc})") from exc
