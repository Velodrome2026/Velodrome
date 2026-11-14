"""Roster rows we are certain of: the development team 2024-2026, and one missing main-team row.

Source: the roster check of 2026-11-14 (`python -m velodrome.importer roster-check` on the VM): riders on
a public 2024-2026 roster (docs/data/tp-ingestion-spec.md, section 4) who are also athletes on the
TrainingPeaks coach account. Only those are here; anything uncertain waits for the team:
- both "Peretz" athletes (the public lists don't say which one, or both);
- Gilmore on the dev team in 2024 (one source only);
- the rest of the dev team 2026 (public lists are incomplete);
- riders on a public roster with no TP athlete (no data to import).

Main team 2024-2026 already has its rows (team 2523, every rider with a tp_id) and is not changed, except
Stevie Williams 2026 (on the 2026 list, missing in the DB), added next to the other 2026 rows on 2523.

Dates are the whole season, except the documented moves to the main team in 2026 (Tene 2026-02-02,
Kretschy 2026-05-08): their dev rows stop the day before.

Riders are found by tp_id; a rider that isn't in dbo.cyclists yet is added with name and tp_id. Kiaan Watts
exists without a tp_id and gets it. The migration stops (error 50030) if that row has another tp_id.

Downgrade removes these roster rows; added riders and tp_ids stay (other data may point at them).

Revision ID: 0004_roster_dev_2024_2026
Revises: 0003_team_rows_2024_2026
Create Date: 2026-11-14
"""

from __future__ import annotations

from datetime import date

from alembic import op

revision = "0004_roster_dev_2024_2026"
down_revision = "0003_team_rows_2024_2026"
branch_labels = None
depends_on = None

MAIN_2022_2025 = 2523  # Israel - Premier Tech; the DB's 2026 main rows are on it too
DEV_2024_2025 = 8003  # Israel - Premier Tech Academy
DEV_2026 = 8002  # NSN Development Team

# name, tp_id, existing cyclist_id to give the tp_id to (only when not found by tp_id)
RIDERS: dict[str, tuple[int, int | None]] = {
    "Pier-Andre Cote": (1370840, None),
    "Imry Faingezicht": (2610644, None),
    "Moritz Kretschy": (3352666, None),
    "Pau Marti Soriano": (2953213, None),
    "Guy Tahar": (2769546, None),
    "Rotem Tene": (1708673, None),
    "Floris Van Tricht": (2865407, None),
    "Kiaan Watts": (1848243, 12149),
    "Sam Coleman": (3567202, None),
    "Roei Edinger": (3433183, None),
    "Brady Gilmore": (3354012, None),
    "Finlay Tarling": (1797497, None),
    "Jens Verbrugghe": (3052172, None),
    "Euan Woodliffe": (2920916, None),
    "Oscar Amey": (4143266, None),
    "Max Goold": (4091803, None),
    "Dawid Lewandowski": (4199930, None),
    "Zac Marriage": (2253497, None),
    "Ben Morin": (3728016, None),
    "Stevie Williams": (1351895, None),
}


def _season(year: int) -> tuple[date, date]:
    return date(year, 1, 1), date(year, 12, 31)


# (name, season, team_id, start, stop)
SPELLS: list[tuple[str, int, int, date, date]] = (
    [(n, 2024, DEV_2024_2025, *_season(2024)) for n in (
        "Pier-Andre Cote", "Imry Faingezicht", "Moritz Kretschy", "Pau Marti Soriano", "Guy Tahar", "Rotem Tene",
        "Floris Van Tricht", "Kiaan Watts",
    )]
    + [(n, 2025, DEV_2024_2025, *_season(2025)) for n in (
        "Sam Coleman", "Roei Edinger", "Imry Faingezicht", "Brady Gilmore", "Moritz Kretschy", "Pau Marti Soriano",
        "Finlay Tarling", "Rotem Tene", "Floris Van Tricht", "Jens Verbrugghe", "Kiaan Watts", "Euan Woodliffe",
    )]
    + [(n, 2026, DEV_2026, *_season(2026)) for n in (
        "Oscar Amey", "Max Goold", "Dawid Lewandowski", "Zac Marriage", "Ben Morin",
    )]
    + [
        ("Moritz Kretschy", 2026, DEV_2026, date(2026, 1, 1), date(2026, 5, 7)),
        ("Rotem Tene", 2026, DEV_2026, date(2026, 1, 1), date(2026, 2, 1)),
        ("Stevie Williams", 2026, MAIN_2022_2025, *_season(2026)),
    ]
)  # fmt: skip


def _q(text: str) -> str:
    return text.replace("'", "''")


def upgrade() -> None:
    for name, (tp_id, existing) in RIDERS.items():
        give = ""
        if existing is not None:
            give = f"""
            IF @cid IS NULL AND EXISTS (SELECT 1 FROM dbo.cyclists WHERE cyclist_id = {existing})
            BEGIN
                IF EXISTS (SELECT 1 FROM dbo.cyclists WHERE cyclist_id = {existing} AND tp_id IS NOT NULL)
                    THROW 50030, 'cyclist {existing} ({_q(name)}) already has another tp_id. Check before migrating.', 1;
                UPDATE dbo.cyclists SET tp_id = {tp_id} WHERE cyclist_id = {existing};
                SET @cid = {existing};
            END;"""
        rows = "".join(
            f"""
            IF NOT EXISTS (SELECT 1 FROM dbo.cyclists_teams WHERE cyclist_id = @cid AND season = {season}
                           AND team_id = {team} AND cyclist_status = 'rider')
                INSERT INTO dbo.cyclists_teams (cyclist_id, season, team_id, cyclist_status, start_date, stop_date)
                VALUES (@cid, {season}, {team}, 'rider', '{start:%Y-%m-%d}', '{stop:%Y-%m-%d}');"""
            for n, season, team, start, stop in SPELLS
            if n == name
        )
        op.execute(
            f"""
            DECLARE @cid int = (SELECT MIN(cyclist_id) FROM dbo.cyclists WHERE tp_id = {tp_id});{give}
            IF @cid IS NULL
            BEGIN
                INSERT INTO dbo.cyclists (full_name, tp_id) VALUES (N'{_q(name)}', {tp_id});
                SET @cid = CAST(SCOPE_IDENTITY() AS int);
            END;{rows}
            """
        )


def downgrade() -> None:
    for name, season, team, _start, _stop in SPELLS:
        tp_id = RIDERS[name][0]
        op.execute(
            f"DELETE ct FROM dbo.cyclists_teams AS ct JOIN dbo.cyclists AS c ON c.cyclist_id = ct.cyclist_id "
            f"WHERE c.tp_id = {tp_id} AND ct.season = {season} AND ct.team_id = {team} AND ct.cyclist_status = 'rider';"
        )
