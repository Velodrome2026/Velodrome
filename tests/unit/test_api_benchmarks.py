"""GET /api/power-benchmarks and its table."""

from velodrome.api.contract import SAMPLE_HEADER
from velodrome.data.benchmarks import BENCHMARKS, PERCENTILES
from velodrome.data.metrics import RADAR_DURATIONS


def test_the_endpoint_gives_every_radar_duration_in_both_units(make_coach_client):
    response = make_coach_client().get("/api/power-benchmarks")
    assert response.status_code == 200
    assert SAMPLE_HEADER not in response.headers
    rows = response.json()
    assert [(r["unit"], r["duration"]) for r in rows] == [(u, d) for u in ("W", "W/kg") for d in RADAR_DURATIONS]
    assert rows[6] == {"duration": "20min", "unit": "W", "p10": 369, "p25": 387, "p50": 403, "p75": 425, "p90": 453}


def test_a_higher_percentile_is_more_power_and_a_longer_duration_is_less():
    for durations in BENCHMARKS.values():
        for levels in durations.values():
            assert list(levels) == sorted(set(levels))
        for column in zip(*durations.values()):
            assert list(column) == sorted(set(column), reverse=True)


def test_the_75th_percentile_holds_the_four_limits_of_the_rider_classes():
    """The limits in #32 and on page 17 of the Feature Review."""
    p75 = PERCENTILES.index(75)
    limits = [("W", "5s"), ("W/kg", "5min"), ("W/kg", "20min"), ("W", "20min")]
    assert [BENCHMARKS[unit][duration][p75] for unit, duration in limits] == [1344, 7.34, 6.29, 425]
