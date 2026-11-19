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


def team_role(team_id: int) -> TeamRole:
    if team_id in MAIN_TEAM_IDS:
        return "main"
    if team_id in DEVELOPMENT_TEAM_IDS:
        return "development"
    raise ValueError(f"team_id {team_id} is not one of our teams")


def sql_id_list(ids: tuple[int, ...]) -> str:
    """'2523, 2525, …' for an IN (...) clause. Ids are our own int constants, never user input."""
    return ", ".join(str(int(i)) for i in ids)
