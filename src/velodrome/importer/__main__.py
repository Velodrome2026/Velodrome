"""TrainingPeaks importer: python -m velodrome.importer <command>

    backfill   load the missing data from --from (default 2024-01-01) to today, rider x month,
               from today backwards; resumable. --dry-run shows the plan only.
    daily      the last 3 days for every rider on the roster (the nightly job)
    reload     load again from the raw store, no TP calls (after a loader fix)
    coverage   rider x month: rides TP listed vs rides in the DB, and chunk status
    roster-check  TP coach athletes vs the 2024-2026 rosters: who can be imported (writes a CSV)
    status     chunks per status and the last runs
    set-token  store a new TP refresh token (asks for it; never pass it on the command line)

backfill, daily and reload call or read TrainingPeaks data: live calls run only where
TP_LIVE_CALLS=yes (the VM). Design: docs/data/tp-ingestion-spec.md.
Exit codes: 0 ok, 1 finished with errors, 2 cannot run (settings, token), 3 another run is busy.
"""

from __future__ import annotations

import argparse
import getpass
import logging
import sys
from datetime import date, datetime, time
from pathlib import Path

from sqlalchemy import text

from velodrome.db import ConfigError, get_engine
from velodrome.importer import jobs, runlog
from velodrome.importer.config import ImporterConfig
from velodrome.importer.raw_store import RawStore
from velodrome.importer.token import TokenError, TokenKeeper, set_refresh_token
from velodrome.importer.tp_client import TpClient, TpError

log = logging.getLogger("velodrome.importer")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m velodrome.importer", description="TrainingPeaks importer.")
    parser.add_argument("--log-dir", type=Path, help="also write a log file per day here (default: TP_LOG_DIR)")
    sub = parser.add_subparsers(dest="cmd", required=True)

    bf = sub.add_parser("backfill", help="load missing data, rider x month, from today backwards")
    bf.add_argument("--from", dest="start", type=date.fromisoformat, default=date(2024, 1, 1))
    _common(bf)
    bf.add_argument("--month", type=_month, help="only this month, e.g. 2025-03")
    bf.add_argument("--until", type=_until, help="stop taking new chunks at this time (HH:MM), e.g. 06:00")
    bf.add_argument("--retry-blocked", action="store_true", help="try riders TP refused (403) again")
    bf.add_argument("--dry-run", action="store_true", help="show the plan; no TP calls, no writes")

    dl = sub.add_parser("daily", help="the last few days for every rider on the roster")
    _common(dl)
    dl.add_argument("--days", type=int, default=3)

    rl = sub.add_parser("reload", help="load again from the raw store (no TP calls)")
    rl.add_argument("--from", dest="start", type=date.fromisoformat, default=date(2024, 1, 1))
    rl.add_argument("--rider", type=int, help="cyclist_id")
    rl.add_argument("--month", type=_month)

    cv = sub.add_parser("coverage", help="rider x month: rides in TP vs rides in the DB")
    cv.add_argument("--from", dest="start", type=date.fromisoformat, default=date(2024, 1, 1))
    cv.add_argument("--csv", type=Path, help="also write the table to this CSV file")

    rc = sub.add_parser("roster-check", help="TP athletes vs our rosters: who can be imported (one TP call)")
    rc.add_argument("--csv", type=Path, required=True, help="write the review table here (keep it off git)")

    sub.add_parser("status", help="chunks per status and the last runs")
    sub.add_parser("set-token", help="store a new refresh token (asked for, not passed as an argument)")

    args = parser.parse_args(argv)
    try:
        config = ImporterConfig.from_env()
        _logging(args.log_dir or _env_log_dir())
        engine = get_engine()
        return _run(args, config, engine, " ".join(sys.argv[1:] if argv is None else argv))
    except ConfigError as exc:
        print(f"Cannot run: {exc}", file=sys.stderr)
        return jobs.CANNOT_RUN


def _run(args, config: ImporterConfig, engine, arg_text: str) -> int:
    if args.cmd == "set-token":
        token = getpass.getpass("New TrainingPeaks refresh token (input hidden): ")
        set_refresh_token(engine, token)
        print("Stored in dbo.tp_auth. The next run refreshes it.")
        return jobs.OK
    if args.cmd == "status":
        return _status(engine)
    if args.cmd == "coverage":
        from velodrome.importer.coverage import report

        return report(engine, args.start, date.today(), csv_path=args.csv)

    opts = jobs.RunOptions(
        start=getattr(args, "start", date(2024, 1, 1)),
        cyclist_id=getattr(args, "rider", None),
        month=getattr(args, "month", None),
        refetch=getattr(args, "refetch", False),
        retry_blocked=getattr(args, "retry_blocked", False),
        until=getattr(args, "until", None),
        days=getattr(args, "days", 3),
    )
    if args.cmd == "backfill" and args.dry_run:
        return _dry_run(engine, opts)
    if args.cmd == "reload":
        return jobs.reload(engine, RawStore(config.require_raw_dir()), opts, args=arg_text)

    config.require_live()
    raw_dir = config.require_raw_dir()
    keeper = TokenKeeper(engine, client_id=config.client_id or "", client_secret=config.client_secret or "",
                         token_url=config.token_url, rescue_dir=raw_dir)  # fmt: skip
    with TpClient(config.api_base, keeper, request_interval=config.request_interval, max_retries=config.max_retries) as client:
        if args.cmd == "roster-check":
            try:
                return _roster_check(engine, client, args.csv)
            except (TokenError, TpError) as exc:
                print(f"Cannot run: {exc}", file=sys.stderr)
                return jobs.CANNOT_RUN
        store = RawStore(raw_dir, engine)
        source = jobs.LiveSource(client, store)
        job = jobs.backfill if args.cmd == "backfill" else jobs.daily
        return job(engine, source, opts, args=arg_text, calls=lambda: client.calls)


def _dry_run(engine, opts: jobs.RunOptions) -> int:
    chunks, no_tp = jobs.plan_chunks(engine, opts)
    riders = {c.cyclist_id for c in chunks}
    print(f"Plan from {opts.start} to {opts.today}: {len(riders)} riders, {len(chunks)} rider-month chunks.")
    if chunks:
        print(f"Order: {chunks[0].month:%Y-%m} first, back to {chunks[-1].month:%Y-%m}.")
        per_year: dict[int, int] = {}
        for c in chunks:
            per_year[c.month.year] = per_year.get(c.month.year, 0) + 1
        print("Chunks per year: " + ", ".join(f"{y}: {n}" for y, n in sorted(per_year.items(), reverse=True)))
    for s in {s.cyclist_id: s for s in no_tp}.values():
        print(f"Not imported, no tp_id: {s.cyclist_id} {s.name}")
    try:
        stored = {(s.chunk.cyclist_id, s.chunk.month): s.status for s in runlog.next_chunks(
            engine, statuses=(runlog.PENDING, runlog.FAILED, runlog.DONE, runlog.BLOCKED, runlog.RUNNING))}  # fmt: skip
        done = sum(1 for c in chunks if stored.get((c.cyclist_id, c.month)) == runlog.DONE)
        print(f"Already done: {done} of {len(chunks)}.")
    except Exception:  # import tables not there yet (migrations not run)
        print("dbo.import_chunks not found: run python -m velodrome.db.migrate upgrade first.")
    return jobs.OK


def _roster_check(engine, client: TpClient, csv_path: Path) -> int:
    from velodrome.importer import roster_check as rc

    athletes = rc.parse_athletes(client.athletes().data)
    with engine.connect() as conn:
        linked, by_name = rc.load_db(conn)
    result = rc.check(athletes, linked, by_name, rc.roster_names())
    rc.write_csv(result, csv_path)
    for line in rc.summary(result):
        print(line)
    print(f"Review table: {csv_path} (names and TP ids: keep it off git)")
    return jobs.OK


def _status(engine) -> int:
    with engine.connect() as conn:
        for status, n in conn.execute(text("SELECT status, COUNT(*) FROM dbo.import_chunks GROUP BY status ORDER BY status")):
            print(f"{status:<8} {n:>6} chunks")
        print("\nLast runs:")
        for r in conn.execute(
            text("SELECT TOP 10 run_id, kind, started_at, finished_at, status, chunks_done, rides_loaded, metrics_loaded, "
                 "errors, tp_calls, message FROM dbo.import_runs ORDER BY run_id DESC")  # fmt: skip
        ):
            print(f"  #{r.run_id} {r.kind:<8} {r.started_at:%Y-%m-%d %H:%M} {r.status:<8} chunks {r.chunks_done}, "
                  f"rides {r.rides_loaded}, metrics {r.metrics_loaded}, errors {r.errors}, calls {r.tp_calls}"
                  + (f"  ({r.message})" if r.message else ""))  # fmt: skip
    return jobs.OK


def _common(p: argparse.ArgumentParser) -> None:
    p.add_argument("--rider", type=int, help="only this cyclist_id")
    p.add_argument("--refetch", action="store_true", help="download and load rides even if already in the DB")


def _month(value: str) -> date:
    return datetime.strptime(value, "%Y-%m").date().replace(day=1)


def _until(value: str) -> datetime:
    t = time.fromisoformat(value)
    now = datetime.now()
    until = datetime.combine(now.date(), t)
    if until <= now:  # e.g. started at 22:00 with --until 06:00: tomorrow morning
        until = datetime.combine(date.fromordinal(now.date().toordinal() + 1), t)
    return until


def _env_log_dir() -> Path | None:
    import os

    value = (os.environ.get("TP_LOG_DIR") or "").strip()
    return Path(value) if value else None


def _logging(log_dir: Path | None) -> None:
    handlers: list[logging.Handler] = [logging.StreamHandler(sys.stdout)]
    if log_dir:
        log_dir.mkdir(parents=True, exist_ok=True)
        handlers.append(logging.FileHandler(log_dir / f"importer-{date.today():%Y-%m-%d}.log", encoding="utf-8"))
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s", handlers=handlers)


if __name__ == "__main__":
    sys.exit(main())
