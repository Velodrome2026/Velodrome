"""Limits repeated failed sign-ins, and requests for an account.

Counted in memory, because the API runs as one process (docs/operations/deploy.md); a restart clears it.
Failed sign-ins count per email and network address together, so a stranger can't lock a coach out from elsewhere,
and per address over all emails, so one machine can't try every account.
"""

from __future__ import annotations

import math
import time
from collections.abc import Callable
from threading import Lock

WINDOW_SECONDS = 15 * 60
MAX_PER_EMAIL_AND_ADDRESS = 5
MAX_PER_ADDRESS = 30

MAX_SIGNUPS_PER_EMAIL = 5
MAX_SIGNUPS_PER_ADDRESS = 30


class LoginLimiter:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._lock = Lock()  # requests run in several threads
        self._attempts: dict[str, list[tuple[float, str]]] = {}  # address -> (time, email), oldest first

    def start(self, email: str, address: str) -> int:
        """Count an attempt before the password is checked, so parallel requests can't slip past the limit.

        Returns 0, or the seconds to wait when there were too many (that attempt isn't counted).
        """
        with self._lock:
            now = self._clock()
            self._forget_old(now)
            from_address = self._attempts.get(address, [])
            same_email = [attempt for attempt in from_address if attempt[1] == email]
            waits = [
                attempts[-limit][0] + WINDOW_SECONDS - now
                for attempts, limit in ((same_email, MAX_PER_EMAIL_AND_ADDRESS), (from_address, MAX_PER_ADDRESS))
                if len(attempts) >= limit
            ]
            if waits:
                return max(1, math.ceil(max(waits)))
            self._attempts[address] = [*from_address, (now, email)]
            return 0

    def succeeded(self, email: str, address: str) -> None:
        """Forget this login's failures. Other failures from the same address still count."""
        with self._lock:
            self._attempts[address] = [a for a in self._attempts.get(address, []) if a[1] != email]

    def _forget_old(self, now: float) -> None:
        recent = {k: [a for a in attempts if now - a[0] < WINDOW_SECONDS] for k, attempts in self._attempts.items()}
        self._attempts = {address: attempts for address, attempts in recent.items() if attempts}


class SignupLimiter:
    """Counts requests for an account, per email and per network address. Separate from the failed sign-ins."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._lock = Lock()
        self._requests: list[tuple[float, str, str]] = []  # (time, email, address), oldest first

    def start(self, email: str, address: str) -> int:
        """Count a request. Returns 0, or the seconds to wait when there were too many (then it isn't counted)."""
        with self._lock:
            now = self._clock()
            self._requests = [r for r in self._requests if now - r[0] < WINDOW_SECONDS]
            same_email = [r[0] for r in self._requests if r[1] == email]
            same_address = [r[0] for r in self._requests if r[2] == address]
            waits = [
                times[-limit] + WINDOW_SECONDS - now
                for times, limit in ((same_email, MAX_SIGNUPS_PER_EMAIL), (same_address, MAX_SIGNUPS_PER_ADDRESS))
                if len(times) >= limit
            ]
            if waits:
                return max(1, math.ceil(max(waits)))
            self._requests.append((now, email, address))
            return 0
