from datetime import date, datetime

import pytest

from velodrome.api import maps
from velodrome.api.contract import MAX_RIDERS, SAMPLE_HEADER
from velodrome.api.maps import LOCATIONS_SQL, ROUTES_SQL, build_locations, build_routes

LOCATIONS, ROUTES = "/api/maps/locations", "/api/maps/routes"
START = datetime(2024, 5, 31, 9)


def location_row(**over):
    return {
        "cyclist_id": 1, "workout_datetime": START, "mil_s_offset": 0, "position_lat": 31.5, "position_long": 34.5,
    } | over  # fmt: skip


def point_row(**over):
    return {
        "workout_id": 10, "cyclist_id": 1, "workout_datetime": START, "position_lat": 31.5, "position_long": 34.5,
    } | over  # fmt: skip


class FakeConnection:
    """Answers the maps queries, and keeps the values of the last one."""

    def __init__(self, locations=(), points=()):
        self.answers = {LOCATIONS_SQL: list(locations), ROUTES_SQL: list(points)}
        self.params = None

    def execute(self, statement, params):
        self.rows, self.params = self.answers[statement], params
        return self

    def mappings(self):
        return self

    def all(self):
        return self.rows


@pytest.fixture
def get(make_coach_client):
    return lambda conn, path, **params: make_coach_client(lambda: conn).get(path, params=params)


# --- locations


def test_locations_are_in_the_order_of_the_request_and_a_rider_without_one_has_null():
    locations = build_locations([3, 1, 2], [location_row(cyclist_id=1), location_row(cyclist_id=3)])
    assert [(loc.rider_id, loc.position is None, loc.recorded_at is None) for loc in locations] == [
        (3, False, False), (1, False, False), (2, True, True),
    ]  # fmt: skip


def test_location_time_is_the_time_of_that_minute_not_the_start_of_the_ride():
    [location] = build_locations([1], [location_row(mil_s_offset=90 * 60_000)])
    assert location.recorded_at == datetime(2024, 5, 31, 10, 30)


def test_locations_endpoint_returns_real_data(get):
    response = get(FakeConnection(locations=[location_row()]), LOCATIONS, rider_ids=[1, 2])
    assert response.json() == [
        {"rider_id": 1, "position": {"latitude": 31.5, "longitude": 34.5}, "recorded_at": "2024-05-31T09:00:00"},
        {"rider_id": 2, "position": None, "recorded_at": None},
    ]
    assert SAMPLE_HEADER not in response.headers


def test_locations_look_back_seven_days(get, monkeypatch):
    monkeypatch.setattr(maps, "_today", lambda: date(2026, 3, 5))
    conn = FakeConnection()
    get(conn, LOCATIONS, rider_ids=[1])
    assert conn.params == {"rider_ids": [1], "start": datetime(2026, 2, 26), "end": datetime(2026, 3, 7)}


# --- routes


def test_points_are_grouped_by_ride_and_keep_their_order():
    routes = build_routes([
        point_row(position_lat=1.0), point_row(position_lat=3.0), point_row(position_lat=2.0),
        point_row(workout_id=11, position_lat=9.0),
    ])  # fmt: skip
    assert [(r.ride_id, [p.latitude for p in r.points]) for r in routes] == [(10, [1.0, 3.0, 2.0]), (11, [9.0])]


def test_ride_without_gps_is_a_route_without_points():
    [route] = build_routes([point_row(position_lat=None, position_long=None)])
    assert (route.ride_id, route.points) == (10, [])


def test_position_on_the_equator_is_kept():
    [route] = build_routes([point_row(position_lat=0.0)])
    assert [(p.latitude, p.longitude) for p in route.points] == [(0.0, 34.5)]


def test_routes_endpoint_returns_real_data_of_the_whole_day(get):
    conn = FakeConnection(points=[point_row()])
    response = get(conn, ROUTES, rider_ids=[1], day="2024-05-31")
    assert response.json() == [
        {
            "ride_id": 10, "rider_id": 1, "started_at": "2024-05-31T09:00:00",
            "points": [{"latitude": 31.5, "longitude": 34.5}],
        }
    ]  # fmt: skip
    assert SAMPLE_HEADER not in response.headers
    assert (conn.params["start"], conn.params["end"]) == (datetime(2024, 5, 31), datetime(2024, 6, 1))


def test_day_without_rides_is_an_empty_list(get):
    response = get(FakeConnection(), ROUTES, rider_ids=[1], day="2024-05-31")
    assert (response.status_code, response.json()) == (200, [])


# --- wrong input


@pytest.mark.parametrize(("path", "params"), [
    (LOCATIONS, {}),
    (LOCATIONS, {"rider_ids": [0]}),
    (LOCATIONS, {"rider_ids": list(range(1, MAX_RIDERS + 2))}),
    (ROUTES, {"rider_ids": [1]}),
    (ROUTES, {"day": "2024-05-31"}),
    (ROUTES, {"rider_ids": [1], "day": "2024-02-30"}),
])
def test_wrong_input_is_refused_before_the_database_is_read(get, path, params):
    conn = FakeConnection()
    assert get(conn, path, **params).status_code == 422
    assert conn.params is None
