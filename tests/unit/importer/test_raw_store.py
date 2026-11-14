from datetime import date

import pytest

from velodrome.importer.raw_store import RawStore, relative_path
from velodrome.importer.tp_client import TpResponse


def test_paths():
    assert relative_path("details", 7, date(2026, 10, 1), workout=99).as_posix() == "7/2026-10/99.details.json.gz"
    assert (
        relative_path("workouts", 7, date(2026, 10, 1), start=date(2026, 10, 1), end=date(2026, 10, 31)).as_posix()
        == "7/2026-10/workouts_2026-10-01_2026-10-31.json.gz"
    )
    with pytest.raises(ValueError):
        relative_path("details", 7, date(2026, 10, 1))


def test_save_and_load_round_trip_without_a_database(tmp_path):
    store = RawStore(tmp_path)
    body = b'[{"Id": 1}]'
    month, start, end = date(2026, 10, 1), date(2026, 10, 1), date(2026, 10, 31)
    path = store.save(TpResponse("workouts", "/x", 200, body, [{"Id": 1}]), athlete=7, month=month, start=start, end=end)
    assert path.exists() and not path.with_name(path.name + ".tmp").exists()
    assert store.load("workouts", 7, month, start=start, end=end) == [{"Id": 1}]
    assert store.load("workouts", 7, month, start=start, end=date(2026, 10, 30)) is None
    assert store.months(7) == [month]
    assert store.lists_in("workouts", 7, month) == [(start, end)]
    store.save(TpResponse("details", "/y", 200, b"{}", {}), athlete=7, month=month, workout=5)
    assert store.load("details", 7, month, workout=5) == {}
