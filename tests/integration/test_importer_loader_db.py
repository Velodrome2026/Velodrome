"""Loader against a real SQL Server: every test runs in a transaction that is rolled back."""

import json
from datetime import datetime
from pathlib import Path

import pytest
from sqlalchemy import text

from velodrome.importer import mapping as m
from velodrome.importer.loader import Existing, existing_workouts, load_ride, needs_load, upsert_metrics

pytestmark = pytest.mark.integration

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "tp"


def fixture(name):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def ride_parts(cyclist_id):
    w = fixture("workouts.json")[0]
    samples = m.parse_samples(fixture("details.json"))
    summaries = m.summary_rows(w, m.parse_meanmaxes(fixture("meanmaxes.json")), m.parse_timeinzones(fixture("timeinzones.json")), samples)
    return m.workout_row(w, cyclist_id), summaries, m.minute_rows(samples)


def columns(conn, table):
    return set(conn.execute(text("SELECT name FROM sys.columns WHERE object_id = OBJECT_ID(:t)"), {"t": f"dbo.{table}"}).scalars())


def test_every_mapped_column_exists_in_the_real_tables(rollback_conn, test_cyclist):
    row, summaries, minutes = ride_parts(test_cyclist)
    assert set(row) <= columns(rollback_conn, "workouts")
    for table, values in summaries.items():
        assert set(values) <= columns(rollback_conn, table), table
    assert set(minutes[0]) <= columns(rollback_conn, "workout_details")
    assert set(m.METRIC_COLUMNS) <= columns(rollback_conn, "metrics")


def test_load_a_ride_then_load_it_again(rollback_conn, test_cyclist):
    conn = rollback_conn
    row, summaries, minutes = ride_parts(test_cyclist)
    wid, inserted = load_ride(conn, row, summaries, minutes)
    assert inserted
    stored = conn.execute(text("SELECT * FROM dbo.workouts WHERE workout_id = :w"), {"w": wid}).mappings().one()
    assert stored["workout_tp_id"] == 3100000001 and stored["cyclist_id"] == test_cyclist
    assert stored["distance"] == pytest.approx(98.45)
    assert stored["IF"] == pytest.approx(0.76)
    p = conn.execute(text("SELECT * FROM dbo.workouts_powers WHERE workout_id = :w"), {"w": wid}).mappings().one()
    assert p["power_20_minutes"] == 298.0 and p["power_zone_2"] == 4200
    h = conn.execute(text("SELECT * FROM dbo.workouts_hrs WHERE workout_id = :w"), {"w": wid}).mappings().one()
    assert h["hr_5_seconds"] == 139  # from the stream
    n = conn.execute(text("SELECT COUNT(*) FROM dbo.workout_details WHERE w_id = :w"), {"w": wid}).scalar()
    assert n == 4

    # same ride again, title changed in TP: same row, updated, nothing duplicated
    row2 = {**row, "workout_title": "Renamed in TP"}
    wid2, inserted2 = load_ride(conn, row2, summaries, minutes)
    assert (wid2, inserted2) == (wid, False)
    counts = conn.execute(
        text(
            "SELECT (SELECT COUNT(*) FROM dbo.workouts WHERE workout_tp_id = 3100000001),"
            " (SELECT COUNT(*) FROM dbo.workouts_powers WHERE workout_id = :w),"
            " (SELECT COUNT(*) FROM dbo.workout_details WHERE w_id = :w),"
            " (SELECT workout_title FROM dbo.workouts WHERE workout_id = :w)"
        ),
        {"w": wid},
    ).one()
    assert tuple(counts) == (1, 1, 4, "Renamed in TP")


def test_duplicate_tp_ids_update_the_lowest_workout_id(rollback_conn, test_cyclist):
    conn = rollback_conn
    ids = [
        conn.execute(
            text("INSERT INTO dbo.workouts (workout_tp_id, cyclist_id, workout_title) OUTPUT inserted.workout_id VALUES (3100000001, :c, 'copy')"),
            {"c": test_cyclist},
        ).scalar_one()
        for _ in range(2)
    ]
    found = existing_workouts(conn, [3100000001])[3100000001]
    assert found.workout_id == min(ids) and found.copies == 2
    row, summaries, minutes = ride_parts(test_cyclist)
    wid, inserted = load_ride(conn, row, summaries, minutes)
    assert (wid, inserted) == (min(ids), False)
    titles = conn.execute(text("SELECT workout_id, workout_title FROM dbo.workouts WHERE workout_tp_id = 3100000001 ORDER BY workout_id")).all()
    assert [t for _, t in titles] == ["Endurance + 3x10' tempo", "copy"]


def test_gap_check():
    old = Existing(1, 1, None, 1)
    assert needs_load(None, None)
    assert not needs_load(old, datetime(2026, 1, 1))  # old rows without a date: up to date
    loaded = Existing(1, 1, datetime(2026, 1, 1), 1)
    assert needs_load(loaded, datetime(2026, 1, 2)) and not needs_load(loaded, datetime(2026, 1, 1))
    assert needs_load(old, None, refetch=True)


def test_metrics_upsert(rollback_conn, test_cyclist):
    conn = rollback_conn
    rows = m.parse_metrics(fixture("metrics.json"))
    assert upsert_metrics(conn, test_cyclist, rows) == 2
    # again, with a changed value: still 2 rows, value updated, other columns kept
    rows[0].values = {"pulse": 41}
    upsert_metrics(conn, test_cyclist, rows)
    stored = conn.execute(
        text("SELECT date_time, pulse, HRV FROM dbo.metrics WHERE athlete_id = :c ORDER BY date_time"), {"c": test_cyclist}
    ).all()
    assert len(stored) == 2
    assert stored[0].pulse == 41 and stored[0].HRV == 128.0
