from datetime import datetime

from fastapi.testclient import TestClient

from velodrome.api.app import create_app
from velodrome.api.deps import get_connection
from velodrome.api.ride import Point, build_ride, hide_route_ends
from velodrome.data.rules import BEST_POWER_COLUMNS, power_and_hr_columns, stream_hr_apply


def ride_row(**over):
    base = {
        "workout_id": 42,
        "cyclist_id": 7,
        "full_name": "Ada  Rider",
        "workout_datetime": datetime(2024, 5, 1, 9, 30),
        "workout_title": "Stage 2",
        "hours": 3.5,
        "distance_km": 110.4,
        "elevation_m": 1800,
        "tss": 190,
        "intensity_factor": 0.78,
        "avg_power": 230,
        "normalized_power": 270,
        "avg_hr": None,
        "has_power_curve": 1,
        "hr_from_minutes": 0,
    }
    base |= {f"best_{sec}": None for _, sec in BEST_POWER_COLUMNS}
    return base | over


def point(minute, km, **over):
    base = {
        "minute": minute, "power": 200, "heart_rate": 140, "cadence": 90, "speed_kmh": 32.0, "altitude_m": 100,
        "distance_km": km, "left_pct": 49.5, "temperature_c": 20, "lat": 32.1, "lon": 34.8,
    }
    return base | over


def test_ride_summary_heart_rate_from_minutes_when_summary_has_none():
    points = [point(0, 0.2, heart_rate=130), point(1, 0.8, heart_rate=None), point(2, 1.4, heart_rate=150), point(3, 2.0, heart_rate=20)]
    ride = build_ride(ride_row(), points)
    assert ride.rider_name == "Ada Rider"
    assert ride.is_race
    assert ride.summary.avg_hr == 140  # (130 + 150) / 2; the 20 bpm minute is outside 60–210
    assert ride.summary.avg_hr_source == "minutes"


def test_summary_heart_rate_wins():
    ride = build_ride(ride_row(avg_hr=151), [point(0, 0.2, heart_rate=120)])
    assert (ride.summary.avg_hr, ride.summary.avg_hr_source) == (151, "summary")


def test_best_power_drops_impossible_values():
    ride = build_ride(ride_row(best_5=1650.4, best_10=3670, best_60=-1, best_1200=360), [])
    assert [(b.seconds, b.watts) for b in ride.best_power] == [(5, 1650), (1200, 360)]


def test_no_minute_data_means_no_points_and_nothing_hidden():
    ride = build_ride(ride_row(), [])
    assert ride.points == [] and ride.route_ends_hidden is False


def P(minute, km, lat=32.0):
    return Point(minute=minute, power=None, heart_rate=None, cadence=None, speed_kmh=None, altitude_m=None,
                 distance_km=km, left_pct=None, temperature_c=None, lat=lat, lon=34.0 if lat is not None else None)


def test_route_ends_hidden_by_distance():
    pts = [P(0, 0.0), P(1, 0.6), P(2, 1.2), P(3, 5.0), P(4, 9.2), P(5, 9.6)]
    assert hide_route_ends(pts) == 4  # two at each end
    assert [p.lat is not None for p in pts] == [False, False, True, True, False, False]
    assert all(p.lon is None for p in pts if p.lat is None)


def test_route_ends_hidden_by_time_without_distance():
    pts = [P(m, None) for m in range(10)]
    hide_route_ends(pts)
    # Minutes 0–2 and 7–9 (within 3 minutes of the start or the end, minute 9) are hidden.
    assert [p.lat is not None for p in pts] == [False, False, False, True, True, True, True, False, False, False]


def test_stream_heart_rate_sql():
    apply = stream_hr_apply("r", "s")
    assert "OUTER APPLY" in apply and "d.w_id = r.workout_id" in apply and ") AS s" in apply
    columns, joins = power_and_hr_columns("r", stream_alias="s")
    assert "COALESCE(" in columns and "s.hr" in columns and "OUTER APPLY" in joins
    columns, joins = power_and_hr_columns("r")
    assert "COALESCE(" not in columns and "OUTER APPLY" not in joins


class FakeResult:
    def __init__(self, rows):
        self.rows = rows

    def mappings(self):
        return self

    def first(self):
        return self.rows[0] if self.rows else None

    def __iter__(self):
        return iter(self.rows)


class FakeConnection:
    def __init__(self, ride=None, points=()):
        self.ride, self.points = ride, list(points)

    def execute(self, statement, params=None):
        if "FROM dbo.workout_details" in str(statement) and "OUTER APPLY" not in str(statement):
            return FakeResult(self.points)
        return FakeResult([self.ride] if self.ride else [])


def client(conn):
    app = create_app()
    app.dependency_overrides[get_connection] = lambda: conn
    return TestClient(app)


def test_ride_endpoint():
    body = client(FakeConnection(ride_row(), [point(0, 0.2), point(1, 3.0)])).get("/api/rides/42").json()
    assert body["id"] == 42 and len(body["points"]) == 2 and body["route_ends_hidden"] is True
    assert client(FakeConnection()).get("/api/rides/42").status_code == 404
    assert client(FakeConnection()).get("/api/rides/0").status_code == 422
