"""The importer's jobs: backfill, daily and reload (docs/data/tp-ingestion-spec.md, sections 8-9).

One chunk = one rider x a date range (inside one calendar month):
  1. list the rider's workouts for the range
  2. gap check against dbo.workouts: keep ridden bike workouts that are new or changed in TP
  3. for each: details, mean-maxes, time in zones -> load in one transaction
  4. the range's metrics -> load in one transaction
The data comes from a Source: LiveSource calls TP and saves every response to the raw store first;
StoredSource reads saved responses back (reload: no TP calls).

Only one importer run at a time: a run holds the DB lock 'velodrome_importer_job' until it ends.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager, contextmanager
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any, Protocol

from sqlalchemy import Connection, Engine

from velodrome.importer import mapping, plan, runlog
from velodrome.importer.loader import existing_workouts, load_ride, needs_load, upsert_metrics
from velodrome.importer.raw_store import RawStore
from velodrome.importer.token import LockTimeout, TokenError, app_lock
from velodrome.importer.tp_client import AthleteBlocked, TpAuthError, TpClient, TpError

log = logging.getLogger(__name__)

JOB_LOCK = "velodrome_importer_job"

# Exit codes
OK, FINISHED_WITH_ERRORS, CANNOT_RUN, LOCKED = 0, 1, 2, 3


class Source(Protocol):
    def workouts(self, chunk: plan.Chunk) -> Any: ...
    def details(self, chunk: plan.Chunk, workout: int) -> Any: ...
    def meanmaxes(self, chunk: plan.Chunk, workout: int) -> Any: ...
    def timeinzones(self, chunk: plan.Chunk, workout: int) -> Any: ...
    def metrics(self, chunk: plan.Chunk) -> Any: ...


class LiveSource:
    """Calls TrainingPeaks and keeps every response in the raw store before returning it."""

    def __init__(self, client: TpClient, store: RawStore):
        self.client, self.store = client, store

    def workouts(self, c: plan.Chunk) -> Any:
        r = self.client.workouts(c.tp_id, c.start, c.end)
        self.store.save(r, athlete=c.tp_id, month=c.month, start=c.start, end=c.end)
        return r.data

    def metrics(self, c: plan.Chunk) -> Any:
        r = self.client.metrics(c.tp_id, c.start, c.end)
        self.store.save(r, athlete=c.tp_id, month=c.month, start=c.start, end=c.end)
        return r.data

    def _workout(self, endpoint: str, c: plan.Chunk, workout: int) -> Any:
        r = getattr(self.client, endpoint)(c.tp_id, workout)
        self.store.save(r, athlete=c.tp_id, month=c.month, workout=workout)
        return r.data

    def details(self, c, w):
        return self._workout("details", c, w)

    def meanmaxes(self, c, w):
        return self._workout("meanmaxes", c, w)

    def timeinzones(self, c, w):
        return self._workout("timeinzones", c, w)


class StoredSource:
    """Reads saved responses (reload). Lists and metrics: every saved file of the month that
    overlaps the chunk's range, newest saved range last so it wins."""

    def __init__(self, store: RawStore):
        self.store = store

    def _ranges(self, endpoint: str, c: plan.Chunk) -> list[Any]:
        out = []
        for a, b in self.store.lists_in(endpoint, c.tp_id, c.month):
            if a <= c.end and b >= c.start:
                out.append(self.store.load(endpoint, c.tp_id, c.month, start=a, end=b))
        return out

    def workouts(self, c: plan.Chunk) -> Any:
        by_id: dict[int, Any] = {}
        for data in self._ranges("workouts", c):
            for w in data or []:
                if (wid := mapping.workout_id(w)) is not None:
                    by_id[wid] = w
        return list(by_id.values())

    def metrics(self, c: plan.Chunk) -> Any:
        items: list[Any] = []
        for data in self._ranges("metrics", c):
            items.extend(data if isinstance(data, list) else [])
        return items

    def details(self, c, w):
        return self.store.load("details", c.tp_id, c.month, workout=w)

    def meanmaxes(self, c, w):
        return self.store.load("meanmaxes", c.tp_id, c.month, workout=w)

    def timeinzones(self, c, w):
        return self.store.load("timeinzones", c.tp_id, c.month, workout=w)


@dataclass
class ChunkResult:
    rides_in_tp: int = 0
    rides_loaded: int = 0
    rides_skipped: int = 0
    rides_failed: int = 0
    metrics_loaded: int = 0
    unknown_metrics: set[str] = field(default_factory=set)


ErrorSink = Callable[..., None]  # (stage, message, athlete=, workout=)


def process_chunk(
    chunk: plan.Chunk,
    source: Source,
    tx: Callable[[], AbstractContextManager[Connection]],
    on_error: ErrorSink,
    *,
    refetch: bool = False,
    with_metrics: bool = True,
) -> ChunkResult:
    """Load one chunk. Raises AthleteBlocked / TpAuthError / TokenError; other per-ride errors are
    reported through on_error and counted in rides_failed."""
    result = ChunkResult()
    listed = source.workouts(chunk) or []
    rides = [w for w in listed if mapping.is_bike(w) and mapping.is_ridden(w) and mapping.workout_id(w) is not None]
    result.rides_in_tp = len(rides)
    with tx() as conn:
        existing = existing_workouts(conn, [mapping.workout_id(w) for w in rides])

    for w in rides:
        wid = int(mapping.workout_id(w))  # type: ignore[arg-type]
        if not needs_load(existing.get(wid), mapping.last_modified(w), refetch=refetch):
            result.rides_skipped += 1
            continue
        try:
            details = source.details(chunk, wid)
            meanmaxes = source.meanmaxes(chunk, wid)
            zones = source.timeinzones(chunk, wid)
            samples = mapping.parse_samples(details)
            summaries = mapping.summary_rows(w, mapping.parse_meanmaxes(meanmaxes), mapping.parse_timeinzones(zones), samples)
            with tx() as conn:
                load_ride(conn, mapping.workout_row(w, chunk.cyclist_id), summaries, mapping.minute_rows(samples))
            result.rides_loaded += 1
        except (AthleteBlocked, TpAuthError, TokenError):
            raise
        except Exception as exc:  # one bad ride must not stop the chunk
            result.rides_failed += 1
            on_error("load" if not isinstance(exc, TpError) else "download", f"{type(exc).__name__}: {exc}",
                     athlete=chunk.tp_id, workout=wid)  # fmt: skip
            log.warning("ride %s of rider %s failed: %s", wid, chunk.cyclist_id, exc)

    if with_metrics:
        try:
            rows = mapping.parse_metrics(source.metrics(chunk))
            for r in rows:
                result.unknown_metrics |= r.unknown
            with tx() as conn:
                result.metrics_loaded = upsert_metrics(conn, chunk.cyclist_id, rows)
        except (AthleteBlocked, TpAuthError, TokenError):
            raise
        except Exception as exc:
            result.rides_failed += 1  # makes the chunk 'failed' so it is retried
            on_error("metrics", f"{type(exc).__name__}: {exc}", athlete=chunk.tp_id)
    return result


# --- runs -------------------------------------------------------------------------------------


@dataclass
class RunOptions:
    start: date = date(2024, 1, 1)
    today: date = field(default_factory=date.today)
    cyclist_id: int | None = None
    month: date | None = None
    refetch: bool = False
    retry_blocked: bool = False
    until: datetime | None = None  # stop taking new chunks after this local time
    days: int = 3  # daily


@contextmanager
def job_lock(engine: Engine) -> Iterator[None]:
    with engine.connect() as conn, app_lock(conn, JOB_LOCK, timeout_ms=0):
        yield


def plan_chunks(engine: Engine, opts: RunOptions) -> tuple[list[plan.Chunk], list[plan.Spell]]:
    with engine.connect() as conn:
        spells = plan.read_spells(conn)
    wins, no_tp = plan.windows(spells, opts.start, opts.today)
    chunks = plan.chunks(wins)
    if opts.cyclist_id is not None:
        chunks = [c for c in chunks if c.cyclist_id == opts.cyclist_id]
    if opts.month is not None:
        chunks = [c for c in chunks if c.month == opts.month]
    return chunks, no_tp


def backfill(engine: Engine, source: Source, opts: RunOptions, *, args: str = "",
             calls: Callable[[], int] = lambda: 0) -> int:  # fmt: skip
    try:
        with job_lock(engine):
            return _backfill(engine, source, opts, args, calls)
    except LockTimeout:
        log.error("Another importer run is in progress (lock %s). Try later.", JOB_LOCK)
        return LOCKED


def _backfill(engine: Engine, source: Source, opts: RunOptions, args: str, calls: Callable[[], int]) -> int:
    run = runlog.RunLog(engine, "backfill", args)
    run.start()
    chunks, no_tp = plan_chunks(engine, opts)
    for s in {s.cyclist_id: s for s in no_tp}.values():
        run.error("plan", f"rider {s.cyclist_id} ({s.name}) is on the roster but has no tp_id: not imported")
    added, reopened = runlog.sync_chunks(engine, chunks)
    interrupted = runlog.recover_interrupted(engine)
    statuses = (runlog.PENDING, runlog.FAILED) + ((runlog.BLOCKED,) if opts.retry_blocked else ())
    todo = runlog.next_chunks(engine, statuses=statuses, cyclist_id=opts.cyclist_id, month=opts.month)
    log.info("backfill run %s: %d chunks planned (%d new, %d reopened, %d interrupted), %d to do",
             run.run_id, len(chunks), added, reopened, interrupted, len(todo))  # fmt: skip

    blocked_now: set[int] = set()
    status, message = "done", None
    try:
        for stored in todo:
            if opts.until and datetime.now() >= opts.until:
                status, message = "stopped", f"reached --until {opts.until:%H:%M}; {len(todo) - run.counters.chunks_done} chunks left"
                break
            c = stored.chunk
            if c.cyclist_id in blocked_now:
                continue
            runlog.mark(engine, stored.chunk_id, runlog.RUNNING, run_id=run.run_id)
            try:
                res = process_chunk(c, source, engine.begin, _sink(run, stored.chunk_id), refetch=opts.refetch)
            except AthleteBlocked as exc:
                blocked_now.add(c.cyclist_id)
                runlog.mark(engine, stored.chunk_id, runlog.BLOCKED, error=str(exc))
                run.error("download", f"rider {c.cyclist_id} ({c.name}): {exc}", chunk_id=stored.chunk_id, athlete=c.tp_id)
                continue
            except Exception as exc:
                runlog.mark(engine, stored.chunk_id, runlog.FAILED, error=f"{type(exc).__name__}: {exc}")
                raise
            final = runlog.FAILED if res.rides_failed else runlog.DONE
            runlog.mark(engine, stored.chunk_id, final, rides_in_tp=res.rides_in_tp, rides_loaded=res.rides_loaded,
                        rides_skipped=res.rides_skipped, metrics_loaded=res.metrics_loaded,
                        error=f"{res.rides_failed} rides failed" if res.rides_failed else None)  # fmt: skip
            run.counters.chunks_done += 1
            run.counters.rides_loaded += res.rides_loaded
            run.counters.metrics_loaded += res.metrics_loaded
            run.counters.tp_calls = calls()
            if res.unknown_metrics:
                log.info("metric types not mapped (ignored): %s", ", ".join(sorted(res.unknown_metrics)))
            log.info("%s %s %s: %d in TP, %d loaded, %d skipped, %d metrics%s", c.month.strftime("%Y-%m"), c.cyclist_id,
                     c.name or "", res.rides_in_tp, res.rides_loaded, res.rides_skipped, res.metrics_loaded,
                     f", {res.rides_failed} FAILED" if res.rides_failed else "")  # fmt: skip
    except (TpAuthError, TokenError) as exc:
        status, message = "failed", f"stopped: {exc}"
        run.error("token", str(exc))
    except Exception as exc:
        status, message = "failed", f"{type(exc).__name__}: {exc}"
        run.error("run", message)
        log.exception("backfill stopped")
    finally:
        run.counters.tp_calls = calls()
        run.finish(status, message)
    log.info("backfill run %s %s: %d chunks, %d rides, %d metrics, %d errors, %d TP calls", run.run_id, status,
             run.counters.chunks_done, run.counters.rides_loaded, run.counters.metrics_loaded, run.counters.errors,
             run.counters.tp_calls)  # fmt: skip
    if status == "failed":
        return CANNOT_RUN if message and message.startswith("stopped") else FINISHED_WITH_ERRORS
    return FINISHED_WITH_ERRORS if run.counters.errors else OK


def daily(engine: Engine, source: Source, opts: RunOptions, *, args: str = "", calls: Callable[[], int] = lambda: 0) -> int:
    try:
        with job_lock(engine):
            return _daily(engine, source, opts, args, calls)
    except LockTimeout:
        log.error("Another importer run is in progress (lock %s). Try later.", JOB_LOCK)
        return LOCKED


def _daily(engine: Engine, source: Source, opts: RunOptions, args: str, calls: Callable[[], int]) -> int:
    run = runlog.RunLog(engine, "daily", args)
    run.start()
    with engine.connect() as conn:
        spells = plan.read_spells(conn)
    wins, _ = plan.windows(spells, opts.start, opts.today)
    todo = plan.daily_chunks(wins, opts.today, opts.days)
    if opts.cyclist_id is not None:
        todo = [c for c in todo if c.cyclist_id == opts.cyclist_id]
    log.info("daily run %s: %d riders, last %d days to %s", run.run_id, len(todo), opts.days, opts.today)
    status, message = "done", None
    try:
        for c in todo:
            try:
                res = process_chunk(c, source, engine.begin, _sink(run, None), refetch=opts.refetch)
            except AthleteBlocked as exc:
                run.error("download", f"rider {c.cyclist_id} ({c.name}): {exc}", athlete=c.tp_id)
                continue
            run.counters.chunks_done += 1
            run.counters.rides_loaded += res.rides_loaded
            run.counters.metrics_loaded += res.metrics_loaded
    except (TpAuthError, TokenError) as exc:
        status, message = "failed", f"stopped: {exc}"
        run.error("token", str(exc))
    except Exception as exc:
        status, message = "failed", f"{type(exc).__name__}: {exc}"
        run.error("run", message)
        log.exception("daily stopped")
    finally:
        run.counters.tp_calls = calls()
        run.finish(status, message)
    log.info("daily run %s %s: %d riders, %d rides, %d metrics, %d errors", run.run_id, status,
             run.counters.chunks_done, run.counters.rides_loaded, run.counters.metrics_loaded, run.counters.errors)  # fmt: skip
    if status == "failed":
        return CANNOT_RUN if message and message.startswith("stopped") else FINISHED_WITH_ERRORS
    return FINISHED_WITH_ERRORS if run.counters.errors else OK


def reload(engine: Engine, store: RawStore, opts: RunOptions, *, args: str = "") -> int:
    """Load again from the raw store (after a loader fix): every saved ride is re-loaded."""
    try:
        with job_lock(engine):
            run = runlog.RunLog(engine, "reload", args)
            run.start()
            chunks, _ = plan_chunks(engine, opts)
            source = StoredSource(store)
            for c in chunks:
                res = process_chunk(c, source, engine.begin, _sink(run, None), refetch=True)
                run.counters.chunks_done += 1
                run.counters.rides_loaded += res.rides_loaded
                run.counters.metrics_loaded += res.metrics_loaded
            run.finish("done")
            log.info("reload run %s: %d chunks, %d rides, %d metrics, %d errors", run.run_id,
                     run.counters.chunks_done, run.counters.rides_loaded, run.counters.metrics_loaded, run.counters.errors)  # fmt: skip
            return FINISHED_WITH_ERRORS if run.counters.errors else OK
    except LockTimeout:
        log.error("Another importer run is in progress (lock %s). Try later.", JOB_LOCK)
        return LOCKED


def _sink(run: runlog.RunLog, chunk_id: int | None) -> ErrorSink:
    def on_error(stage: str, message: str, *, athlete: int | None = None, workout: int | None = None) -> None:
        run.error(stage, message, chunk_id=chunk_id, athlete=athlete, workout=workout)

    return on_error
