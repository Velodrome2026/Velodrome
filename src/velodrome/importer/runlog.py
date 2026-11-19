"""Run log: dbo.import_runs, import_chunks, import_errors (docs/data/tp-ingestion-spec.md, section 7).

import_chunks is the backfill's to-do list: one row per rider x month. A run takes `pending` and
`failed` chunks (newest month first), marks each `running`, then `done`, `failed` or `blocked`.
Chunks left `running` by a crash become `failed` at the start of the next run.
"""

from __future__ import annotations

import socket
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import Engine, text

from velodrome.importer.plan import Chunk
from velodrome.importer.token import utcnow

PENDING, RUNNING, DONE, FAILED, BLOCKED = "pending", "running", "done", "failed", "blocked"


@dataclass
class Counters:
    chunks_done: int = 0
    rides_loaded: int = 0
    metrics_loaded: int = 0
    errors: int = 0
    tp_calls: int = 0


@dataclass(frozen=True)
class StoredChunk:
    chunk_id: int
    chunk: Chunk
    status: str
    attempts: int


@dataclass
class RunLog:
    engine: Engine
    kind: str
    args: str = ""
    run_id: int | None = None
    counters: Counters = field(default_factory=Counters)

    def start(self) -> int:
        with self.engine.begin() as conn:
            self.run_id = conn.execute(
                text(
                    "INSERT INTO dbo.import_runs (kind, started_at, status, host, args) OUTPUT inserted.run_id "
                    "VALUES (:k, :t, 'running', :h, :a)"
                ),
                {"k": self.kind, "t": utcnow(), "h": socket.gethostname()[:100], "a": self.args[:400]},
            ).scalar_one()
        return int(self.run_id)

    def finish(self, status: str, message: str | None = None) -> None:
        c = self.counters
        with self.engine.begin() as conn:
            conn.execute(
                text(
                    "UPDATE dbo.import_runs SET finished_at = :t, status = :s, message = :m, chunks_done = :cd, "
                    "rides_loaded = :rl, metrics_loaded = :ml, errors = :e, tp_calls = :calls WHERE run_id = :id"
                ),
                {"t": utcnow(), "s": status, "m": (message or "")[:1000] or None, "cd": c.chunks_done,
                 "rl": c.rides_loaded, "ml": c.metrics_loaded, "e": c.errors, "calls": c.tp_calls, "id": self.run_id},
            )  # fmt: skip

    def error(self, stage: str, message: str, *, chunk_id: int | None = None, athlete: int | None = None,
              workout: int | None = None) -> None:  # fmt: skip
        self.counters.errors += 1
        with self.engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO dbo.import_errors (run_id, chunk_id, athlete_tp_id, workout_tp_id, stage, message, created_at) "
                    "VALUES (:r, :c, :a, :w, :s, :m, :t)"
                ),
                {"r": self.run_id, "c": chunk_id, "a": athlete, "w": workout, "s": stage[:30], "m": message[:2000], "t": utcnow()},
            )


def sync_chunks(engine: Engine, chunks: Iterable[Chunk]) -> tuple[int, int]:
    """Add missing chunks as pending; when a chunk's range grew (roster change, the month went on),
    store the new range and make it pending again. Returns (added, reopened)."""
    added = reopened = 0
    with engine.begin() as conn:
        stored = {
            (r.cyclist_id, r.month): r
            for r in conn.execute(text("SELECT chunk_id, cyclist_id, month, range_from, range_to, status FROM dbo.import_chunks")).all()
        }
        for c in chunks:
            old = stored.get((c.cyclist_id, c.month))
            if old is None:
                conn.execute(
                    text(
                        "INSERT INTO dbo.import_chunks (cyclist_id, athlete_tp_id, month, range_from, range_to, status, updated_at) "
                        "VALUES (:cid, :tp, :m, :f, :t, 'pending', :now)"
                    ),
                    {"cid": c.cyclist_id, "tp": c.tp_id, "m": c.month, "f": c.start, "t": c.end, "now": utcnow()},
                )
                added += 1
            elif (old.range_from, old.range_to) != (c.start, c.end):
                grew = c.start < old.range_from or c.end > old.range_to
                status = PENDING if grew and old.status in (DONE, FAILED) else old.status
                reopened += status != old.status
                conn.execute(
                    text("UPDATE dbo.import_chunks SET athlete_tp_id = :tp, range_from = :f, range_to = :t, status = :s, updated_at = :now WHERE chunk_id = :id"),
                    {"tp": c.tp_id, "f": c.start, "t": c.end, "s": status, "now": utcnow(), "id": old.chunk_id},
                )
    return added, reopened


def recover_interrupted(engine: Engine) -> int:
    with engine.begin() as conn:
        return conn.execute(
            text(f"UPDATE dbo.import_chunks SET status = '{FAILED}', last_error = 'interrupted', updated_at = :now WHERE status = '{RUNNING}'"),
            {"now": utcnow()},
        ).rowcount


def next_chunks(engine: Engine, *, statuses: tuple[str, ...] = (PENDING, FAILED), cyclist_id: int | None = None,
                month: date | None = None, max_attempts: int | None = None) -> list[StoredChunk]:  # fmt: skip
    where = [f"status IN ({', '.join(repr(s) for s in statuses)})"]
    params: dict = {}
    if cyclist_id is not None:
        where.append("cyclist_id = :cid")
        params["cid"] = cyclist_id
    if month is not None:
        where.append("month = :m")
        params["m"] = month
    if max_attempts is not None:
        where.append("attempts < :ma")
        params["ma"] = max_attempts
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT c.chunk_id, c.cyclist_id, c.athlete_tp_id, c.month, c.range_from, c.range_to, c.status, c.attempts, "
                "cy.full_name FROM dbo.import_chunks AS c LEFT JOIN dbo.cyclists AS cy ON cy.cyclist_id = c.cyclist_id "
                f"WHERE {' AND '.join('c.' + w for w in where)} ORDER BY c.month DESC, c.cyclist_id"
            ),
            params,
        ).all()
    return [
        StoredChunk(r.chunk_id, Chunk(r.cyclist_id, r.athlete_tp_id, r.month, r.range_from, r.range_to, r.full_name), r.status, r.attempts)
        for r in rows
    ]


def mark(engine: Engine, chunk_id: int, status: str, *, run_id: int | None = None, rides_in_tp: int | None = None,
         rides_loaded: int | None = None, rides_skipped: int | None = None, metrics_loaded: int | None = None,
         error: str | None = None) -> None:  # fmt: skip
    with engine.begin() as conn:
        conn.execute(
            text(
                "UPDATE dbo.import_chunks SET status = :s, updated_at = :now, last_run_id = COALESCE(:run, last_run_id), "
                "attempts = attempts + CASE WHEN :s = 'running' THEN 1 ELSE 0 END, "
                "rides_in_tp = COALESCE(:tp, rides_in_tp), rides_loaded = COALESCE(:rl, rides_loaded), "
                "rides_skipped = COALESCE(:rs, rides_skipped), metrics_loaded = COALESCE(:ml, metrics_loaded), "
                "last_error = CASE WHEN :s IN ('done', 'running') THEN NULL ELSE :err END WHERE chunk_id = :id"
            ),
            {"s": status, "now": utcnow(), "run": run_id, "tp": rides_in_tp, "rl": rides_loaded, "rs": rides_skipped,
             "ml": metrics_loaded, "err": (error or "")[:1000] or None, "id": chunk_id},
        )  # fmt: skip
