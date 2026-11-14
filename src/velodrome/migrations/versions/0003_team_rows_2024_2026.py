"""Team rows for our team names from 2024 on: NSN Cycling Team, NSN Development Team and
Israel - Premier Tech Academy.

Ids are fixed (not IDENTITY values) so src/velodrome/teams.py can name them and every database
(VM, dev backups, CI) gets the same ids. The migration stops if an id is taken or the name exists.

| team_id | Name | Role | Seasons |
|---|---|---|---|
| 2523 (existing) | Israel - Premier Tech | main | 2022-2025 |
| 8001 | NSN Cycling Team | main | 2026- |
| 8002 | NSN Development Team | development | 2026- |
| 8003 | Israel - Premier Tech Academy | development | 2024-2025 |

The roster rows (dbo.cyclists_teams for 2024-2026) come in a separate migration, from the team's
rider mapping (docs/data/tp-ingestion-spec.md, section 4).

Revision ID: 0003_team_rows_2024_2026
Revises: 0002_importer_tables
Create Date: 2026-11-14
"""

from __future__ import annotations

from alembic import op

revision = "0003_team_rows_2024_2026"
down_revision = "0002_importer_tables"
branch_labels = None
depends_on = None

TEAMS = (
    (8001, "NSN Cycling Team", 2026, "WT", "https://www.procyclingstats.com/team/nsn-cycling-team-2026"),
    (8002, "NSN Development Team", 2026, "CT", "https://www.procyclingstats.com/team/nsn-development-team-2026"),
    (8003, "Israel - Premier Tech Academy", 2024, "CT", "https://www.procyclingstats.com/team/israel-cycling-academy-2024"),
)


def upgrade() -> None:
    for team_id, name, season, cls, link in TEAMS:
        op.execute(
            f"""
            IF EXISTS (SELECT 1 FROM dbo.teams WHERE team_id = {team_id} OR team_name = N'{name}')
                THROW 50020, 'dbo.teams already has team_id {team_id} or a team named {name}. Check before migrating.', 1;
            """
        )
    op.execute("SET IDENTITY_INSERT dbo.teams ON;")
    for team_id, name, season, cls, link in TEAMS:
        op.execute(
            f"INSERT INTO dbo.teams (team_id, team_name, season, team_class, pcs_link) "
            f"VALUES ({team_id}, N'{name}', {season}, '{cls}', '{link}');"
        )
    op.execute("SET IDENTITY_INSERT dbo.teams OFF;")


def downgrade() -> None:
    ids = ", ".join(str(t[0]) for t in TEAMS)
    op.execute(
        f"""
        IF EXISTS (SELECT 1 FROM dbo.cyclists_teams WHERE team_id IN ({ids}))
            THROW 50021, 'Roster rows still use these teams: downgrade the roster migration first.', 1;
        DELETE FROM dbo.teams WHERE team_id IN ({ids});
        """
    )
