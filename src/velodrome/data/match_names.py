"""Suggest which rider each typed name in the team forms is: python -m velodrome.data.match_names

Reads the database (read-only) and writes src/velodrome/data/rider_names.csv. Run it again after new
form data arrives: rows a person already decided (status "confirmed" or "not_a_rider") are kept as
they are; everything else is suggested again. How to review: docs/data/rider-names.md.
"""

from __future__ import annotations

import argparse
import sys
from collections import Counter
from pathlib import Path

from sqlalchemy import Connection, text
from sqlalchemy.exc import SQLAlchemyError

from velodrome.db.check import _one_line
from velodrome.db.config import ConfigError, DbConfig
from velodrome.db.engine import get_engine
from velodrome.data.identity import IDS_FILE, aliases, team_roster_sql, write_ids
from velodrome.data.names import NAMES_FILE, Candidate, NameRow, Spelling, match_spelling, read_names, tokens, write_names
from velodrome.teams import ALL_TEAM_IDS, sql_id_list

# (table, name column, date column)
SOURCES = (
    ("gs_rider_responses", "rider_name", "date_"),
    ("gs_rider_illnesses", "rider_name", "date_"),
    ("gs_rider_injuries", "rider_name", "date_"),
    ("gs_rider_crashes", "rider_name", "date_"),
    ("gs_rider_equipments", "rider_name", "date_"),
    ("gs_coach_responses", "rider", "date_"),
    ("gs_race_results", "rider", "date_"),
    ("gs_rider_weights", "name", "date_of_test"),
)
SHORT = {t: t.removeprefix("gs_rider_").removeprefix("gs_") for t, _, _ in SOURCES}
KEEP = {"confirmed", "not_a_rider"}  # decisions a person made


def load_spellings(conn: Connection) -> list[Spelling]:
    spellings: dict[str, Spelling] = {}
    for table, column, date_col in SOURCES:
        sql = text(
            f"SELECT LTRIM(RTRIM({column})) AS name, COUNT(*) AS n, MIN({date_col}) AS first, MAX({date_col}) AS last "
            f"FROM dbo.{table} WHERE {column} IS NOT NULL AND LTRIM(RTRIM({column})) <> '' GROUP BY LTRIM(RTRIM({column}))"
        )
        for row in conn.execute(sql).mappings():
            s = spellings.setdefault(row["name"], Spelling(name=row["name"]))
            s.rows += int(row["n"])
            s.tables.add(SHORT[table])
            s.first = min(filter(None, [s.first, row["first"]]), default=None)
            s.last = max(filter(None, [s.last, row["last"]]), default=None)
    return sorted(spellings.values(), key=lambda s: (-s.rows, s.name))


def find_same_riders(conn: Connection) -> list[tuple[int, int, str, str]]:
    """Roster riders stored twice: same name and birth date. Main id = the one with a TrainingPeaks
    id (else the one with more rides). Returns (extra id, main id, name, reason)."""
    sql = text(
        f"""SELECT DISTINCT c.cyclist_id, c.full_name, c.date_of_birth, c.tp_id,
                   (SELECT COUNT(*) FROM dbo.workouts AS w WHERE w.cyclist_id = c.cyclist_id) AS rides
            FROM dbo.cyclists_teams AS ct JOIN dbo.cyclists AS c ON c.cyclist_id = ct.cyclist_id
            WHERE ct.team_id IN ({sql_id_list(ALL_TEAM_IDS)}) AND c.date_of_birth IS NOT NULL"""
    )
    groups: dict[tuple, list] = {}
    for row in conn.execute(sql).mappings():
        groups.setdefault((tokens(row["full_name"]), row["date_of_birth"]), []).append(row)
    pairs = []
    for (_, born), same in groups.items():
        if len(same) < 2:
            continue
        main = max(same, key=lambda r: (r["tp_id"] is not None, r["rides"], r["cyclist_id"]))
        for other in same:
            if other is not main:
                reason = f"same name and birth date ({born.isoformat()}); main id has the TrainingPeaks rides"
                pairs.append((int(other["cyclist_id"]), int(main["cyclist_id"]), " ".join(str(main["full_name"]).split()), reason))
    return pairs


def load_riders(conn: Connection) -> list[Candidate]:
    """One candidate per rider (extra ids folded into the main id)."""
    sql = text(
        f"""SELECT c.cyclist_id, c.full_name, ct.season FROM ({team_roster_sql()}) AS ct
            JOIN dbo.cyclists AS c ON c.cyclist_id = ct.cyclist_id"""
    )
    seasons: dict[int, set[int]] = {}
    names: dict[int, str] = {}
    for row in conn.execute(sql).mappings():
        rid = int(row["cyclist_id"])
        names[rid] = " ".join(str(row["full_name"]).split())
        seasons.setdefault(rid, set()).add(int(row["season"]))
    return [Candidate(id=rid, name=names[rid], seasons=tuple(sorted(seasons[rid]))) for rid in names]


def load_everyone(conn: Connection) -> dict[tuple[str, ...], list[tuple[int, str]]]:
    """Every rider in dbo.cyclists by name words, to spot team-form names missing from our rosters."""
    everyone: dict[tuple[str, ...], list[tuple[int, str]]] = {}
    for cid, name in conn.execute(text("SELECT cyclist_id, full_name FROM dbo.cyclists WHERE full_name IS NOT NULL")):
        everyone.setdefault(tokens(name), []).append((int(cid), " ".join(str(name).split())))
    return everyone


def suggest(
    spellings: list[Spelling],
    riders: list[Candidate],
    existing: list[NameRow],
    everyone: dict[tuple[str, ...], list[tuple[int, str]]] | None = None,
) -> list[NameRow]:
    by_id = {r.id: r for r in riders}
    decided = {row.name: row for row in existing if row.status in KEEP}
    out = []
    for s in spellings:
        dates = (s.first.isoformat() if s.first else "", s.last.isoformat() if s.last else "")
        usage = dict(rows=s.rows, tables=" ".join(sorted(s.tables)), first_date=dates[0], last_date=dates[1])
        if s.name in decided:
            row = decided[s.name]
            rider = by_id.get(row.rider_id) if row.rider_id else None
            seasons = f"{min(rider.seasons)}–{max(rider.seasons)}" if rider else row.rider_team_seasons
            out.append(NameRow(**{**row.__dict__, **usage, "rider_team_seasons": seasons}))
            continue
        m = match_spelling(s, riders)
        # Not on our rosters, but in the riders table under exactly this name: a roster gap.
        elsewhere = (everyone or {}).get(tokens(s.name), [])
        if m.status == "no_match" and len(elsewhere) == 1:
            rid, rname = elsewhere[0]
            out.append(
                NameRow(
                    name=s.name, rider_id=rid, rider_name=rname, status="review", method="not on our roster",
                    rider_team_seasons="", **usage,
                    note="In the riders table but on none of our rosters: the roster may be missing this rider.",
                )
            )
            continue
        out.append(
            NameRow(
                name=s.name,
                rider_id=m.rider.id if m.rider else None,
                rider_name=m.rider.name if m.rider else "",
                status=m.status,
                method=m.method,
                rider_team_seasons=f"{min(m.rider.seasons)}–{max(m.rider.seasons)}" if m.rider else "",
                note=m.note,
                **usage,
            )
        )
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m velodrome.data.match_names", description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=NAMES_FILE)
    args = parser.parse_args(argv)
    try:
        with get_engine(DbConfig.from_env()).connect() as conn:
            # First the riders stored twice (kept: pairs a person added by hand), then the names.
            found = find_same_riders(conn)
            known = {o: (o, m, "", "added by hand") for o, m in aliases(IDS_FILE).items()}
            for pair in found:
                known[pair[0]] = pair
            write_ids(list(known.values()), IDS_FILE)
            spellings = load_spellings(conn)
            riders = load_riders(conn)
            everyone = load_everyone(conn)
            conn.rollback()
    except ConfigError as exc:
        print(f"Config error: {exc}", file=sys.stderr)
        return 1
    except SQLAlchemyError as exc:
        print(f"Database error: {_one_line(exc)}", file=sys.stderr)
        return 1

    rows = suggest(spellings, riders, read_names(args.out), everyone)
    write_names(rows, args.out)
    counts = Counter(r.status for r in rows)
    form_rows = Counter()
    for r in rows:
        form_rows[r.status] += r.rows
    total = sum(form_rows.values()) or 1
    print(f"Wrote {IDS_FILE.name}: {len(known)} riders stored under two ids.", file=sys.stderr)
    print(f"Wrote {args.out}: {len(rows)} spellings, {len(riders)} roster riders.", file=sys.stderr)
    for status in ("confirmed", "auto", "review", "not_a_rider", "no_match"):
        if counts[status]:
            print(f"  {status:12} {counts[status]:4} spellings, {form_rows[status]:6} form rows ({100 * form_rows[status] / total:.1f}%)", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
