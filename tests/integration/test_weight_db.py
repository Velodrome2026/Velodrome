"""Reading weights, with made-up riders that are rolled back."""

from datetime import datetime

import pytest
from sqlalchemy import text

from velodrome.data.weight import RiderWeights, WeighIn, read_weights

pytestmark = pytest.mark.integration


def _weigh_in(conn, rider, at, kg):
    conn.execute(
        text("INSERT INTO dbo.metrics (athlete_id, date_time, weight_in_kilograms) VALUES (:rider, :at, :kg)"),
        {"rider": rider, "at": at, "kg": kg},
    )


def _profile(conn, rider, kg):
    conn.execute(text("UPDATE dbo.cyclists SET pcs_weight = :kg WHERE cyclist_id = :rider"), {"rider": rider, "kg": kg})


def test_each_rider_gets_their_own_weights_oldest_first_without_impossible_ones(rollback_conn, test_cyclist):
    other = rollback_conn.execute(
        text("INSERT INTO dbo.cyclists (full_name) OUTPUT inserted.cyclist_id VALUES ('Second Test Rider')")
    ).scalar_one()
    for day, kg in ((9, 71.0), (8, 70.0), (7, 42.5), (6, 101.0), (5, None)):
        _weigh_in(rollback_conn, test_cyclist, datetime(2031, 5, day), kg)
    _profile(rollback_conn, test_cyclist, 7.0)
    _profile(rollback_conn, other, 65.0)
    assert read_weights(rollback_conn, [other, test_cyclist]) == {
        other: RiderWeights((), 65.0),
        test_cyclist: RiderWeights((WeighIn(datetime(2031, 5, 8), 70.0), WeighIn(datetime(2031, 5, 9), 71.0)), None),
    }
