"""Raw store: every TrainingPeaks response is kept before it's loaded.

Body  -> gzip file under TP_RAW_DIR (never in git, never in the database: SQL Server Express caps a
         database at 10 GB):
           <tp_id>/<yyyy-mm>/workouts_<from>_<to>.json.gz
           <tp_id>/<yyyy-mm>/metrics_<from>_<to>.json.gz
           <tp_id>/<yyyy-mm>/<workout_tp_id>.<details|meanmaxes|timeinzones>.json.gz
         A newer response for the same thing replaces the file (written to a temp file, then renamed).
Log   -> one row in dbo.tp_raw per response (endpoint, ids, range, status, size, SHA-256, file path).

`reload` reads the files back, so a loader fix never needs new TP calls.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import os
from datetime import date
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, text

from velodrome.importer.token import utcnow
from velodrome.importer.tp_client import TpResponse

WORKOUT_ENDPOINTS = ("details", "meanmaxes", "timeinzones")


def relative_path(endpoint: str, athlete: int, month: date, *, workout: int | None = None,
                  start: date | None = None, end: date | None = None) -> Path:  # fmt: skip
    folder = Path(str(athlete)) / f"{month:%Y-%m}"
    if endpoint in WORKOUT_ENDPOINTS:
        if workout is None:
            raise ValueError(f"{endpoint} needs a workout id")
        return folder / f"{workout}.{endpoint}.json.gz"
    if start is None or end is None:
        raise ValueError(f"{endpoint} needs a date range")
    return folder / f"{endpoint}_{start:%Y-%m-%d}_{end:%Y-%m-%d}.json.gz"


class RawStore:
    def __init__(self, root: Path, engine: Engine | None = None, run_id: int | None = None):
        self.root = Path(root)
        self.engine = engine
        self.run_id = run_id

    def save(self, response: TpResponse, *, athlete: int, month: date, workout: int | None = None,
             start: date | None = None, end: date | None = None) -> Path:  # fmt: skip
        rel = relative_path(response.endpoint, athlete, month, workout=workout, start=start, end=end)
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".tmp")
        with gzip.open(tmp, "wb") as f:
            f.write(response.body)
        os.replace(tmp, path)
        if self.engine is not None:
            with self.engine.begin() as conn:
                conn.execute(
                    text(
                        "INSERT INTO dbo.tp_raw (run_id, endpoint, athlete_tp_id, workout_tp_id, range_from, range_to, "
                        "fetched_at, http_status, byte_size, sha256, file_path) VALUES "
                        "(:run, :ep, :a, :w, :f, :t, :at, :st, :size, :sha, :path)"
                    ),
                    {
                        "run": self.run_id, "ep": response.endpoint, "a": athlete, "w": workout, "f": start,
                        "t": end, "at": utcnow(), "st": response.status, "size": len(response.body),
                        "sha": hashlib.sha256(response.body).hexdigest(), "path": rel.as_posix(),
                    },
                )  # fmt: skip
        return path

    def load(self, endpoint: str, athlete: int, month: date, *, workout: int | None = None,
             start: date | None = None, end: date | None = None) -> Any | None:  # fmt: skip
        """The saved JSON, or None when there's no file."""
        path = self.root / relative_path(endpoint, athlete, month, workout=workout, start=start, end=end)
        if not path.exists():
            return None
        with gzip.open(path, "rb") as f:
            body = f.read()
        return json.loads(body) if body.strip() else None

    def months(self, athlete: int) -> list[date]:
        folder = self.root / str(athlete)
        if not folder.is_dir():
            return []
        out = []
        for child in folder.iterdir():
            try:
                y, m = child.name.split("-")
                out.append(date(int(y), int(m), 1))
            except ValueError:
                continue
        return sorted(out, reverse=True)

    def lists_in(self, endpoint: str, athlete: int, month: date) -> list[tuple[date, date]]:
        """(start, end) of every saved workouts_/metrics_ file for that rider-month."""
        folder = self.root / str(athlete) / f"{month:%Y-%m}"
        out = []
        for path in folder.glob(f"{endpoint}_*.json.gz"):
            try:
                _, a, b = path.name.removesuffix(".json.gz").split("_")
                out.append((date.fromisoformat(a), date.fromisoformat(b)))
            except ValueError:
                continue
        return sorted(out)
