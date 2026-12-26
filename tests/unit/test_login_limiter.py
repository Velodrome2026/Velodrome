import pytest

from velodrome.accounts.limiter import (
    MAX_PER_ADDRESS,
    MAX_PER_EMAIL_AND_ADDRESS,
    WINDOW_SECONDS,
    LoginLimiter,
    SignupLimiter,
)


class Clock:
    now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def limiter(clock):
    return LoginLimiter(clock)


def fail(limiter, times, email="coach@x.test", address="203.0.113.5"):
    return [limiter.start(email, address) for _ in range(times)]


def test_sixth_failure_for_the_same_email_and_address_must_wait(limiter):
    assert fail(limiter, MAX_PER_EMAIL_AND_ADDRESS) == [0] * 5
    assert fail(limiter, 1) == [WINDOW_SECONDS]


def test_a_stranger_does_not_lock_the_coach_out_elsewhere(limiter):
    fail(limiter, 6)
    assert fail(limiter, 1, address="198.51.100.7") == [0]
    assert fail(limiter, 1, email="other@x.test") == [0]


def test_one_address_cannot_try_every_account(limiter):
    waits = [limiter.start(f"user{i}@x.test", "203.0.113.5") for i in range(MAX_PER_ADDRESS + 1)]
    assert waits[:-1] == [0] * 30
    assert waits[-1] > 0


def test_the_wait_gets_shorter_and_then_attempts_are_allowed_again(limiter, clock):
    fail(limiter, 5)
    clock.now += WINDOW_SECONDS - 10
    assert fail(limiter, 1) == [10]
    clock.now += 10
    assert fail(limiter, 1) == [0]


def test_blocked_attempts_do_not_extend_the_wait(limiter, clock):
    fail(limiter, 5)
    clock.now += WINDOW_SECONDS / 2
    fail(limiter, 20)
    clock.now += WINDOW_SECONDS / 2
    assert fail(limiter, 1) == [0]


def test_a_successful_sign_in_clears_that_login_only(limiter):
    fail(limiter, 25, email="victim@x.test")  # 5 count, 20 are refused
    for i in range(22):
        limiter.start(f"user{i}@x.test", "203.0.113.5")
    fail(limiter, 3)
    limiter.succeeded("coach@x.test", "203.0.113.5")
    assert fail(limiter, 3) == [0, 0, 0]  # the address is back at 27, so 3 more fit
    assert fail(limiter, 1)[0] > 0
    assert fail(limiter, 1, email="victim@x.test")[0] > 0


def test_old_attempts_are_dropped_from_memory(limiter, clock):
    for i in range(20):
        limiter.start(f"user{i}@x.test", f"203.0.113.{i}")
    clock.now += WINDOW_SECONDS
    limiter.start("coach@x.test", "198.51.100.7")
    assert list(limiter._attempts) == ["198.51.100.7"]


# --- Requests for an account


def test_sign_ups_count_per_email_from_any_address_and_per_address_for_any_email(clock):
    limiter = SignupLimiter(clock)
    assert [limiter.start("noa@x.test", f"203.0.113.{i}") for i in range(6)] == [0] * 5 + [WINDOW_SECONDS]
    assert [limiter.start(f"user{i}@x.test", "198.51.100.7") for i in range(31)] == [0] * 30 + [WINDOW_SECONDS]
    assert limiter.start("other@x.test", "203.0.113.9") == 0


def test_sign_ups_are_allowed_again_after_the_window_and_then_forgotten(clock):
    limiter = SignupLimiter(clock)
    for _ in range(5):
        limiter.start("noa@x.test", "203.0.113.5")
    clock.now += WINDOW_SECONDS - 10
    assert limiter.start("noa@x.test", "203.0.113.5") == 10
    clock.now += 10
    assert limiter.start("noa@x.test", "203.0.113.5") == 0
    assert len(limiter._requests) == 1
