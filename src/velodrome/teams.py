"""Our organisation's teams in the database (dbo.teams), by role.

Source: docs/data/database.md. The team has changed name over the years; each name is its own team_id.
8001-8003 are added by migration 0003_team_rows_2024_2026 with fixed ids.
"""

from __future__ import annotations

from typing import Literal

TeamRole = Literal["main", "development"]

MAIN_TEAM_IDS: tuple[int, ...] = (
    2523,  # Israel - Premier Tech, 2022–2025
    2525,  # Israel Start-Up Nation, 2020–2021
    2528,  # Israel Cycling Academy, main team 2017–2019
    2530,  # Cycling Academy Team, 2015–2016
    8001,  # NSN Cycling Team, 2026–
)

DEVELOPMENT_TEAM_IDS: tuple[int, ...] = (
    5034,  # Israel Cycling Academy, development team 2020–2023
    8003,  # Israel - Premier Tech Academy, 2024–2025
    8002,  # NSN Development Team, 2026–
)

ALL_TEAM_IDS: tuple[int, ...] = MAIN_TEAM_IDS + DEVELOPMENT_TEAM_IDS

# The names the app shows instead of the stored ones. The team is NSN Cycling Team: the app never shows
# the Israel - Premier Tech names, though the database keeps them (team 2523 also holds the 2026 main
# roster). Older names (Israel Start-Up Nation, Israel Cycling Academy, ...) are shown as stored.
DISPLAY_NAMES: dict[int, str] = {
    2523: "NSN Cycling Team",
    8003: "NSN Development Team",
}


def team_role(team_id: int) -> TeamRole:
    if team_id in MAIN_TEAM_IDS:
        return "main"
    if team_id in DEVELOPMENT_TEAM_IDS:
        return "development"
    raise ValueError(f"team_id {team_id} is not one of our teams")


def sql_id_list(ids: tuple[int, ...]) -> str:
    """'2523, 2525, …' for an IN (...) clause. Ids are our own int constants, never user input."""
    return ", ".join(str(int(i)) for i in ids)


def team_name_sql(alias: str) -> str:
    """SQL for the name to show for the dbo.teams row `alias`: `DISPLAY_NAMES`, else the stored name.

    Select team names only through this, so no page shows a name the team no longer uses.
    """
    cases = " ".join(f"WHEN {int(team_id)} THEN N'{name}'" for team_id, name in DISPLAY_NAMES.items())
    return f"CASE {alias}.team_id {cases} ELSE {alias}.team_name END"
