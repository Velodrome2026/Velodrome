"""One id per rider: riders stored twice in dbo.cyclists, and the team roster read through that.

Found in the data (2026-11-10): three riders have two cyclist_ids, an older one from their
development-team years (roster rows only, no TrainingPeaks id, no rides) and a newer one with all
their rides: Marco Frigo, Derek Gee, Mason Hollyman. Same name and birth date.

`rider_ids.csv` (next to this file) maps each extra id to the rider's main id. The matching tool
(python -m velodrome.data.match_names) adds pairs with the same name and birth date; a person can add
others by hand. Every query that reads the roster uses `team_roster_sql()`, so the extra id's seasons
count as the main rider's.
"""

from __future__ import annotations

import csv
from collections.abc import Sequence
from functools import cache
from pathlib import Path

from sqlalchemy import Connection, bindparam, text

from velodrome.teams import ALL_TEAM_IDS, sql_id_list

IDS_FILE = Path(__file__).with_name("rider_ids.csv")
IDS_FIELDS = ("other_id", "rider_id", "name", "reason")


@cache
def aliases(path: Path = IDS_FILE) -> dict[int, int]:
    """Extra id -> main id."""
    if not path.exists():
        return {}
    with path.open(newline="", encoding="utf-8") as f:
        return {int(r["other_id"]): int(r["rider_id"]) for r in csv.DictReader(f) if r.get("other_id") and r.get("rider_id")}


def team_roster_sql() -> str:
    """Our teams' roster rows (dbo.cyclists_teams columns), with extra ids read as the main id.

    Use as a subquery: FROM ({team_roster_sql()}) AS ct
    """
    pairs = aliases()
    mapped = "ct0.cyclist_id"
    join = ""
    if pairs:
        values = ", ".join(f"({int(o)}, {int(m)})" for o, m in sorted(pairs.items()))
        join = f"LEFT JOIN (VALUES {values}) AS alias(other_id, rider_id) ON alias.other_id = ct0.cyclist_id"
        mapped = "COALESCE(alias.rider_id, ct0.cyclist_id)"
    return f"""
        SELECT {mapped} AS cyclist_id, ct0.season, ct0.team_id, ct0.cyclist_status, ct0.start_date, ct0.stop_date
        FROM dbo.cyclists_teams AS ct0 {join}
        WHERE ct0.team_id IN ({sql_id_list(ALL_TEAM_IDS)})
    """


def read_roster_ids(conn: Connection, team_ids: Sequence[int], season: int) -> list[int]:
    """The riders of a team in a season, each once. Empty when there is no roster."""
    query = text(
        f"""
        SELECT DISTINCT ct.cyclist_id
        FROM ({team_roster_sql()}) AS ct
        WHERE ct.season = :season AND ct.team_id IN :team_ids
        ORDER BY ct.cyclist_id
        """
    ).bindparams(bindparam("team_ids", expanding=True))
    return list(conn.execute(query, {"season": season, "team_ids": list(team_ids)}).scalars())


def write_ids(rows: list[tuple[int, int, str, str]], path: Path = IDS_FILE) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f, lineterminator="\n")  # LF, as in the repo
        writer.writerow(IDS_FIELDS)
        writer.writerows(sorted(rows))
    aliases.cache_clear()
