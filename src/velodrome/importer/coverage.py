"""Coverage report: python -m velodrome.importer coverage

Per rider x month (from dbo.import_chunks): ridden bike rides TP listed in the last run of that
chunk vs rides in dbo.workouts for the same dates, plus the chunk status. The backfill is done when
every chunk is `done` with no gap, except riders TP refuses (`blocked`).
"""

from __future__ import annotations

import csv
from datetime import date
from pathlib import Path

from sqlalchemy import Engine, text

from velodrome.importer import jobs

QUERY = text(
    """
    SELECT c.cyclist_id, cy.full_name, c.month, c.range_from, c.range_to, c.status, c.rides_in_tp,
           (SELECT COUNT(DISTINCT w.workout_tp_id) FROM dbo.workouts AS w
            WHERE w.cyclist_id = c.cyclist_id AND w.workout_datetime >= c.range_from
              AND w.workout_datetime < DATEADD(day, 1, c.range_to)) AS rides_in_db,
           c.metrics_loaded, c.last_error
    FROM dbo.import_chunks AS c
    LEFT JOIN dbo.cyclists AS cy ON cy.cyclist_id = c.cyclist_id
    WHERE c.month >= :start AND c.month <= :today
    ORDER BY c.month DESC, cy.full_name
    """
)


def gap(rides_in_tp: int | None, rides_in_db: int) -> int | None:
    return None if rides_in_tp is None else max(rides_in_tp - rides_in_db, 0)


def report(engine: Engine, start: date, today: date, *, csv_path: Path | None = None) -> int:
    with engine.connect() as conn:
        rows = conn.execute(QUERY, {"start": start, "today": today}).all()
    if not rows:
        print("No chunks yet: run the backfill (python -m velodrome.importer backfill).")
        return jobs.OK

    totals: dict[str, int] = {}
    gaps = []
    print(f"{'month':<8} {'rider':<28} {'status':<8} {'in TP':>6} {'in DB':>6} {'gap':>4}")
    for r in rows:
        g = gap(r.rides_in_tp, r.rides_in_db)
        totals[r.status] = totals.get(r.status, 0) + 1
        if r.status == "done" and g:
            gaps.append(r)
        flag = "" if not g else "  <- gap"
        tp = "-" if r.rides_in_tp is None else r.rides_in_tp
        print(f"{r.month:%Y-%m}  {(r.full_name or str(r.cyclist_id))[:28]:<28} {r.status:<8} {tp:>6} {r.rides_in_db:>6} "
              f"{'' if g is None else g:>4}{flag}")  # fmt: skip

    print("\nChunks: " + ", ".join(f"{k} {v}" for k, v in sorted(totals.items())) + f" (total {len(rows)})")
    print(f"Done chunks with a gap: {len(gaps)}")
    complete = totals.get("done", 0) == len(rows) - totals.get("blocked", 0) and not gaps
    print("Backfill complete." if complete else "Backfill not complete yet.")

    if csv_path:
        with csv_path.open("w", newline="", encoding="utf-8") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(["month", "cyclist_id", "rider", "status", "rides_in_tp", "rides_in_db", "gap", "metrics_loaded", "last_error"])
            for r in rows:
                w.writerow([f"{r.month:%Y-%m}", r.cyclist_id, r.full_name, r.status, r.rides_in_tp, r.rides_in_db,
                            gap(r.rides_in_tp, r.rides_in_db), r.metrics_loaded, r.last_error])  # fmt: skip
        print(f"Written to {csv_path}")
    return jobs.OK
