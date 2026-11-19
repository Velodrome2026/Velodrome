"""Who to import and for which dates (docs/data/tp-ingestion-spec.md, sections 5 and 8).

- Riders come only from the roster: dbo.cyclists_teams rows on our team ids (velodrome.teams), read
  through velodrome.data.identity.team_roster_sql() so a rider stored twice counts once, joined to
  dbo.cyclists.tp_id. Never "all athletes on the coach account".
- A rider's window = the union of their roster spells, widened by PAD_DAYS on each side and clipped
  to [from, today]. A missing start_date means 1 January of the season; a missing stop_date means
  31 December (an open spell in the current season ends today anyway).
- The backfill works in chunks of one rider x one calendar month, ordered from today backwards:
  all riders for the current month, then the month before, and so on.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import Connection, text

from velodrome.data.identity import team_roster_sql

PAD_DAYS = 7


@dataclass(frozen=True)
class Spell:
    cyclist_id: int
    tp_id: int | None
    name: str | None
    start: date
    stop: date


@dataclass(frozen=True)
class Window:
    cyclist_id: int
    tp_id: int
    name: str | None
    ranges: tuple[tuple[date, date], ...]  # merged, sorted, inclusive


@dataclass(frozen=True)
class Chunk:
    cyclist_id: int
    tp_id: int
    month: date  # first day of the month
    start: date  # inclusive
    end: date  # inclusive
    name: str | None = None


def read_spells(conn: Connection) -> list[Spell]:
    rows = conn.execute(
        text(
            f"""
            SELECT ct.cyclist_id, c.tp_id, c.full_name, ct.season, ct.start_date, ct.stop_date
            FROM ({team_roster_sql()}) AS ct
            JOIN dbo.cyclists AS c ON c.cyclist_id = ct.cyclist_id
            """
        )
    ).all()
    return [
        Spell(
            cyclist_id=r.cyclist_id,
            tp_id=r.tp_id,
            name=r.full_name,
            start=r.start_date or date(r.season, 1, 1),
            stop=r.stop_date or date(r.season, 12, 31),
        )
        for r in rows
    ]


def windows(spells: Iterable[Spell], start: date, today: date, pad_days: int = PAD_DAYS) -> tuple[list[Window], list[Spell]]:
    """(windows of riders with a tp_id, spells of riders without one that fall in the range)."""
    by_rider: dict[int, list[tuple[date, date]]] = {}
    info: dict[int, Spell] = {}
    no_tp: list[Spell] = []
    pad = timedelta(days=pad_days)
    for s in spells:
        lo, hi = max(s.start - pad, start), min(s.stop + pad, today)
        if lo > hi:
            continue
        if s.tp_id is None:
            no_tp.append(s)
            continue
        by_rider.setdefault(s.cyclist_id, []).append((lo, hi))
        info[s.cyclist_id] = s
    out = []
    for cyclist_id, ranges in sorted(by_rider.items()):
        s = info[cyclist_id]
        out.append(Window(cyclist_id, int(s.tp_id), s.name, tuple(_merge(ranges))))  # type: ignore[arg-type]
    return out, no_tp


def _merge(ranges: list[tuple[date, date]]) -> list[tuple[date, date]]:
    merged: list[tuple[date, date]] = []
    for lo, hi in sorted(ranges):
        if merged and lo <= merged[-1][1] + timedelta(days=1):
            merged[-1] = (merged[-1][0], max(merged[-1][1], hi))
        else:
            merged.append((lo, hi))
    return merged


def month_start(d: date) -> date:
    return d.replace(day=1)


def month_end(d: date) -> date:
    nxt = (d.replace(day=28) + timedelta(days=4)).replace(day=1)
    return nxt - timedelta(days=1)


def chunks(wins: Iterable[Window]) -> list[Chunk]:
    """Rider x month chunks, newest month first, then by cyclist_id.

    Two separate spells in one month (left and came back) become one chunk from the first to the
    last day; rare, and it keeps one chunk per rider-month.
    """
    found: dict[tuple[int, date], Chunk] = {}
    for w in wins:
        for lo, hi in w.ranges:
            m = month_start(lo)
            while m <= hi:
                a, b = max(lo, m), min(hi, month_end(m))
                key = (w.cyclist_id, m)
                old = found.get(key)
                if old:
                    a, b = min(a, old.start), max(b, old.end)
                found[key] = Chunk(w.cyclist_id, w.tp_id, m, a, b, w.name)
                m = month_end(m) + timedelta(days=1)
    return sorted(found.values(), key=lambda c: (-c.month.toordinal(), c.cyclist_id))


def daily_chunks(wins: Iterable[Window], today: date, days: int = 3) -> list[Chunk]:
    """The last `days` days (including today) for every rider whose window reaches into them."""
    first = today - timedelta(days=days - 1)
    out = []
    for w in wins:
        for lo, hi in w.ranges:
            a, b = max(lo, first), min(hi, today)
            if a <= b:
                out.append(Chunk(w.cyclist_id, w.tp_id, month_start(b), a, b, w.name))
    return out
