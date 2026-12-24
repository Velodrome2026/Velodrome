"""GET /api/maps/locations and /api/maps/routes on a real database. Added rows are rolled back."""

from datetime import date, datetime, time, timedelta

import pytest
from sqlalchemy import text

from velodrome.api import maps

pytestmark = pytest.mark.integration

DAY = date(2024, 5, 10)
TODAY = date(2031, 5, 20)
TP_ID = 9_200_000_000
HERE, THERE = (31.25, 34.75), (32.0, 35.0)
NO_GPS = (None, None)


@pytest.fixture
def client(coach_client):
    return coach_client


@pytest.fixture
def add_ride(rollback_conn, test_cyclist):
    """Stores a ride with one (latitude, longitude) per minute, and returns its workout_id."""

    def add(at, points=(), hours=2.0, tp_id=None):
        ride = rollback_conn.execute(
            text(
                "INSERT INTO dbo.workouts (cyclist_id, workout_tp_id, workout_datetime, total_time) "
                "OUTPUT inserted.workout_id VALUES (:rider, :tp_id, :at, :hours)"
            ),
            {"rider": test_cyclist, "tp_id": tp_id, "at": at, "hours": hours},
        ).scalar_one()
        for minute, (latitude, longitude) in enumerate(points):
            rollback_conn.execute(
                text(
                    "INSERT INTO dbo.workout_details (w_id, mil_s_offset, position_lat, position_long) "
                    "VALUES (:ride, :offset, :latitude, :longitude)"
                ),
                {"ride": ride, "offset": minute * 60_000, "latitude": latitude, "longitude": longitude},
            )
        return ride

    return add


@pytest.fixture
def location(client, test_cyclist, monkeypatch):
    monkeypatch.setattr(maps, "_today", lambda: TODAY)

    def get():
        response = client.get("/api/maps/locations", params={"rider_ids": [test_cyclist]})
        assert response.status_code == 200, response.text
        [found] = response.json()
        position = found["position"]
        return position and (position["latitude"], position["longitude"]), found["recorded_at"]

    return get


@pytest.fixture
def routes(client, test_cyclist):
    """{ride id: [(latitude, longitude), ...]} of a day."""

    def get(day=DAY):
        response = client.get("/api/maps/routes", params={"rider_ids": [test_cyclist], "day": day.isoformat()})
        assert response.status_code == 200, response.text
        found = response.json()
        assert all(r["rider_id"] == test_cyclist for r in found)
        routes = {r["ride_id"]: [(p["latitude"], p["longitude"]) for p in r["points"]] for r in found}
        assert len(routes) == len(found)
        return routes

    return get


def days_ago(days, at=time(9)):
    return datetime.combine(TODAY - timedelta(days=days), at)


# --- locations


def test_last_position_of_the_newest_ride_with_its_time(add_ride, location):
    add_ride(days_ago(3), [THERE])
    add_ride(days_ago(2), [THERE, THERE, HERE])
    assert location() == (HERE, (days_ago(2) + timedelta(minutes=2)).isoformat())


def test_minutes_and_rides_without_a_position_are_skipped(add_ride, location):
    add_ride(days_ago(2), [THERE, HERE, NO_GPS, (0, 0), (500, 34)])
    add_ride(days_ago(1), [NO_GPS, NO_GPS])
    add_ride(days_ago(0, time(0)))
    assert location() == (HERE, (days_ago(2) + timedelta(minutes=1)).isoformat())


def test_ride_seven_days_ago_counts_and_eight_days_ago_does_not(add_ride, location):
    add_ride(days_ago(8, time(23, 59)), [THERE])
    assert location() == (None, None)
    add_ride(days_ago(7, time(0)), [HERE])
    assert location()[0] == HERE


def test_ride_on_a_date_that_has_not_started_here_yet_counts_but_a_later_one_does_not(add_ride, location):
    add_ride(days_ago(-1), [HERE])
    add_ride(days_ago(-2), [THERE])
    assert location()[0] == HERE


def test_rider_who_does_not_exist_has_no_location(client):
    response = client.get("/api/maps/locations", params={"rider_ids": [2_000_000_000]})
    assert response.json() == [{"rider_id": 2_000_000_000, "position": None, "recorded_at": None}]


def test_time_comes_from_the_copy_with_a_ride_time_and_the_position_from_the_one_with_gps(add_ride, location):
    add_ride(days_ago(4, time(0)), [THERE, HERE], hours=None, tp_id=TP_ID)
    add_ride(days_ago(2), tp_id=TP_ID)
    add_ride(days_ago(3), [THERE])
    assert location() == (HERE, (days_ago(2) + timedelta(minutes=1)).isoformat())


def test_minute_with_an_impossible_time_is_skipped(add_ride, rollback_conn, location):
    ride = add_ride(days_ago(1), [HERE])
    rollback_conn.execute(
        text("INSERT INTO dbo.workout_details (w_id, mil_s_offset, position_lat, position_long) VALUES (:r, :o, 1, 1)"),
        {"r": ride, "o": 7 * 24 * 60 * 60_000},
    )
    assert location() == (HERE, days_ago(1).isoformat())


# --- routes


def test_route_with_missing_points_keeps_the_rest_in_order(add_ride, routes):
    ride = add_ride(datetime.combine(DAY, time(9)), [HERE, NO_GPS, (0, 0), (31, 200), THERE, HERE])
    assert routes() == {ride: [HERE, THERE, HERE]}


def test_position_on_the_equator_or_the_prime_meridian_is_real(add_ride, routes):
    ride = add_ride(datetime.combine(DAY, time(9)), [(0, 34), (51, 0)])
    assert routes() == {ride: [(0, 34), (51, 0)]}


def test_a_day_runs_from_midnight_to_midnight(add_ride, routes):
    first = add_ride(datetime.combine(DAY, time(0)), [HERE])
    late = add_ride(datetime.combine(DAY, time(23, 30)), [THERE])
    next_day = add_ride(datetime.combine(DAY + timedelta(days=1), time(0)), [HERE])
    assert routes() == {first: [HERE], late: [THERE]}
    assert routes(DAY + timedelta(days=1)) == {next_day: [HERE]}


def test_works_for_a_day_in_2026(add_ride, routes):
    ride = add_ride(datetime(2026, 11, 3, 9), [HERE, THERE])
    assert routes(date(2026, 11, 3)) == {ride: [HERE, THERE]}


def test_ride_without_gps_has_no_points_and_a_planned_workout_is_no_ride(add_ride, routes):
    ridden = add_ride(datetime.combine(DAY, time(9)))
    add_ride(datetime.combine(DAY, time(15)), hours=None)
    assert routes() == {ridden: []}


def test_ride_stored_twice_has_the_day_and_time_of_one_copy_and_the_points_of_the_other(
    add_ride, routes, client, test_cyclist
):
    """As in the real data: the copy with GPS has no ride time and starts at 00:00, often on another day."""
    day_before = DAY - timedelta(days=1)
    add_ride(datetime.combine(day_before, time(0)), [HERE, THERE], hours=None, tp_id=TP_ID)
    timed = add_ride(datetime.combine(DAY, time(9)), tp_id=TP_ID)
    assert routes() == {timed: [HERE, THERE]}
    assert routes(day_before) == {}
    [route] = client.get("/api/maps/routes", params={"rider_ids": [test_cyclist], "day": DAY.isoformat()}).json()
    assert route["started_at"] == f"{DAY}T09:00:00"


def test_two_equal_copies_are_one_route(add_ride, routes):
    first = add_ride(datetime.combine(DAY, time(9)), [HERE], tp_id=TP_ID)
    add_ride(datetime.combine(DAY, time(9)), [HERE], tp_id=TP_ID)
    assert routes() == {first: [HERE]}


def test_planned_copy_does_not_hide_the_ride(add_ride, routes):
    at = datetime.combine(DAY, time(9))
    add_ride(at, hours=None, tp_id=TP_ID)
    ride = add_ride(at, tp_id=TP_ID)
    assert routes() == {ride: []}


@pytest.mark.parametrize("day", [date.min, date.max])
def test_first_and_last_possible_day_do_not_break_the_query(routes, day):
    assert routes(day) == {}
